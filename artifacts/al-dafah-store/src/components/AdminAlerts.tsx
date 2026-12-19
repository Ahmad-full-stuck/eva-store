import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'wouter'
import { Bell, BellRing, X } from 'lucide-react'
import { adminFetch, AdminRequestError, getToken } from '@/lib/api'
import { ensureSubscription, pushDisabledLocally, pushNeedsInstall, pushSupported, setPushDisabledLocally } from '@/lib/push'

const SEEN_KEY = 'eva-alerts-seen-orders'
const PROMPT_KEY = 'eva-alerts-prompt-hidden'
const PROMPT_SNOOZE_KEY = 'eva-alerts-prompt-snooze'
// Orders are polled often enough that a new one shows up while the manager is
// still looking at the store; focus re-polls immediately so returning to the
// tab never shows a stale count.
const POLL_MS = 5_000
const SNOOZE_MS = 60 * 60 * 1000

interface AdminOrderRow {
  order_number?: string
  orderNumber?: string
  customer?: unknown
  totals?: unknown
  created_at?: string
}

interface OrderAlert {
  id: string
  name: string
  total: number
  count: number
}

const readSeen = (): string[] => {
  try {
    const raw = window.localStorage.getItem(SEEN_KEY)
    const list = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(list) ? list.map((item) => String(item)) : []
  } catch {
    return []
  }
}

const writeSeen = (ids: string[]): void => {
  try {
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(ids.slice(0, 300)))
  } catch {
    /* ignore */
  }
}

const idOf = (row: AdminOrderRow): string => String(row.order_number || row.orderNumber || '').trim()

const asRecord = (value: unknown): Record<string, unknown> => {
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function playChime(): void {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()
    if (ctx.state === 'suspended') void ctx.resume()
    const now = ctx.currentTime
    const gain = ctx.createGain()
    gain.connect(ctx.destination)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5)
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(880, now)
    osc.frequency.setValueAtTime(1175, now + 0.16)
    osc.connect(gain)
    osc.start(now)
    osc.stop(now + 0.52)
    window.setTimeout(() => void ctx.close().catch(() => undefined), 900)
  } catch {
    /* ignore */
  }
}

const styles = `
.eva-alert-card { position: fixed; z-index: 260; inset-inline-start: 16px; inset-inline-end: 16px; bottom: calc(16px + env(safe-area-inset-bottom)); max-width: 460px; margin-inline: auto; display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 16px; border: 1px solid rgba(122,30,60,.18); background: #fff; box-shadow: 0 22px 46px -20px rgba(46,24,33,.5); animation: evaAlertUp .22s ease both; text-align: start; }
.eva-alert-card .eap-ico { flex: 0 0 auto; display: grid; place-items: center; width: 38px; height: 38px; border-radius: 50%; color: #fff; background: linear-gradient(135deg, var(--eva-rose), var(--eva-charcoal)); }
.eva-alert-card .eap-copy { flex: 1 1 auto; min-width: 0; }
.eva-alert-card .eap-copy strong { display: block; font-size: 13.5px; font-weight: 700; color: var(--eva-ink); }
.eva-alert-card .eap-copy span { display: block; font-size: 12px; color: var(--eva-muted); margin-top: 2px; }
.eva-alert-card .eap-copy small { display: block; font-size: 11px; color: var(--eva-muted); opacity: .85; margin-top: 4px; }
.eva-alert-toast { cursor: pointer; color: #fff6f8; background: linear-gradient(135deg, var(--eva-charcoal), var(--eva-rose-dark)); border-color: rgba(255,255,255,.2); font-family: inherit; }
.eva-alert-toast .eap-ico { background: rgba(255,255,255,.16); }
.eva-alert-toast .eap-copy strong { color: #fff6f8; }
.eva-alert-toast .eap-copy span, .eva-alert-toast .eap-copy small { color: #fff6f8; opacity: .85; }
.eva-alert-close { flex: 0 0 auto; display: grid; place-items: center; width: 34px; height: 34px; border: 1px solid var(--eva-line-strong); border-radius: 50%; background: #fff; color: var(--eva-muted); cursor: pointer; }
@keyframes evaAlertUp { from { opacity: 0; transform: translateY(14px); } }
@media (prefers-reduced-motion: reduce) { .eva-alert-card { animation: none; } }
`

