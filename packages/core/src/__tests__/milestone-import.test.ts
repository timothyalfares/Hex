import { describe, expect, it } from 'vitest'
import {
  ImportMilestonesSchema,
  MAX_IMPORT_MILESTONES,
  MAX_IMPORT_TEXT_LENGTH,
  SAMPLE_SOW_IMPORT_TEXT,
  annotateDuplicateWarnings,
  computeImportPreviewTotal,
  isSummaryRowTitle,
  parseMilestoneImportText,
  parseMinorUnitsFromString,
} from '../milestone-import'

describe('@hex/core/milestone-import', () => {
  describe('parseMinorUnitsFromString', () => {
    it('parses exact integer minor units without floating-point drift', () => {
      expect(parseMinorUnitsFromString('$4,250.50', 'USD')).toEqual({
        ok: true,
        amountMinor: 425050,
        detectedCurrency: null,
        currencyMismatch: false,
      })
      expect(parseMinorUnitsFromString('0.14', 'USD')).toEqual({
        ok: true,
        amountMinor: 14,
        detectedCurrency: null,
        currencyMismatch: false,
      })
      expect(parseMinorUnitsFromString('$4k', 'USD')).toEqual({
        ok: true,
        amountMinor: 400000,
        detectedCurrency: null,
        currencyMismatch: false,
      })
      expect(parseMinorUnitsFromString('A$4.5k', 'AUD')).toEqual({
        ok: true,
        amountMinor: 450000,
        detectedCurrency: 'AUD',
        currencyMismatch: false,
      })
      expect(parseMinorUnitsFromString('1250.5', 'USD')).toEqual({
        ok: true,
        amountMinor: 125050,
        detectedCurrency: null,
        currencyMismatch: false,
      })
      expect(parseMinorUnitsFromString('0', 'USD')).toEqual({
        ok: true,
        amountMinor: 0,
        detectedCurrency: null,
        currencyMismatch: false,
      })
    })

    it('flags currency mismatches without converting FX', () => {
      expect(parseMinorUnitsFromString('€3,000', 'USD')).toEqual({
        ok: true,
        amountMinor: 300000,
        detectedCurrency: 'EUR',
        currencyMismatch: true,
      })
      expect(parseMinorUnitsFromString('AUD 500', 'USD')).toEqual({
        ok: true,
        amountMinor: 50000,
        detectedCurrency: 'AUD',
        currencyMismatch: true,
      })
      expect(parseMinorUnitsFromString('$500', 'EUR')).toEqual({
        ok: true,
        amountMinor: 50000,
        detectedCurrency: null,
        currencyMismatch: true,
      })
    })

    it('rejects negative, ambiguous, >2 decimal, empty, and overflow values', () => {
      expect(parseMinorUnitsFromString('', 'USD')).toEqual({ ok: false, code: 'missing_amount' })
      expect(parseMinorUnitsFromString('$-100', 'USD')).toEqual({
        ok: false,
        code: 'negative_amount',
      })
      expect(parseMinorUnitsFromString('($250)', 'USD')).toEqual({
        ok: false,
        code: 'negative_amount',
      })
      expect(parseMinorUnitsFromString('1.234,56', 'EUR')).toEqual({
        ok: false,
        code: 'ambiguous_amount',
      })
      expect(parseMinorUnitsFromString('12,50', 'USD')).toEqual({
        ok: false,
        code: 'ambiguous_amount',
      })
      expect(parseMinorUnitsFromString('12.345', 'USD')).toEqual({
        ok: false,
        code: 'ambiguous_amount',
      })
      expect(parseMinorUnitsFromString('$4.1234k', 'USD')).toEqual({
        ok: false,
        code: 'ambiguous_amount',
      })
      expect(parseMinorUnitsFromString('99999999.99', 'USD')).toEqual({
        ok: false,
        code: 'invalid_amount',
      })
    })
  })

  describe('isSummaryRowTitle', () => {
    it('flags common SOW summary/tax rows and avoids false positives', () => {
      expect(isSummaryRowTitle('Total')).toBe(true)
      expect(isSummaryRowTitle('Subtotal:')).toBe(true)
      expect(isSummaryRowTitle('GST (10%)')).toBe(true)
      expect(isSummaryRowTitle('Total (inc. GST)')).toBe(true)
      expect(isSummaryRowTitle('Balance Due')).toBe(true)
      expect(isSummaryRowTitle('Tax calculator UI')).toBe(false)
      expect(isSummaryRowTitle('Total redesign phase')).toBe(false)
    })
  })

  describe('parseMilestoneImportText', () => {
    it('parses CSV with quoted commas and header mapping', () => {
      const csv = [
        'Phase,Fee,Due Date,Notes',
        '"Discovery, Audit & Kickoff","$4,000.00",2027-01-15,"Stakeholder interviews, roadmap"',
        'Build,12000,2027-02-28,Core app',
        'Subtotal,"$16,000.00",,',
      ].join('\n')

      const result = parseMilestoneImportText(csv, 'USD')
      expect(result.format).toBe('csv')
      expect(result.rows).toHaveLength(3)
      expect(result.rows[0]).toMatchObject({
        included: true,
        title: 'Discovery, Audit & Kickoff',
        amountMinor: 400000,
        dueDateInput: '2027-01-15',
        description: 'Stakeholder interviews, roadmap',
        warnings: [],
      })
      expect(result.rows[2]).toMatchObject({
        included: false,
        title: 'Subtotal',
        warnings: ['summary_row'],
      })
    })

    it('parses TSV and markdown tables', () => {
      const tsv = 'Discovery\t$4,000\t2027-01-15\nLaunch\t$2,000\t2027-02-01'
      const tsvResult = parseMilestoneImportText(tsv, 'USD')
      expect(tsvResult.format).toBe('tsv')
      expect(tsvResult.rows).toHaveLength(2)
      expect(tsvResult.rows[0]?.amountMinor).toBe(400000)

      const md = [
        '| Milestone | Amount | Due |',
        '| --- | ---: | --- |',
        '| Wireframes | $6,500 | 2027-01-20 |',
        '| Total | $6,500 | |',
      ].join('\n')
      const mdResult = parseMilestoneImportText(md, 'USD')
      expect(mdResult.format).toBe('markdown_table')
      expect(mdResult.rows).toHaveLength(2)
      expect(mdResult.rows[1]?.included).toBe(false)
      expect(mdResult.rows[1]?.warnings).toContain('summary_row')
    })

    it('parses the built-in sample SOW text cleanly with Total unchecked', () => {
      const result = parseMilestoneImportText(SAMPLE_SOW_IMPORT_TEXT, 'USD')
      expect(result.format).toBe('pipe')
      expect(result.rows).toHaveLength(5)
      const totals = computeImportPreviewTotal(result.rows, 'USD')
      expect(totals).toEqual({
        includedCount: 4,
        totalMinor: 2_500_000,
        hasInvalidIncludedAmount: false,
      })
    })

    it('parses bulleted and numbered SOW lines and multi-line PDF/Docs pastes', () => {
      const sow = [
        '- Discovery — $4,000 (due 2027-01-15)',
        '1. Wireframes: $6,500',
        'Build & Integration',
        '$12,000',
        '2027-02-28',
        'QA & Launch due 2027-03-10',
      ].join('\n')

      const result = parseMilestoneImportText(sow, 'USD')
      expect(result.format).toBe('sow_lines')
      expect(result.rows).toHaveLength(4)
      expect(result.rows[0]).toMatchObject({
        title: 'Discovery',
        amountMinor: 400000,
        dueDateInput: '2027-01-15',
      })
      expect(result.rows[1]).toMatchObject({
        title: 'Wireframes',
        amountMinor: 650000,
      })
      expect(result.rows[2]).toMatchObject({
        title: 'Build & Integration',
        amountMinor: 1200000,
        dueDateInput: '2027-02-28',
      })
      expect(result.rows[3]).toMatchObject({
        title: 'QA & Launch',
        amountMinor: null,
        dueDateInput: '2027-03-10',
        warnings: ['missing_amount'],
      })
    })

    it('flags invalid dates and duplicate titles (within batch and existing)', () => {
      const text = ['Discovery | $4,000 | 2027-02-31', 'QA | $1,000', 'qa | $1,500'].join('\n')
      const result = parseMilestoneImportText(text, 'USD', ['discovery'])
      expect(result.rows[0]?.warnings).toContain('invalid_date')
      expect(result.rows[0]?.warnings).toContain('duplicate_existing')
      expect(result.rows[1]?.warnings).toContain('duplicate_title')
      expect(result.rows[2]?.warnings).toContain('duplicate_title')

      const secondRow = result.rows[1]
      expect(secondRow).toBeDefined()
      if (!secondRow) return
      const updated = annotateDuplicateWarnings([secondRow], ['Discovery'])
      expect(updated[0]?.warnings).not.toContain('duplicate_title')
    })

    it('enforces max row count (50) and max input length (32,000 chars)', () => {
      const many = Array.from(
        { length: MAX_IMPORT_MILESTONES + 5 },
        (_, i) => `Phase ${i + 1} | $100`,
      ).join('\n')
      const capped = parseMilestoneImportText(many, 'USD')
      expect(capped.rows).toHaveLength(MAX_IMPORT_MILESTONES)
      expect(capped.totalDetectedRows).toBe(MAX_IMPORT_MILESTONES + 5)
      expect(capped.truncatedCount).toBe(5)

      const huge = 'a'.repeat(MAX_IMPORT_TEXT_LENGTH + 1)
      const rejected = parseMilestoneImportText(huge, 'USD')
      expect(rejected.inputTooLarge).toBe(true)
      expect(rejected.rows).toHaveLength(0)
    })
  })

  describe('ImportMilestonesSchema', () => {
    it('accepts valid payloads and rejects control chars, empty items, unknown keys, and >50 rows', () => {
      const ok = ImportMilestonesSchema.safeParse({
        items: [
          {
            title: 'Discovery',
            description: 'Initial audit',
            dueDate: '2027-01-15',
            amountMinor: 400000,
          },
        ],
      })
      expect(ok.success).toBe(true)

      expect(ImportMilestonesSchema.safeParse({ items: [] }).success).toBe(false)
      expect(
        ImportMilestonesSchema.safeParse({
          items: [{ title: 'Bad\nTitle', amountMinor: 100 }],
        }).success,
      ).toBe(false)
      expect(
        ImportMilestonesSchema.safeParse({
          items: [{ title: 'Valid', amountMinor: 100, currency: 'EUR' }],
        }).success,
      ).toBe(false)
      expect(
        ImportMilestonesSchema.safeParse({
          items: Array.from({ length: MAX_IMPORT_MILESTONES + 1 }, (_, i) => ({
            title: `P${i}`,
            amountMinor: 100,
          })),
        }).success,
      ).toBe(false)
    })
  })
})
