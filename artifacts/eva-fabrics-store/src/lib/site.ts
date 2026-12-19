const adminContent = (): Record<string, string> => {
  try {
    const raw = window.localStorage.getItem('eva-admin-content')
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {}
  } catch {
    return {}
  }
}

const isAlDafah = (): boolean => typeof window !== 'undefined' && window.location.hostname.toLowerCase().startsWith('al-dafah.')
const rawWhatsApp = isAlDafah() ? '' : (import.meta.env.VITE_WHATSAPP_NUMBER || '9647727282001')
const rawInstagram = isAlDafah() ? 'https://www.instagram.com/al_dafa1/' : (import.meta.env.VITE_INSTAGRAM_URL || 'https://www.instagram.com/x__illc/')
const apiBase = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '')

const digits = (value: string): string => value.replace(/[^0-9]/g, '')

const internationalWhatsApp = (() => {
  let value = digits(rawWhatsApp)
  if (value.startsWith('00')) value = value.slice(2)
  if (value.startsWith('0')) value = `964${value.slice(1)}`
  if (!value.startsWith('964') && value.length > 0) value = `964${value}`
  return value || (isAlDafah() ? '' : '9647727282001')
})()

const localPhone = (() => {
  if (internationalWhatsApp.startsWith('9647')) return `0${internationalWhatsApp.slice(4)}`
  return rawWhatsApp
})()

const safeInstagram = /^https?:\/\//i.test(rawInstagram) ? rawInstagram : `https://${rawInstagram.replace(/^\/+/, '')}`

export const siteConfig = {
  get name() { return adminContent().shopName || (isAlDafah() ? 'مجمع الدفّة للزي العربي' : 'إيفا ستور للأقمشة') },
  get shortName() { return isAlDafah() ? 'الدفّة' : 'إيفا ستور' },
  get phone() { return adminContent().phone || (isAlDafah() ? '' : localPhone) },
  get instagramUrl() { return adminContent().instagram || safeInstagram },
  get contactEmail() { return adminContent().emailOrdersTo || (isAlDafah() ? '' : 'gdumingm@gmail.com') },
  emailUrl: (subject = 'استفسار من المتجر', body = 'مرحباً، أود الاستفسار عن المنتجات.'): string => `mailto:${siteConfig.contactEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
  get instagramText() { return isAlDafah() ? 'مجمع الدفّة للزي العربي' : 'إيفا ستور على إنستغرام' },
}

export const apiUrl = (path: string): string => `${apiBase}${path.startsWith('/') ? path : `/${path}`}`

export const phoneDigits = digits

const isTouchDevice = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches

export const telProps = (phone: string): { href?: string } => ({ href: isTouchDevice() ? `tel:${phone}` : undefined })
