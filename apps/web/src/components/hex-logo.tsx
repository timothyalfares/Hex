interface HexLogoProps {
  size?: number
  className?: string
  twoTone?: boolean
}

const PLATE_PRIMARY =
  'M27.20 11.15L29.40 14.96Q30 16 29.40 17.04L23.60 27.09Q23 28.12 21.80 28.12H10.20Q9 28.12 8.40 27.09L6.20 23.27L11.75 20.07L12.40 21.20Q12.70 21.72 13.30 21.72H18.70Q19.30 21.72 19.60 21.20L22.30 16.52Q22.60 16 22.30 15.48L21.65 14.35Z'
const PLATE_SECONDARY =
  'M4.80 20.85L2.60 17.04Q2 16 2.60 14.96L8.40 4.91Q9 3.88 10.20 3.88H21.80Q23 3.88 23.60 4.91L25.80 8.73L20.25 11.93L19.60 10.80Q19.30 10.28 18.70 10.28H13.30Q12.70 10.28 12.40 10.80L9.70 15.48Q9.40 16 9.70 16.52L10.35 17.65Z'

export function HexLogo({ size = 28, className = '', twoTone = false }: HexLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 text-primary ${className}`.trim()}
    >
      <path d={PLATE_PRIMARY} fill="currentColor" />
      <path d={PLATE_SECONDARY} fill={twoTone ? '#156847' : 'currentColor'} />
    </svg>
  )
}
