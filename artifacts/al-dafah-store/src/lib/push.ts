import { getPushConfig, savePushSubscription } from '@/lib/api'

/** هل المتصفح يدعم إشعارات الدفع وService Worker؟ */
export const pushSupported = (): boolean =>
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  typeof Notification !== 'undefined'

/** هل الجهاز آيفون أو آيباد؟ */
export const isIOS = (): boolean => {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  return /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

/** هل الموقع مفتوح كتطبيق مثبّت على الشاشة الرئيسية؟ */
export const isStandalone = (): boolean => {
  if (typeof window === 'undefined') return false
  try {
    if (window.matchMedia('(display-mode: standalone)').matches) return true
  } catch {
    /* matchMedia غير مدعوم */
  }
  return (navigator as unknown as { standalone?: boolean }).standalone === true
}

/**
 * على آيفون/آيباد لا تعمل إشعارات الويب داخل تبويب سفاري العادي.
 * يجب أولاً «إضافة إلى الشاشة الرئيسية» ثم فتح المتجر من الأيقونة (iOS 16.4+).
 */
export const pushNeedsInstall = (): boolean => isIOS() && !isStandalone()

// Manager's explicit choice per device. Without this flag the app would
// auto-resubscribe on every load (because permission stays granted) and the
// "off" switch would silently turn itself back on — the exact confusion we
// are fixing.
const DISABLED_KEY = 'eva-push-disabled'

export const pushDisabledLocally = (): boolean => {
  try {
    return window.localStorage.getItem(DISABLED_KEY) === '1'
  } catch {
    return false
  }
}

export const setPushDisabledLocally = (disabled: boolean): void => {
  try {
    if (disabled) window.localStorage.setItem(DISABLED_KEY, '1')
    else window.localStorage.removeItem(DISABLED_KEY)
  } catch {
    /* ignore */
  }
}

const basePath = (): string => import.meta.env.BASE_URL || '/'

/** تحويل مفتاح VAPID العام (base64url) إلى ArrayBuffer. */
export const urlBase64ToUint8Array = (base64: string): ArrayBuffer => {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const normalized = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = window.atob(normalized)
  const buffer = new ArrayBuffer(raw.length)
  const output = new Uint8Array(buffer)
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i)
  return buffer
}

/** تسجيل عامل الخدمة المخصّص للإشعارات. */
export const registerPushWorker = async (): Promise<ServiceWorkerRegistration> => {
  const base = basePath()
  const reg = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base, updateViaCache: 'none' })
  // Force an update check so a new sw.js (notification handling) reaches
  // devices that already registered the old worker.
  void reg.update().catch(() => undefined)
  await navigator.serviceWorker.ready
  return reg
}

/** الاشتراك الحالي على هذا الجهاز إن وُجد. */
export const getSubscription = async (): Promise<PushSubscription | null> => {
  if (!pushSupported()) return null
  const reg = await navigator.serviceWorker.getRegistration()
  return reg ? reg.pushManager.getSubscription() : null
}

/**
 * يضمن وجود اشتراك دفع على هذا الجهاز ثم يحفظه في الخادم.
 * لا يطلب الإذن — يجب أن يكون الإذن ممنوحاً مسبقاً.
 */
export const ensureSubscription = async (): Promise<PushSubscription | null> => {
  if (pushDisabledLocally()) return null
  if (!pushSupported() || Notification.permission !== 'granted') return null
  const config = await getPushConfig()
  if (!config.enabled || !config.publicKey) return null
  const reg = await registerPushWorker()
  let sub = await reg.pushManager.getSubscription()
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(config.publicKey),
    })
  }
  await savePushSubscription(sub.toJSON())
  return sub
}
