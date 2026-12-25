import { z } from 'zod'
import { type CurrencyCode, addMoney, money } from './money'
import {
  INT4_MAX,
  OptionalNullableCalendarDateSchema,
  hasControlChars,
  optionalNullableText,
  parseCalendarDateUtc,
} from './validation'

export const MAX_IMPORT_TEXT_LENGTH = 32_000
export const MAX_IMPORT_MILESTONES = 50
export const MAX_IMPORT_FILE_BYTES = 100 * 1024

export const SAMPLE_SOW_IMPORT_TEXT = [
  'Milestone | Amount | Due Date | Description',
  'Discovery & Architecture | $4,000 | 2027-01-15 | Technical audit and sprint roadmap',
  'UI/UX Design & Prototype | $6,500 | 2027-02-01 | Interactive Figma flows and design system',
  'Core Engineering Build | $12,000 | 2027-02-28 | API, database, and client portal integration',
  'QA & Production Launch | $2,500 | 2027-03-10 | End-to-end testing and handover docs',
  'Total | $25,000 | |',
].join('\n')

export const ImportMilestoneItemSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Milestone title is required.')
      .max(160, 'Title is too long.')
      .refine((value) => !hasControlChars(value), {
        message: 'Title must be a single line without control characters.',
      }),
    description: optionalNullableText(4000, 'Description'),
    dueDate: OptionalNullableCalendarDateSchema,
    amountMinor: z
      .number()
      .int('Amount must be an integer in minor units.')
      .min(0, 'Amount cannot be negative.')
      .max(INT4_MAX, `Amount cannot exceed ${INT4_MAX} minor units.`),
  })
  .strict()

export type ImportMilestoneItemInput = z.infer<typeof ImportMilestoneItemSchema>

export const ImportMilestonesSchema = z
  .object({
    items: z
      .array(ImportMilestoneItemSchema)
      .min(1, 'Include at least one milestone to import.')
      .max(MAX_IMPORT_MILESTONES, `Import at most ${MAX_IMPORT_MILESTONES} milestones at a time.`),
  })
  .strict()

export type ImportMilestonesInput = z.infer<typeof ImportMilestonesSchema>

export type ImportRowWarningCode =
  | 'missing_amount'
  | 'invalid_amount'
  | 'negative_amount'
  | 'ambiguous_amount'
  | 'currency_mismatch'
  | 'invalid_date'
  | 'summary_row'
  | 'duplicate_title'
  | 'duplicate_existing'

export type ImportDetectedFormat = 'empty' | 'csv' | 'tsv' | 'markdown_table' | 'pipe' | 'sow_lines'

export interface ParsedMilestoneRow {
  id: string
  included: boolean
  title: string
  amountInput: string
  amountMinor: number | null
  dueDateInput: string
  description: string
  detectedCurrency: CurrencyCode | null
  warnings: ImportRowWarningCode[]
}

export interface MilestoneImportParseResult {
  format: ImportDetectedFormat
  rows: ParsedMilestoneRow[]
  totalDetectedRows: number
  truncatedCount: number
  inputTooLarge: boolean
  error: string | null
}

export type ParsedMoneyResult =
  | {
      ok: true
      amountMinor: number
      detectedCurrency: CurrencyCode | null
      currencyMismatch: boolean
    }
  | {
      ok: false
      code: 'missing_amount' | 'negative_amount' | 'ambiguous_amount' | 'invalid_amount'
    }

const DOLLAR_CURRENCIES = new Set<CurrencyCode>(['USD', 'AUD', 'CAD', 'SGD'])

const CURRENCY_PREFIX_TABLE: ReadonlyArray<readonly [string, CurrencyCode]> = [
  ['AU$', 'AUD'],
  ['US$', 'USD'],
  ['CA$', 'CAD'],
  ['SG$', 'SGD'],
  ['A$', 'AUD'],
  ['C$', 'CAD'],
  ['S$', 'SGD'],
  ['€', 'EUR'],
  ['£', 'GBP'],
]

const ISO_CODES: readonly CurrencyCode[] = ['USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD']

function sanitizeSingleLine(value: string, maxLength: number): string {
  let out = ''
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += ' '
    } else if (code >= 0x20 && code !== 0x7f) {
      out += value[i]
    }
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, maxLength)
}

function sanitizeDescription(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code !== 0x7f)) {
      out += value[i]
    }
  }
  return out.trim().slice(0, 4000)
}