export function AdminAlerts() {
  const [, navigate] = useLocation()
  const [active, setActive] = useState(false)
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported' | 'needs-install'>('default')
  const [promptHidden, setPromptHidden] = useState(true)
  // The manager can switch notifications off on purpose from the admin panel.
  // In that case we must not keep nagging with the enable prompt.
  const [optedOut, setOptedOut] = useState(false)
  const [alert, setAlert] = useState<OrderAlert | null>(null)
  const seenRef = useRef<string[]>([])
  const initializedRef = useRef(false)
  const timerRef = useRef<number | null>(null)

  const syncSession = useCallback(() => {
    setActive(Boolean(getToken()))
  }, [])

  useEffect(() => {
    syncSession()
    const onChange = () => syncSession()
    window.addEventListener('dafah-admin-changed', onChange)
    window.addEventListener('dafah-admin-expired', onChange)
    window.addEventListener('storage', onChange)
    window.addEventListener('focus', onChange)
    return () => {
      window.removeEventListener('dafah-admin-changed', onChange)
      window.removeEventListener('dafah-admin-expired', onChange)
      window.removeEventListener('storage', onChange)
      window.removeEventListener('focus', onChange)
    }
  }, [syncSession])

  useEffect(() => {
    if (!active || permission !== 'granted') return undefined
    void ensureSubscription().catch(() => undefined)
    return undefined
  }, [active, permission])

  const poll = useCallback(async () => {
    let rows: AdminOrderRow[]
    try {
      rows = await adminFetch<AdminOrderRow[]>('/api/admin/orders')
    } catch (error) {
      if (error instanceof AdminRequestError && error.status === 401) setActive(false)
      return
    }
    if (!Array.isArray(rows)) return
    const ids = rows.map(idOf).filter(Boolean)
    if (!initializedRef.current) {
      const stored = readSeen()
      seenRef.current = stored.length ? stored : ids.slice()
      initializedRef.current = true
      writeSeen(seenRef.current)
    }
    const known = new Set(seenRef.current)
    const fresh = rows.filter((row) => {
      const id = idOf(row)
      return id && !known.has(id)
    })
    if (fresh.length) {
      const newest = fresh[0]
      const customer = asRecord(newest.customer)
      const totals = asRecord(newest.totals)
      const newestId = idOf(newest)
      const totalValue = Number(totals.total ?? 0) || 0
      setAlert({
        id: newestId,
        name: String(customer.name ?? customer.customerName ?? '').trim(),
        total: totalValue,
        count: fresh.length,
      })
      playChime()
      // When the tab is in the background the in-app card is invisible, so a
      // real system notification carries the same signal. It is shown through
      // the service worker (works on Android/iOS where `new Notification` throws)
      // and reuses the push tag so the two never duplicate each other.
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
        try {
          const body = [
            fresh.length > 1 ? `${fresh.length} طلبات جديدة` : `#${newestId}`,
            String(customer.name ?? customer.customerName ?? '').trim(),
            totalValue ? `${totalValue.toLocaleString('en-US')} دينار` : '',
          ]
            .filter(Boolean)
            .join(' — ')
          const title = fresh.length > 1 ? `${fresh.length} طلبات جديدة • إيفا ستور` : 'طلب جديد • إيفا ستور'
          void navigator.serviceWorker.getRegistration().then((reg) =>
            reg?.showNotification(title, {
              body,
              icon: 'favicon.svg',
              badge: 'favicon.svg',
              tag: `eva-order-${newestId}`,
              lang: 'ar',
              dir: 'rtl',
              data: { orderNumber: newestId, url: '/#/admin' },
            }),
          )
        } catch {
          /* ignore */
        }
      }
      const merged = [...fresh.map(idOf), ...seenRef.current].filter(Boolean)
      seenRef.current = merged
      writeSeen(merged)
    }
  }, [navigate])

  useEffect(() => {
    if (!active) {
      if (timerRef.current) {
        window.clearInterval(timerRef.current)
        timerRef.current = null
      }
      return undefined
    }
    void poll()
    timerRef.current = window.setInterval(() => void poll(), POLL_MS)
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [active, poll])

  useEffect(() => {
    // A one-time dismiss must not disable the enable prompt forever — that is
    // exactly how a manager ends up with notifications silently off. Snoozing
    // only lasts an hour; after that the prompt comes back until permission
    // is granted (or permanently refused by the browser).
    try {
      const snoozedUntil = Number(window.localStorage.getItem(PROMPT_SNOOZE_KEY) || 0)
      setPromptHidden(Boolean(snoozedUntil) && Date.now() < snoozedUntil)
    } catch {
      setPromptHidden(false)
    }
    setOptedOut(pushDisabledLocally())
    // iPhone/iPad only allow web push inside an app added to the Home Screen.
    if (pushNeedsInstall()) {
      setPermission('needs-install')
      return undefined
    }
    if (!pushSupported()) {
      setPermission('unsupported')
      return undefined
    }
    setPermission(Notification.permission)
    const onVisibility = () => {
      if (typeof Notification !== 'undefined') setPermission(Notification.permission)
      setOptedOut(pushDisabledLocally())
      if (document.visibilityState === 'visible') void poll()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onVisibility)
    }
  }, [poll])

  useEffect(() => {
    if (!alert) return undefined
    const handle = window.setTimeout(() => setAlert(null), 12_000)
    return () => window.clearTimeout(handle)
  }, [alert])

  const enable = async () => {
    if (pushNeedsInstall()) {
      setPermission('needs-install')
      return
    }
    if (!pushSupported()) return
    // An explicit tap is the manager's fresh consent — clear a previous "off".
    setPushDisabledLocally(false)
    setOptedOut(false)
    try {
      const perm = await Notification.requestPermission()
      setPermission(perm)
      if (perm === 'granted') await ensureSubscription().catch(() => undefined)
    } catch {
      /* ignore */
    }
  }

  const dismissPrompt = () => {
    // Snooze rather than hide forever: the manager can put the prompt off for
    // an hour, after which it returns until notifications are actually on.
    setPromptHidden(true)
    try {
      window.localStorage.setItem(PROMPT_SNOOZE_KEY, String(Date.now() + SNOOZE_MS))
      window.localStorage.removeItem(PROMPT_KEY)
    } catch {
      /* ignore */
    }
  }

  const showPrompt = active && permission === 'default' && !promptHidden && !optedOut
  // iPhone/iPad: push only works after "Add to Home Screen"; show the steps
  // instead of a button that cannot succeed in a normal Safari tab.
  const showInstall = active && permission === 'needs-install' && !promptHidden && !optedOut

  return (
    <>
      <style>{styles}</style>
      {alert && (
        <button type="button" className="eva-alert-card eva-alert-toast" onClick={() => { setAlert(null); navigate('/admin') }} aria-live="assertive">
          <span className="eap-ico"><BellRing size={19} /></span>
          <span className="eap-copy">
            <strong>{alert.count > 1 ? `${alert.count} طلبات جديدة` : 'طلب جديد'}</strong>
            <span>{[alert.name, alert.total ? `${alert.total.toLocaleString('en-US')} دينار` : ''].filter(Boolean).join(' — ') || alert.id}</span>
            <small>{alert.id} • اضغط لعرض الطلبات</small>
          </span>
        </button>
      )}
      {showPrompt && (
        <div className="eva-alert-card" role="dialog" aria-label="تفعيل إشعارات الطلبات">
          <span className="eap-ico"><Bell size={19} /></span>
          <span className="eap-copy">
            <strong>فعّلي إشعارات الطلبات</strong>
            <span>لتصلك كل طلبية جديدة فوراً على هذا الجهاز حتى أثناء إغلاق المتجر.</span>
          </span>
          <button type="button" className="admin-btn success" style={{ minHeight: 38, padding: '7px 14px', flex: '0 0 auto' }} onClick={() => void enable()}>
            تفعيل
          </button>
          <button type="button" className="eva-alert-close" onClick={dismissPrompt} aria-label="إغلاق"><X size={15} /></button>
        </div>
      )}
      {showInstall && (
        <div className="eva-alert-card" role="dialog" aria-label="تفعيل إشعارات الآيفون">
          <span className="eap-ico"><Bell size={19} /></span>
          <span className="eap-copy">
            <strong>خطوة أخيرة لإشعارات الآيفون</strong>
            <span>اضغطي زر المشاركة في سفاري ← «إضافة إلى الشاشة الرئيسية»، ثم افتحي المتجر من الأيقونة وفعّلي الإشعارات من اللوحة.</span>
          </span>
          <button type="button" className="admin-btn success" style={{ minHeight: 38, padding: '7px 12px', flex: '0 0 auto' }} onClick={() => { setAlert(null); navigate('/admin') }}>
            اللوحة
          </button>
          <button type="button" className="eva-alert-close" onClick={dismissPrompt} aria-label="إغلاق"><X size={15} /></button>
        </div>
      )}
    </>
  )
}
