import { useEffect, useLayoutEffect, useState, type MouseEvent } from 'react'
import { Route, Switch, useLocation } from 'wouter'
import { Link } from 'wouter'
import { ArrowLeft, Check, ShoppingBag } from 'lucide-react'
import type { CartItem, Product, ProductColor } from '@/types'
import { useStoreData } from '@/hooks/use-store-data'
import { LangProvider, useT } from '@/lib/i18n'
import { adaptTenantCopy } from '@/lib/site'
import { useSiteContent } from '@/lib/site-content'
import { VERTICAL_TENANT_KEYS } from '@/lib/store-brand'
import { addCartItem, getStoredCart, getStoredWishlist, reconcileCart, removeCartItem, setStoredCart, setStoredWishlist, updateCartItem } from '@/lib/storage'
import { SiteHeader } from '@/components/SiteHeader'
import { SiteFooter } from '@/components/SiteFooter'
import { AdminSecret } from '@/components/AdminSecret'
import { AdminAlerts } from '@/components/AdminAlerts'
import { HomePage } from '@/pages/HomePage'
import { CatalogPage } from '@/pages/CatalogPage'
import { ProductPage } from '@/pages/ProductPage'
import { CartPage } from '@/pages/CartPage'
import { CheckoutPage } from '@/pages/CheckoutPage'
import { FavoritesPage } from '@/pages/FavoritesPage'
import { AboutPage, ContactPage, FabricGuidePage, OrderConfirmationPage, OrderTrackingPage, PoliciesPage } from '@/pages/InfoPages'
import NotFound from '@/pages/not-found'

const shellStyles = `
.skip-link { position: fixed; top: 14px; right: 14px; z-index: 140; display: inline-flex; align-items: center; gap: 8px; padding: 11px 18px; color: #fff6f8; background: var(--eva-rose); border: 1px solid rgba(255, 255, 255, .4); border-radius: 999px; box-shadow: var(--eva-shadow-small); backdrop-filter: blur(10px); font-size: 12px; font-weight: 600; transform: translateY(-190%); transition: transform .2s ease; }
.skip-link:focus { transform: translateY(0); }
.app-main { scroll-margin-top: 116px; }
.footer-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 18px 34px; padding-top: 46px; }
.footer-top p { margin-top: 0; }
.footer-top .social-links { margin-top: 0; }
.footer-col { display: flex; flex-direction: column; align-items: flex-start; }
.mobile-nav a.is-active { color: var(--eva-rose); font-weight: 600; }
@media (max-width: 1100px) {
  .desktop-nav { gap: 14px; }
  .desktop-nav a { font-size: 11.5px; }
}
@media (max-width: 980px) {
  .header-inner { gap: 14px; }
  .desktop-nav { gap: 11px; }
  .desktop-nav a { font-size: 11.5px; }
}
@media (max-width: 820px) {
  .toast { bottom: calc(20px + env(safe-area-inset-bottom)); }
}
@media (max-width: 560px) {
  .header-inner { gap: 8px; }
  .header-actions { gap: 0; }
  .header-actions .favorite-header, .header-actions .cart-button { display: inline-flex; }
}
@media (max-width: 400px) {
  .header-inner { gap: 6px; }
  .logo-copy strong { font-size: 13px; }
  .logo-copy small { font-size: 9px; }
  .cart-button { padding: 7px 10px; }
}
  @media (prefers-reduced-motion: reduce) {
  .skip-link, .site-header, .site-header *, .site-footer, .site-footer *, .modal-layer, .modal-layer *, .toast, .toast * { transition-duration: .01ms !important; animation-duration: .01ms !important; animation-iteration-count: 1 !important; }
}
`