export function normalizeMilestoneTitleKey(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ')
}

function stripParentheticalNotes(input: string): string {
  let result = ''
  let depth = 0
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (ch === '(') {
      depth += 1
    } else if (ch === ')' && depth > 0) {
      depth -= 1
    } else if (depth === 0) {
      result += ch
    }
  }
  return result
}

const EXACT_SUMMARY_TITLES = new Set([
  'total',
  'subtotal',
  'sub-total',
  'sub total',
  'grand total',
  'project total',
  'estimated total',
  'total fee',
  'total fees',
  'total cost',
  'total price',
  'total amount',
  'total investment',
  'total due',
  'total payable',
  'total excl gst',
  'total ex gst',
  'total incl gst',
  'total inc gst',
  'total excl tax',
  'total ex tax',
  'total incl tax',
  'total inc tax',
  'total excl vat',
  'total ex vat',
  'total incl vat',
  'total inc vat',
  'tax',
  'gst',
  'vat',
  'sales tax',
  'balance due',
  'amount due',
])

export function isSummaryRowTitle(title: string): boolean {
  const withoutParens = stripParentheticalNotes(title)
  const normalized = withoutParens
    .toLowerCase()
    .replaceAll('.', '')
    .replace(/[:\-–—]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return EXACT_SUMMARY_TITLES.has(normalized)
}

function extractCurrency(raw: string): {
  rest: string
  detectedCurrency: CurrencyCode | null
  hasGenericDollar: boolean
  isNegative: boolean
} {
  let text = raw.trim()
  let isNegative = false

  if (text.startsWith('(') && text.endsWith(')') && text.length > 2) {
    isNegative = true
    text = text.slice(1, -1).trim()
  }

  if (text.startsWith('-')) {
    isNegative = true
    text = text.slice(1).trim()
  }

  const upper = text.toUpperCase()
  let detectedCurrency: CurrencyCode | null = null
  let hasGenericDollar = false

  for (const code of ISO_CODES) {
    if (upper.startsWith(`${code} `) || upper.startsWith(`${code}$`)) {
      detectedCurrency = code
      text = text.slice(code.length).trim()
      break
    }
    if (upper.endsWith(` ${code}`)) {
      detectedCurrency = code
      text = text.slice(0, text.length - code.length).trim()
      break
    }
  }

  if (text.startsWith('-')) {
    isNegative = true
    text = text.slice(1).trim()
  }

  for (const [symbol, code] of CURRENCY_PREFIX_TABLE) {
    if (text.toUpperCase().startsWith(symbol)) {
      if (detectedCurrency === null) detectedCurrency = code
      text = text.slice(symbol.length).trim()
      break
    }
  }

  if (text.startsWith('$')) {
    hasGenericDollar = true
    text = text.slice(1).trim()
  }

  if (text.startsWith('-')) {
    isNegative = true
    text = text.slice(1).trim()
  }

  return { rest: text.trim(), detectedCurrency, hasGenericDollar, isNegative }
}

function isCurrencyMismatch(
  detectedCurrency: CurrencyCode | null,
  hasGenericDollar: boolean,
  projectCurrency: CurrencyCode,
): boolean {
  if (detectedCurrency !== null) return detectedCurrency !== projectCurrency
  if (hasGenericDollar && !DOLLAR_CURRENCIES.has(projectCurrency)) return true
  return false
}

function isDigitsOnly(value: string): boolean {
  if (value.length === 0) return false
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 0x30 || code > 0x39) return false
  }
  return true
}

function parseGroupedWholeNumber(rawWhole: string): bigint | null {
  if (isDigitsOnly(rawWhole)) return BigInt(rawWhole)
  if (!rawWhole.includes(',')) return null
  const groups = rawWhole.split(',')
  if (groups.length < 2) return null
  if (!isDigitsOnly(groups[0] ?? '') || (groups[0]?.length ?? 0) > 3) return null
  for (let i = 1; i < groups.length; i++) {
    const part = groups[i] ?? ''
    if (part.length !== 3 || !isDigitsOnly(part)) return null
  }
  return BigInt(groups.join(''))
}

/**
 * Strictly parses a human-entered amount into integer minor units using BigInt arithmetic.
 * Never uses floating-point multiplication (`parseFloat * 100`).
 */
