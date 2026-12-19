import { Link } from 'wouter'
import { useT } from '@/lib/i18n'

interface LogoProps {
  light?: boolean
  glass?: boolean
}

export function Logo({ light = false, glass = false }: LogoProps) {
  const { t } = useT()
  const isDafah = typeof window !== 'undefined' && window.location.hostname.toLowerCase().startsWith('al-dafah.')
  const classes = ['logo', light ? 'logo-light' : '', glass ? 'glass-pill' : ''].filter(Boolean).join(' ')
  return (
    <Link href="/" className={classes} aria-label={t('core.logoHome')}>
      <span className={`logo-symbol${isDafah ? ' logo-symbol-dafah' : ''}`} aria-hidden="true">
        {isDafah ? <img src="/al-dafah-mark.svg" alt="" /> : <span />}
      </span>
      <span className="logo-copy">
        <strong>{isDafah ? 'الدفّة' : t('core.logoName')}</strong>
        <small>{isDafah ? 'مجمع الزي العربي' : t('core.logoTag')}</small>
      </span>
    </Link>
  )
}