const PAGE_SEO: Record<string, { title: string; desc: string }> = {
  '/': { title: 'المتجر الإلكتروني | اكتشف المنتجات', desc: 'تصفح أقسام المتجر، واطلع على تفاصيل المنتجات، وتواصل مباشرة لتأكيد التوفر والطلب.' },
  '/catalog': { title: 'المنتجات | المتجر الإلكتروني', desc: 'تصفح المنتجات والأقسام المتاحة، وتواصل مع المتجر لتأكيد الصور والأسعار والتوفر.' },
  '/cart': { title: 'سلة المشتريات | المتجر الإلكتروني', desc: 'راجع اختياراتك قبل إرسال الطلب إلى المتجر.' },
  '/checkout': { title: 'إتمام الطلب | المتجر الإلكتروني', desc: 'أدخل بيانات التواصل والتوصيل لتأكيد طلبك مع المتجر.' },
  '/favorites': { title: 'المفضلة | إيفا ستور', desc: 'الأقمشة التي حفظتيها للرجوع إليها لاحقاً.' },
  '/about': { title: 'من نحن | إيفا ستور', desc: 'قصة إيفا ستور وخامة تصنع الفرق.' },
  '/fabric-guide': { title: 'دليل الأقمشة | إيفا ستور', desc: 'كيف تفرقي بين أنواع الأقمشة؟ دليل عملي بالأسئلة الشائعة عن المرونة والكثافة والعناية.' },
  '/contact': { title: 'تواصلي معنا | إيفا ستور', desc: 'أرسلي رسالتك عبر نموذج التواصل في موقع إيفا ستور للاستفسار عن الأقمشة والتوصيل وتتبّع الطلبات.' },
  '/policies': { title: 'السياسات والخصوصية | إيفا ستور', desc: 'سياسات الشحن والإرجاع والخصوصية الخاصة بمتجر إيفا ستور.' },
  '/order-tracking': { title: 'تتبع الطلب | إيفا ستور', desc: 'تتبعي حالة طلبك برقم الطلب الخاص بك.' },
  '/order-confirmation': { title: 'تم تسجيل طلبك | إيفا ستور', desc: 'تم تسجيل طلبك بنجاح، سنتواصل معك قريباً لتأكيد التفاصيل.' },
}

