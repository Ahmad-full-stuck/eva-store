import { useEffect, useState } from 'react'
import { readServerContent, readServerSettings } from '@/lib/api'
import { setTextOverrides } from '@/lib/text-overrides'

export const CONTENT_KEY = 'dafah-admin-content'

/** الصور الافتراضية للغلاف — تُستخدم إن لم يحدّد الإدارة أي صور. */
export const DEFAULT_HERO_SLIDES = ['home/hero-1.jpg', 'home/hero-2.jpg', 'home/hero-3.jpg', 'home/hero-4.jpg']

/** أقسام الصفحة الرئيسية القابلة للإخفاء/الإظهار من الإدارة. */
export const HOME_SECTION_KEYS = [
  'announcement',
  'hero',
  'promo',
  'steps',
  'categories',
  'newArrivals',
  'discovery',
  'guide',
  'story',
  'trust',
  'newsletter',
] as const

export type HomeSectionKey = (typeof HOME_SECTION_KEYS)[number]

/** القسم ظاهر ما لم تُدرج مفتاحه في hiddenSections. */
export const sectionVisible = (content: SiteContent, key: HomeSectionKey): boolean =>
  !Array.isArray(content.hiddenSections) || !content.hiddenSections.includes(key)


export interface SiteContent {
  shopName: string
  phone: string
  whatsapp: string
  instagram: string
  announcementRight: string
  announcementLeft: string
  aboutTitle: string
  aboutText: string
  contactTitle: string
  contactText: string
  heroEyebrow: string
  heroTitle: string
  heroText: string
  heroNote: string
  heroNoteAlt: string
  statsTitle: string
  heroSlideMs: string
  /** الصور التي تتقليب تلقائياً في الغلاف — قابلة للإضافة/الحذف/الترتيب من الإدارة. */
  heroSlides: string[]
  /** مفاتيح الأقسام المخفية في الصفحة الرئيسية (لا يغيّر التصميم — فقط إخفاء/إظهار). */
  hiddenSections: string[]
  /** تجاوزات نصوص النظام (مفتاح الترجمة → النص المخصّص). فارغ = استخدام النص الافتراضي. */
  texts: Record<string, string>
  categoriesEyebrow: string
  categoriesTitle: string
  newEyebrow: string
  newTitle: string
  newDesc: string
  guideEyebrow: string
  guideTitle: string
  guideText: string
  guideCta: string
  newsletterEyebrow: string
  newsletterTitle: string
  newsletterText: string
  promoPill: string
  promoLead: string
  promoText: string
  emailOrdersTo: string
  emailFromName: string
  emailFrom: string
  emailSubjectOrder: string
  emailTemplateOrder: string
  emailProvider: 'mailto' | 'formsubmit'
  emailFormSubmitAction: string
}