export function parseMinorUnitsFromString(
  raw: string,
  projectCurrency: CurrencyCode,
): ParsedMoneyResult {
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    return { ok: false, code: 'missing_amount' }
  }

  const { rest, detectedCurrency, hasGenericDollar, isNegative } = extractCurrency(trimmed)
  if (rest.length === 0) {
    return { ok: false, code: 'missing_amount' }
  }
  if (isNegative) {
    return { ok: false, code: 'negative_amount' }
  }

  let body = rest
  let isThousandsShorthand = false
  if (body.endsWith('k') || body.endsWith('K')) {
    isThousandsShorthand = true
    body = body.slice(0, -1).trim()
    if (body.length === 0) return { ok: false, code: 'invalid_amount' }
  }

  // Flag European-style decimal comma or mixed separators instead of guessing silently.
  if (body.includes(',') && body.includes('.')) {
    if (body.lastIndexOf(',') > body.lastIndexOf('.')) {
      return { ok: false, code: 'ambiguous_amount' }
    }
  } else if (body.includes(',')) {
    const groups = body.split(',')
    const lastGroup = groups[groups.length - 1] ?? ''
    if (groups.length === 2 && lastGroup.length > 0 && lastGroup.length <= 2) {
      return { ok: false, code: 'ambiguous_amount' }
    }
  }

  const dotParts = body.split('.')
  if (dotParts.length > 2) {
    return { ok: false, code: 'ambiguous_amount' }
  }

  const rawWhole = dotParts[0] ?? ''
  const rawFrac = dotParts[1] ?? ''

  if (dotParts.length === 2 && !isDigitsOnly(rawFrac)) {
    return { ok: false, code: 'invalid_amount' }
  }

  const whole = parseGroupedWholeNumber(rawWhole)
  if (whole === null) {
    return { ok: false, code: 'invalid_amount' }
  }

  let minorBigInt: bigint
  if (isThousandsShorthand) {
    // 1k = 1000.00 = 100_000 minor units (max 3 decimal places to stay on exact integer cents).
    if (rawFrac.length > 3) {
      return { ok: false, code: 'ambiguous_amount' }
    }
    const paddedFrac = rawFrac.padEnd(3, '0')
    minorBigInt = whole * 100_000n + BigInt(paddedFrac) * 100n
  } else {
    if (rawFrac.length > 2) {
      return { ok: false, code: 'ambiguous_amount' }
    }
    const paddedFrac = rawFrac.padEnd(2, '0')
    minorBigInt = whole * 100n + BigInt(paddedFrac)
  }

  if (minorBigInt < 0n || minorBigInt > BigInt(INT4_MAX)) {
    return { ok: false, code: 'invalid_amount' }
  }

  return {
    ok: true,
    amountMinor: Number(minorBigInt),
    detectedCurrency,
    currencyMismatch: isCurrencyMismatch(detectedCurrency, hasGenericDollar, projectCurrency),
  }
}

export function formatMinorUnitsInput(amountMinor: number): string {
  const whole = Math.floor(amountMinor / 100)
  const cents = amountMinor % 100
  return cents === 0 ? String(whole) : `${whole}.${String(cents).padStart(2, '0')}`
}

function parseDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = []
  let current = ''
  let inQuotes = false

  for (let i = 0; i < line.length; i++) {
    const ch = line[i] ?? ''
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        current += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === delimiter) {
      cells.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  cells.push(current.trim())
  return cells
}

function stripOuterPipes(line: string): string[] {
  let trimmed = line.trim()
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1)
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1)
  return trimmed.split('|').map((cell) => cell.trim())
}

function isMarkdownSeparatorLine(line: string): boolean {
  const cells = stripOuterPipes(line)
  if (cells.length === 0) return false
  return cells.every((cell) => {
    const stripped = cell.replaceAll(':', '').replaceAll('-', '').trim()
    return cell.includes('-') && stripped.length === 0
  })
}

const TITLE_HEADERS = new Set(['title', 'milestone', 'phase', 'deliverable', 'name', 'item'])
const AMOUNT_HEADERS = new Set(['amount', 'price', 'fee', 'cost', 'budget', 'value', 'total'])
const DATE_HEADERS = new Set(['due', 'due date', 'duedate', 'date', 'target date', 'deadline'])
const DESC_HEADERS = new Set(['description', 'desc', 'notes', 'note', 'details', 'scope'])

interface ColumnMapping {
  titleIdx: number
  amountIdx: number
  dueIdx: number
  descIdx: number
}

