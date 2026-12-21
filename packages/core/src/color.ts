/**
 * Picks a WCAG-readable foreground color (`#ffffff` or `#0f172a`) for a 6-digit hex background.
 * Keeps dynamic workspace brand colors accessible on portal headers and primary buttons.
 */
export function getReadableContrastColor(hexColor: string): '#ffffff' | '#0f172a' {
  const normalized = /^#[0-9a-fA-F]{6}$/.test(hexColor) ? hexColor.slice(1) : '0f172a'
  const r = Number.parseInt(normalized.slice(0, 2), 16) / 255
  const g = Number.parseInt(normalized.slice(2, 4), 16) / 255
  const b = Number.parseInt(normalized.slice(4, 6), 16) / 255

  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
  return luminance > 0.179 ? '#0f172a' : '#ffffff'
}