export const defaultSiteContent: SiteContent = {
  shopName: 'مجمع الدفّة للزي العربي',
  phone: '',
  whatsapp: '',
  instagram: 'https://www.instagram.com/al_dafa1/',
  announcementRight: 'مجمع الدفّة للزي العربي · بغداد المنصور',
  announcementLeft: 'الصور والأسعار المعروضة للتوضيح وتُؤكد التفاصيل مع المتجر',
  aboutTitle: 'الدفّة… أصالة الزي العربي',
  aboutText: 'تجربة إلكترونية مخصصة لمجمع الدفّة للزي العربي. تعرض هذه النسخة نماذج للدشاديش والبشوت والغتر والأحذية. الصور والأسعار والأوصاف لا تمثل مخزوناً فعلياً مؤكداً؛ تواصل مع المتجر لتأكيد التفاصيل قبل الطلب.',
  contactTitle: 'تحتاج مساعدة في اختيار الموديل أو المقاس؟',
  contactText: 'للاستفسار عن الموديلات والمقاسات والأسعار والتوفر، تواصل مع الدفّة عبر حسابها الرسمي.',
  heroEyebrow: 'مجمع الدفّة للزي العربي · بغداد',
  heroTitle: 'زيّ عربي أصيل|حضور يليق بك',
  heroText: 'تصفح نماذج الدشاديش والبشوت والغتر والأحذية الرجالية في مكان واحد، ثم تواصل مع الدفّة لتأكيد تفاصيل القطعة قبل الطلب.',
  heroNote: 'بغداد · المنصور · تقاطع الرواد',
  heroNoteAlt: 'المقاسات والتوفر تُؤكد مع المتجر',
  statsTitle: 'مجمع الدفّة',
  heroSlideMs: '4200',
  heroSlides: ["https://hijaz.com/cdn/shop/products/hijaz-white-formal-fitted-mens-thobe-dishdasha-polished-cotton-luxury-arab-robe-287047_800x.jpg?v=1665592975", "https://almalkia.ae/cdn/shop/files/11.png?v=1736162103&width=1445", "https://cdn.salla.sa/QzPZV/PmPD0Fw0a7ejvwBwQ6JToIgx1AqOqv3yxDpEnWmb.jpg", "https://cdn.salla.sa/Kymza/ebcf1f09-0464-49bb-ae91-7f83efa8c316-802.9197080292x1000-Icm6K5nmlTuslw6lWEHDswqroxuxjyz0cw2IZZdE.png"],
  hiddenSections: ['promo', 'discovery', 'newsletter'],
  categoriesEyebrow: 'تعرّف على الأقسام',
  categoriesTitle: 'تصفح الزي العربي',
  newEyebrow: 'نماذج مختارة',
  newTitle: 'من تشكيلة الدفّة',
  newDesc: 'صور مرجعية لأغراض العرض. الصور والأسعار والتوفر الفعلي تؤكد من المتجر.',
  guideEyebrow: 'قبل تأكيد الطلب',
  guideTitle: 'راجع المقاس والتفاصيل|قبل الطلب',
  guideText: 'تختلف المقاسات باختلاف الموديل؛ راجع دليل المقاسات وتواصل مع الدفّة لتأكيد التفاصيل.',
  guideCta: 'دليل المقاسات',
  newsletterEyebrow: 'ابق على تواصل',
  newsletterTitle: 'اسأل الدفّة مباشرة',
  newsletterText: 'للاستفسار عن الموديلات والمقاسات والأسعار، استخدم رابط إنستغرام الرسمي.',
  promoPill: 'الزي العربي',
  promoLead: 'المنصور · بغداد',
  promoText: 'الصور والأسعار توضيحية · تأكد من التفاصيل قبل الطلب',
  emailOrdersTo: '',
  emailFromName: 'مجمع الدفّة للزي العربي',
  emailFrom: '',
  emailSubjectOrder: 'طلب جديد من مجمع الدفّة للزي العربي #{orderNumber}',
  emailTemplateOrder: '',
  emailProvider: 'mailto',
  emailFormSubmitAction: '',
  texts: {},
}

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as T
    return parsed ?? fallback
  } catch {
    return fallback
  }
}

export const readSiteContent = (): SiteContent => {
  const merged: SiteContent = {
    ...defaultSiteContent,
    ...(readServerContent<Partial<SiteContent>>() || {}),
    ...readJson<Partial<SiteContent>>(CONTENT_KEY, {}),
  }
  setTextOverrides(merged.texts)
  return merged
}

export interface StoreSettings {
  colorsEnabled: boolean
  freeDeliveryFrom: number
  deliveryFee: number
  [key: string]: unknown
}

export const defaultStoreSettings: StoreSettings = {
  colorsEnabled: true,
  freeDeliveryFrom: 999999999,
  deliveryFee: 0,
}

export const readStoreSettings = (): StoreSettings => ({
  ...defaultStoreSettings,
  ...(readServerSettings() as Partial<StoreSettings>),
})

export const useStoreSettings = (): StoreSettings => {
  const [settings, setSettings] = useState<StoreSettings>(() => readStoreSettings())
  useEffect(() => {
    const sync = () => setSettings(readStoreSettings())
    window.addEventListener('dafah-admin-changed', sync)
    return () => window.removeEventListener('dafah-admin-changed', sync)
  }, [])
  return settings
}

const listeners = new Set<() => void>()

export const useSiteContent = (): SiteContent => {
  const [content, setContent] = useState<SiteContent>(() => readSiteContent())
  useEffect(() => {
    const sync = () => setContent(readSiteContent())
    listeners.add(sync)
    window.addEventListener('dafah-admin-changed', sync)
    return () => {
      listeners.delete(sync)
      window.removeEventListener('dafah-admin-changed', sync)
    }
  }, [])
  return content
}

export const contentLines = (value: string): string[] =>
  value.split('|').map((line) => line.trim()).filter(Boolean)

export const contentParts = (value: string): string[] => value.split('*')