function detectHeaderMapping(cells: string[]): ColumnMapping | null {
  let titleIdx = -1
  let amountIdx = -1
  let dueIdx = -1
  let descIdx = -1

  for (let i = 0; i < cells.length; i++) {
    const key = (cells[i] ?? '').toLowerCase().replaceAll('_', ' ').replace(/\s+/g, ' ').trim()
    if (titleIdx === -1 && TITLE_HEADERS.has(key)) titleIdx = i
    else if (amountIdx === -1 && AMOUNT_HEADERS.has(key)) amountIdx = i
    else if (dueIdx === -1 && DATE_HEADERS.has(key)) dueIdx = i
    else if (descIdx === -1 && DESC_HEADERS.has(key)) descIdx = i
  }

  if (titleIdx === -1) return null
  if (amountIdx === -1 && dueIdx === -1 && descIdx === -1) return null
  return { titleIdx, amountIdx, dueIdx, descIdx }
}

function defaultMapping(columnCount: number): ColumnMapping {
  return {
    titleIdx: 0,
    amountIdx: columnCount >= 2 ? 1 : -1,
    dueIdx: columnCount >= 3 ? 2 : -1,
    descIdx: columnCount >= 4 ? 3 : -1,
  }
}

function isStandaloneDate(value: string): boolean {
  return value.length === 10 && parseCalendarDateUtc(value) !== null
}

function isStandaloneMoney(value: string, projectCurrency: CurrencyCode): boolean {
  const parsed = parseMinorUnitsFromString(value, projectCurrency)
  return parsed.ok
}

function stripListMarker(line: string): string {
  const trimmed = line.trim()
  for (const prefix of ['- ', '* ', '• ', '· ', '– ', '— ']) {
    if (trimmed.startsWith(prefix)) {
      return trimmed.slice(prefix.length).trim()
    }
  }
  let idx = 0
  while (
    idx < trimmed.length &&
    trimmed.charCodeAt(idx) >= 0x30 &&
    trimmed.charCodeAt(idx) <= 0x39
  ) {
    idx += 1
  }
  if (idx > 0 && idx <= 3 && (trimmed[idx] === '.' || trimmed[idx] === ')')) {
    if (trimmed[idx + 1] === ' ') {
      return trimmed.slice(idx + 2).trim()
    }
  }
  return trimmed
}

function extractTrailingDueDate(line: string): { rest: string; dueDate: string } {
  const trimmed = line.trim()
  // Match "(due YYYY-MM-DD)" at end of line without regex backtracking.
  const lower = trimmed.toLowerCase()
  const parenIdx = lower.lastIndexOf('(due ')
  if (parenIdx !== -1 && trimmed.endsWith(')')) {
    const candidate = trimmed.slice(parenIdx + 5, -1).trim()
    if (isStandaloneDate(candidate)) {
      return { rest: trimmed.slice(0, parenIdx).trim(), dueDate: candidate }
    }
  }
  const dueIdx = lower.lastIndexOf(' due ')
  if (dueIdx !== -1) {
    const candidate = trimmed.slice(dueIdx + 5).trim()
    if (isStandaloneDate(candidate)) {
      return { rest: trimmed.slice(0, dueIdx).trim(), dueDate: candidate }
    }
  }
  return { rest: trimmed, dueDate: '' }
}

function splitFreeformTitleAndAmount(
  rawLine: string,
  projectCurrency: CurrencyCode,
): { title: string; amountInput: string; dueDateInput: string } {
  const withoutMarker = stripListMarker(rawLine)
  const { rest, dueDate } = extractTrailingDueDate(withoutMarker)

  for (const sep of [' — ', ' – ', ' - ', ': ', ' | ']) {
    const sepIdx = rest.lastIndexOf(sep)
    if (sepIdx > 0) {
      const candidateTitle = rest.slice(0, sepIdx).trim()
      const candidateAmount = rest.slice(sepIdx + sep.length).trim()
      const parsed = parseMinorUnitsFromString(candidateAmount, projectCurrency)
      if (parsed.ok) {
        return { title: candidateTitle, amountInput: candidateAmount, dueDateInput: dueDate }
      }
      if (parsed.code === 'negative_amount' || parsed.code === 'ambiguous_amount') {
        return { title: candidateTitle, amountInput: candidateAmount, dueDateInput: dueDate }
      }
    }
  }

  // Fallback: last whitespace token looks like a currency/number amount (e.g. "Design $4,500").
  const lastSpace = rest.lastIndexOf(' ')
  if (lastSpace > 0) {
    const candidateTitle = rest.slice(0, lastSpace).trim()
    const candidateAmount = rest.slice(lastSpace + 1).trim()
    if (isStandaloneMoney(candidateAmount, projectCurrency)) {
      return { title: candidateTitle, amountInput: candidateAmount, dueDateInput: dueDate }
    }
  }

  return { title: rest, amountInput: '', dueDateInput: dueDate }
}