const PAGE_SEO_EN: Record<string, { title: string; desc: string }> = {
  '/': { title: 'Eva Store Fabrics | Fabrics that make the difference', desc: 'Eva Store fabrics: learn about texture, stretch, opacity and color, choose what fits your piece, and order by the half meter with delivery across Iraq.' },
  '/catalog': { title: 'All fabrics | Eva Store', desc: 'Browse Eva Store fabrics: cotton, crepe, satin and more — with stretch, color and price per meter.' },
  '/cart': { title: 'Shopping cart | Eva Store', desc: 'Review your chosen fabric and meters before placing your order.' },
  '/checkout': { title: 'Checkout | Eva Store', desc: 'Enter your details and meters to confirm your fabric order with delivery across Iraq.' },
  '/favorites': { title: 'Favorites | Eva Store', desc: 'The fabrics you saved to come back to later.' },
  '/about': { title: 'About us | Eva Store', desc: 'The story of Eva Store and a fabric that makes the difference.' },
  '/fabric-guide': { title: 'Fabric guide | Eva Store', desc: 'How to tell fabric types apart? A practical guide with FAQs on stretch, density and care.' },
  '/contact': { title: 'Contact us | Eva Store', desc: 'Send us a message through the Eva Store contact form about fabrics, delivery and order tracking.' },
  '/policies': { title: 'Policies & privacy | Eva Store', desc: 'Shipping, returns and privacy policies for Eva Store.' },
  '/order-tracking': { title: 'Track order | Eva Store', desc: 'Track your order status using your order number.' },
  '/order-confirmation': { title: 'Order received | Eva Store', desc: 'Your order was registered successfully — we will contact you shortly to confirm the details.' },
}

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function AppShell() {
  const { products, categories, routes, status } = useStoreData()
  const { t, lang } = useT()
  const content = useSiteContent()
  const [location, setLocation] = useLocation()
  const [cart, setCart] = useState<CartItem[]>(() => getStoredCart(products))
  const [wishlist, setWishlist] = useState<string[]>(() => getStoredWishlist())
  const [notice, setNoticeState] = useState<{ text: string; link?: 'cart' | 'wishlist' } | null>(null)
  const setNotice = (text: string, link?: 'cart' | 'wishlist') => setNoticeState({ text, link })
  const pathname = location.split('?')[0]

  useEffect(() => {
    const seo = lang === 'en' ? PAGE_SEO_EN : PAGE_SEO
    const product = pathname.startsWith('/product/')
      ? products.find((item) => `/product/${item.slug}` === pathname)
      : undefined
    const fallback = pathname.startsWith('/order-confirmation') ? seo['/order-confirmation'] : undefined
    const entry = product
      ? { title: `${product.name} | ${lang === 'en' ? 'Eva Store' : 'إيفا ستور'}`, desc: product.description || seo['/catalog'].desc }
      : seo[pathname] ?? fallback
    const pageTitle = entry?.title ?? seo['/'].title
    document.title = content.tenantKey === 'al-dafah'
      ? `${pageTitle} | ${content.shortName || content.shopName}`
      : adaptTenantCopy(pageTitle, lang)
    if (entry?.desc) document.querySelector('meta[name="description"]')?.setAttribute('content', adaptTenantCopy(entry.desc, lang))
  }, [pathname, products, lang, content.tenantKey, content.shortName, content.shopName])

  useEffect(() => {
    const theme = content.theme || {}
    const vars: Record<string, string> = {
      '--eva-bg': theme.bg || '#faf5f4',
      '--eva-surface': theme.surface || '#fffbfb',
      '--eva-surface-strong': theme.surfaceStrong || '#ffffff',
      '--eva-ink': theme.ink || '#2b2124',
      '--eva-muted': theme.muted || '#6d5a60',
      '--eva-line': theme.line || '#ecdedd',
      '--eva-line-strong': theme.lineStrong || '#dcc7c8',
      '--eva-rose': theme.accent || '#7a1e3c',
      '--eva-rose-dark': theme.accentDark || '#5a1129',
      '--eva-rose-soft': theme.accentSoft || '#f7ebef',
      '--eva-rose-tint': theme.accentTint || '#f2dde4',
      '--eva-orange': theme.warm || '#b0763c',
      '--eva-blush': theme.highlight || '#e8b0c1',
      '--eva-charcoal': theme.dark || '#2e1821',
      '--eva-green': theme.success || '#4e7a5e',
    }
    Object.entries(vars).forEach(([name, value]) => document.documentElement.style.setProperty(name, value))
    document.documentElement.style.background = vars['--eva-bg']
  }, [content.theme])


  useEffect(() => {
    if (content.tenantKey !== 'al-dafah') return
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    const previousIcon = icon?.href
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    const previousThemeColor = themeColor?.content
    if (icon) icon.href = '/al-dafah-mark.svg'
    if (themeColor) themeColor.content = '#F7F3EC'
    return () => {
      if (icon && previousIcon) icon.href = previousIcon
      if (themeColor && previousThemeColor !== undefined) themeColor.content = previousThemeColor
    }
  }, [content.tenantKey])

  useEffect(() => {
    if (content.tenantKey !== 'aalam-alqalaa') return
    const title = document.title
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    const previousDescription = description?.content
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    const previousIcon = icon?.href
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    const previousThemeColor = themeColor?.content
    const ogTitle = document.querySelector<HTMLMetaElement>('meta[property="og:title"]')
    const previousOgTitle = ogTitle?.content
    const ogDescription = document.querySelector<HTMLMetaElement>('meta[property="og:description"]')
    const previousOgDescription = ogDescription?.content

    document.title = 'عالم القلعة | هواتف وإلكترونيات وأجهزة ذكية'
    if (description) description.content = 'عالم القلعة منذ 2004. اكتشف الهواتف والأجهزة الذكية والصوتيات والطاقة والملحقات، مع ضمان ذهبي وتوصيل إلى جميع محافظات العراق.'
    if (icon) icon.href = '/aalam-alqalaa-mark.svg'
    if (themeColor) themeColor.content = '#15243D'
    if (ogTitle) ogTitle.content = document.title
    if (ogDescription) ogDescription.content = description?.content || ''

    return () => {
      document.title = title
      if (description && previousDescription !== undefined) description.content = previousDescription
      if (icon && previousIcon) icon.href = previousIcon
      if (themeColor && previousThemeColor) themeColor.content = previousThemeColor
      if (ogTitle && previousOgTitle) ogTitle.content = previousOgTitle
      if (ogDescription && previousOgDescription) ogDescription.content = previousOgDescription
    }
  }, [content.tenantKey])

  useEffect(() => {
    if (status === 'loading') return
    setCart((current) => reconcileCart(current, products))
  }, [products, status])

  useEffect(() => {
    if (status === 'loading') return
    setStoredCart(cart)
  }, [cart, status])

  useEffect(() => {
    setStoredWishlist(wishlist)
  }, [wishlist])

  useEffect(() => {
    if (!notice) return undefined
    const timer = window.setTimeout(() => setNoticeState(null), 2800)
    return () => window.clearTimeout(timer)
  }, [notice])

  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  const addToCart = (product: Product, color: ProductColor, length: number) => {
    const result = addCartItem(cart, product, color, length)
    if (!result.available) {
      setNotice(t('core.noticeUnavailable'))
      return
    }
    setCart(result.cart)
    setNotice(result.capped
      ? t('core.noticeCapped').replace('{name}', product.name)
      : t('core.noticeAdded').replace('{name}', product.name), 'cart')
  }

  const toggleWishlist = (slug: string) => {
    setWishlist((current) => {
      const exists = current.includes(slug)
      setNotice(exists ? t('core.noticeWishRemoved') : t('core.noticeWishAdded'), 'wishlist')
      return exists ? current.filter((item) => item !== slug) : [...current, slug]
    })
  }

  const updateCart = (key: string, length: number) => setCart((current) => updateCartItem(current, key, length))
  const deleteCart = (key: string) => setCart((current) => removeCartItem(current, key))
  const completeOrder = (orderNumber: string) => {
    setCart([])
    setStoredCart([])
    setNotice(t('core.noticeOrderSaved'))
    setLocation(`/order-confirmation/${encodeURIComponent(orderNumber)}`)
  }
  const skipToContent = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    document.getElementById('main-content')?.focus()
  }
  const cartMeters = cart.reduce((sum, item) => sum + item.length, 0)
  const pageProps = { products, categories, wishlist, onWish: toggleWishlist, onAdd: addToCart }
  const tenantRootClass = [
    'app-shell',
    content.tenantKey ? 'tenant-app tenant-app--' + content.tenantKey : '',
    content.tenantKey && VERTICAL_TENANT_KEYS.has(content.tenantKey) ? 'tenant-vertical-client' : '',
  ].filter(Boolean).join(' ')

  return (
    <div className={tenantRootClass} dir={lang === 'en' ? 'ltr' : 'rtl'}>
      <style>{shellStyles}</style>
      <a className="skip-link" href="#main-content" onClick={skipToContent}>{t('core.skipLink')}</a>
      <SiteHeader routes={routes} products={products} cartMeters={cartMeters} wishlistCount={wishlist.length} />
      <AdminAlerts />
      <div id="main-content" className="app-main" tabIndex={-1}>
        <Switch>
          <Route path="/" component={() => <HomePage {...pageProps} />} />
          <Route path="/catalog" component={() => <CatalogPage {...pageProps} status={status} />} />
          <Route path="/product/:slug">{(params) => <ProductPage {...pageProps} slug={params.slug} />}</Route>
          <Route path="/cart" component={() => <CartPage cart={cart} onUpdate={updateCart} onRemove={deleteCart} />} />
          <Route path="/checkout" component={() => <CheckoutPage cart={cart} onComplete={completeOrder} />} />
          <Route path="/favorites" component={() => <FavoritesPage {...pageProps} />} />
          <Route path="/about" component={AboutPage} />
          <Route path="/fabric-guide" component={() => <CatalogPage {...pageProps} status={status} />} />
          <Route path="/contact" component={ContactPage} />
          <Route path="/policies" component={PoliciesPage} />
          <Route path="/order-tracking" component={OrderTrackingPage} />
          <Route path="/order-confirmation/:orderNumber">{(params) => <OrderConfirmationPage orderNumber={safeDecode(params.orderNumber)} />}</Route>
          <Route path="/admin" component={() => null} />
          <Route component={NotFound} />
        </Switch>
      </div>
      <SiteFooter routes={routes} categories={categories} />
      <AdminSecret products={products} categories={categories} />
      <div className="toast-container">
        {notice && (
          <div className="toast" role="status" aria-live="polite">
            <span className="toast-icon"><Check size={15} /></span>
            <span>{notice.text}</span>
            {notice.link === 'cart' && <Link href="/cart" className="toast-link"><ShoppingBag size={14} />{t('core.toastCart')}</Link>}
            {notice.link === 'wishlist' && <Link href="/favorites" className="toast-link">{t('core.toastWishlist')}</Link>}
            <button type="button" className="toast-close" onClick={() => setNoticeState(null)} aria-label={t('core.toastClose')}><ArrowLeft size={14} /></button>
          </div>
        )}
      </div>
    </div>
  )
}

export default function App() {
  return (
    <LangProvider>
      <AppShell />
    </LangProvider>
  )
}
