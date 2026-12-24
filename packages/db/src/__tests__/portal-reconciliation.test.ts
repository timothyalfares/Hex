import { describe, expect, it, vi } from 'vitest'
import type { Database } from '../client'
import { DrizzlePortalRepository } from '../repositories/portal-repository'
import { auditLog, invoice, payment } from '../schema'

function createReconciliationDb(options: {
  invoiceStatus: 'void' | 'paid'
  existingPaymentByEvent?: boolean
  existingPaymentByRef?: boolean
}) {
  const inserts: Array<{ table: unknown; values: Record<string, unknown> }> = []
  let paymentSelectCalls = 0

  const makeChain = (rows: unknown[]) => {
    const chain = {
      where: () => chain,
      for: () => chain,
      limit: async () => rows,
    }
    return chain
  }

  const tx = {
    select: () => ({
      from: (table: unknown) => {
        if (table === payment) {
          paymentSelectCalls += 1
          if (paymentSelectCalls === 1) {
            return makeChain(options.existingPaymentByEvent ? [{ id: 'pay-evt' }] : [])
          }
          return makeChain(options.existingPaymentByRef ? [{ id: 'pay-ref' }] : [])
        }
        if (table === invoice) {
          return makeChain([
            {
              id: 'inv-1',
              organizationId: 'org-1',
              invoiceNumber: 'INV-0001',
              status: options.invoiceStatus,
              currency: 'USD',
              totalMinor: 100_000,
            },
          ])
        }
        return makeChain([])
      },
    }),
    insert: (table: unknown) => ({
      values: async (values: Record<string, unknown>) => {
        inserts.push({ table, values })
      },
    }),
  }

  const db = {
    transaction: async <T>(fn: (trx: typeof tx) => Promise<T>) => fn(tx),
  } as unknown as Database

  return { db, inserts }
}

describe('DrizzlePortalRepository.settleStripeWebhookPayment reconciliation', () => {
  it('records payment.reconciliation_required and returns duplicate:true for voided invoices', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const mock = createReconciliationDb({ invoiceStatus: 'void' })
    const repo = new DrizzlePortalRepository(mock.db)

    const result = await repo.settleStripeWebhookPayment({
      eventId: 'evt_void_1',
      organizationId: 'org-1',
      invoiceId: 'inv-1',
      amountMinor: 100_000,
      currency: 'USD',
      providerRef: 'pi_void_1',
    })

    expect(result).toEqual({ settled: false, duplicate: true })
    expect(warnSpy).toHaveBeenCalledWith('[hex:payment:reconciliation_required]', {
      reason: 'invoice_voided',
    })
    expect(mock.inserts).toEqual([
      {
        table: auditLog,
        values: expect.objectContaining({
          organizationId: 'org-1',
          actorType: 'system',
          action: 'payment.reconciliation_required',
          entityType: 'invoice',
          entityId: 'inv-1',
          metadata: expect.objectContaining({
            reason: 'invoice_voided',
            eventId: 'evt_void_1',
            providerRef: 'pi_void_1',
          }),
        }),
      },
    ])
    warnSpy.mockRestore()
  })

  it('flags distinct double payment on already-paid invoice while staying quiet for matching ref', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const doublePay = createReconciliationDb({
      invoiceStatus: 'paid',
      existingPaymentByRef: false,
    })
    const doubleRes = await new DrizzlePortalRepository(doublePay.db).settleStripeWebhookPayment({
      eventId: 'evt_double_1',
      organizationId: 'org-1',
      invoiceId: 'inv-1',
      amountMinor: 100_000,
      currency: 'USD',
      providerRef: 'pi_second',
    })
    expect(doubleRes).toEqual({ settled: false, duplicate: true })
    expect(doublePay.inserts).toHaveLength(1)
    expect(doublePay.inserts[0]?.values.action).toBe('payment.reconciliation_required')

    const replayByRef = createReconciliationDb({
      invoiceStatus: 'paid',
      existingPaymentByRef: true,
    })
    const replayRes = await new DrizzlePortalRepository(replayByRef.db).settleStripeWebhookPayment({
      eventId: 'evt_replay_ref',
      organizationId: 'org-1',
      invoiceId: 'inv-1',
      amountMinor: 100_000,
      currency: 'USD',
      providerRef: 'pi_original',
    })
    expect(replayRes).toEqual({ settled: false, duplicate: true })
    expect(replayByRef.inserts).toHaveLength(0)

    warnSpy.mockRestore()
  })
})
