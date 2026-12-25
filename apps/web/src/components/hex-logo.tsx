interface HexLogoProps {
  size?: number
  className?: string
}

export function HexLogo({ size = 28, className = '' }: HexLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 text-primary ${className}`.trim()}
    >
      <path d="M14 2L24.3923 8V20L14 26L3.6077 20V8L14 2Z" fill="currentColor" />
      <path
        d="M14 7.5L19.6292 10.75V17.25L14 20.5L8.37083 17.25V10.75L14 7.5Z"
        stroke="#FFFFFF"
        strokeWidth="1.75"
      />
    </svg>
  )
}
