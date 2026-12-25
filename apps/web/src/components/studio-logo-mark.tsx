import { isSafeLogoRenderUrl } from '@hex/core/logo'

type LogoSize = 'sm' | 'md' | 'lg'

interface StudioLogoMarkProps {
  logo: string | null | undefined
  name: string
  size?: LogoSize
  /** Optional fallback when no safe logo URL is configured (defaults to null). */
  fallback?: React.ReactNode
}

const CONTAINER_STYLES: Record<LogoSize, string> = {
  sm: 'h-7 w-7 rounded-[6px] p-0.5',
  md: 'h-9 max-w-[140px] rounded-md px-2 py-1',
  lg: 'h-11 max-w-[180px] rounded-md px-2.5 py-1.5',
}

const IMG_STYLES: Record<LogoSize, string> = {
  sm: 'h-full w-full object-contain',
  md: 'h-7 w-auto max-w-[124px] object-contain',
  lg: 'h-8 w-auto max-w-[160px] object-contain',
}

/**
 * Renders a studio's uploaded logo inside a neutral white container so dark transparent
 * PNG marks stay legible against colored portal headers and print cleanly to PDF.
 */
export function StudioLogoMark({ logo, name, size = 'md', fallback = null }: StudioLogoMarkProps) {
  if (!isSafeLogoRenderUrl(logo) || !logo) {
    return <>{fallback}</>
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center bg-white ring-1 ring-black/10 print:ring-0 ${CONTAINER_STYLES[size]}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={logo}
        alt={`${name} logo`}
        referrerPolicy="no-referrer"
        className={IMG_STYLES[size]}
      />
    </span>
  )
}