function buildRow(
  id: string,
  rawTitle: string,
  rawAmount: string,
  rawDueDate: string,
  rawDescription: string,
  projectCurrency: CurrencyCode,
): ParsedMilestoneRow {
  const title = sanitizeSingleLine(rawTitle, 160)
  const amountInput = rawAmount.trim()
  const dueDateInput = rawDueDate.trim()
  const description = sanitizeDescription(rawDescription)
  const warnings: ImportRowWarningCode[] = []

  const moneyResult = parseMinorUnitsFromString(amountInput, projectCurrency)
  let amountMinor: number | null = null
  let detectedCurrency: CurrencyCode | null = null
  if (moneyResult.ok) {
    amountMinor = moneyResult.amountMinor
    detectedCurrency = moneyResult.detectedCurrency
    if (moneyResult.currencyMismatch) warnings.push('currency_mismatch')
  } else {
    warnings.push(moneyResult.code)
  }

  if (dueDateInput.length > 0 && !isStandaloneDate(dueDateInput)) {
    warnings.push('invalid_date')
  }

  const isSummary = isSummaryRowTitle(title)
  if (isSummary) {
    warnings.push('summary_row')
  }

  return {
    id,
    included: !isSummary,
    title,
    amountInput,
    amountMinor,
    dueDateInput,
    description,
    detectedCurrency,
    warnings,
  }
}

export function annotateDuplicateWarnings(
  rows: readonly ParsedMilestoneRow[],
  existingTitles: readonly string[] = [],
): ParsedMilestoneRow[] {
  const existingSet = new Set(existingTitles.map(normalizeMilestoneTitleKey).filter(Boolean))
  const counts = new Map<string, number>()

  for (const row of rows) {
    const key = normalizeMilestoneTitleKey(row.title)
    if (!key) continue
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  return rows.map((row) => {
    const key = normalizeMilestoneTitleKey(row.title)
    const filtered: ImportRowWarningCode[] = row.warnings.filter(
      (warning) => warning !== 'duplicate_title' && warning !== 'duplicate_existing',
    )
    if (key.length > 0 && existingSet.has(key)) {
      filtered.push('duplicate_existing')
    }
    if (key.length > 0 && (counts.get(key) ?? 0) > 1) {
      filtered.push('duplicate_title')
    }
    return { ...row, warnings: filtered }
  })
}

function detectFormat(lines: string[], projectCurrency: CurrencyCode): ImportDetectedFormat {
  if (lines.length === 0) return 'empty'

  const pipeLines = lines.filter((line) => line.includes('|'))
  const hasMarkdownSeparator = lines.some(isMarkdownSeparatorLine)
  if (hasMarkdownSeparator && pipeLines.length >= 2) {
    return 'markdown_table'
  }
  if (pipeLines.length >= 1 && pipeLines.length >= lines.length / 2) {
    return 'pipe'
  }

  const tabLines = lines.filter((line) => line.includes('\t'))
  if (tabLines.length >= 1 && tabLines.length >= lines.length / 2) {
    return 'tsv'
  }

  const firstCsvCells = parseDelimitedLine(lines[0] ?? '', ',')
  if (firstCsvCells.length >= 2 && detectHeaderMapping(firstCsvCells) !== null) {
    return 'csv'
  }

  const commaRowCount = lines.filter((line) => {
    const cells = parseDelimitedLine(line, ',')
    return cells.length >= 2 && isStandaloneMoney(cells[1] ?? '', projectCurrency)
  }).length
  if (commaRowCount >= 1 && commaRowCount >= lines.length / 2) {
    return 'csv'
  }

  return 'sow_lines'
}

export function parseMilestoneImportText(
  rawText: string,
  projectCurrency: CurrencyCode,
  existingTitles: readonly string[] = [],
): MilestoneImportParseResult {
  if (rawText.length > MAX_IMPORT_TEXT_LENGTH) {
    return {
      format: 'empty',
      rows: [],
      totalDetectedRows: 0,
      truncatedCount: 0,
      inputTooLarge: true,
      error: `Paste is too large (max ${MAX_IMPORT_TEXT_LENGTH.toLocaleString()} characters).`,
    }
  }

  const lines = rawText
    .replaceAll('\r\n', '\n')
    .replaceAll('\r', '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

  if (lines.length === 0) {
    return {
      format: 'empty',
      rows: [],
      totalDetectedRows: 0,
      truncatedCount: 0,
      inputTooLarge: false,
      error: null,
    }
  }

  const format = detectFormat(lines, projectCurrency)
  const parsedRows: ParsedMilestoneRow[] = []

  if (format === 'markdown_table' || format === 'pipe' || format === 'tsv' || format === 'csv') {
    const tableRows = lines
      .filter((line) => !(format === 'markdown_table' && isMarkdownSeparatorLine(line)))
      .map((line) => {
        if (format === 'markdown_table' || format === 'pipe') return stripOuterPipes(line)
        if (format === 'tsv') return parseDelimitedLine(line, '\t')
        return parseDelimitedLine(line, ',')
      })
      .filter((cells) => cells.some((cell) => cell.length > 0))

    let startIndex = 0
    let mapping = defaultMapping(tableRows[0]?.length ?? 1)
    const detectedHeader = tableRows[0] ? detectHeaderMapping(tableRows[0]) : null
    if (detectedHeader) {
      mapping = detectedHeader
      startIndex = 1
    }

    for (let i = startIndex; i < tableRows.length; i++) {
      const cells = tableRows[i] ?? []
      const title = cells[mapping.titleIdx] ?? ''
      if (title.trim().length === 0) continue
      const amount = mapping.amountIdx >= 0 ? (cells[mapping.amountIdx] ?? '') : ''
      const dueDate = mapping.dueIdx >= 0 ? (cells[mapping.dueIdx] ?? '') : ''
      const description = mapping.descIdx >= 0 ? (cells[mapping.descIdx] ?? '') : ''
      parsedRows.push(
        buildRow(
          `row-${parsedRows.length + 1}`,
          title,
          amount,
          dueDate,
          description,
          projectCurrency,
        ),
      )
    }
  } else {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? ''
      const freeform = splitFreeformTitleAndAmount(line, projectCurrency)

      // Multi-line PDF / Docs table paste: "Discovery\n$4,000" (optionally followed by YYYY-MM-DD).
      if (freeform.amountInput.length === 0 && i + 1 < lines.length) {
        const nextLine = lines[i + 1] ?? ''
        if (
          !isStandaloneMoney(freeform.title, projectCurrency) &&
          isStandaloneMoney(nextLine, projectCurrency)
        ) {
          let dueDateInput = freeform.dueDateInput
          i += 1
          if (dueDateInput.length === 0 && i + 1 < lines.length) {
            const maybeDate = lines[i + 1] ?? ''
            if (isStandaloneDate(maybeDate)) {
              dueDateInput = maybeDate
              i += 1
            }
          }
          parsedRows.push(
            buildRow(
              `row-${parsedRows.length + 1}`,
              freeform.title,
              nextLine,
              dueDateInput,
              '',
              projectCurrency,
            ),
          )
          continue
        }
      }

      parsedRows.push(
        buildRow(
          `row-${parsedRows.length + 1}`,
          freeform.title,
          freeform.amountInput,
          freeform.dueDateInput,
          '',
          projectCurrency,
        ),
      )
    }
  }

  const totalDetectedRows = parsedRows.length
  const capped = parsedRows.slice(0, MAX_IMPORT_MILESTONES)
  const truncatedCount = Math.max(0, totalDetectedRows - capped.length)

  return {
    format,
    rows: annotateDuplicateWarnings(capped, existingTitles),
    totalDetectedRows,
    truncatedCount,
    inputTooLarge: false,
    error: null,
  }
}

export function computeImportPreviewTotal(
  rows: readonly Pick<ParsedMilestoneRow, 'included' | 'amountMinor'>[],
  currency: CurrencyCode,
): { includedCount: number; totalMinor: number; hasInvalidIncludedAmount: boolean } {
  let total = money(0, currency)
  let includedCount = 0
  let hasInvalidIncludedAmount = false

  for (const row of rows) {
    if (!row.included) continue
    includedCount += 1
    if (row.amountMinor === null) {
      hasInvalidIncludedAmount = true
      continue
    }
    total = addMoney(total, money(row.amountMinor, currency))
  }

  return { includedCount, totalMinor: total.amountMinor, hasInvalidIncludedAmount }
}
