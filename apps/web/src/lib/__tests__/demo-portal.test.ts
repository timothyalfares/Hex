import { describe, expect, it } from 'vitest'
import {
  DEMO_CHANGE_ORDER_ID,
  DEMO_INVOICE_ID,
  DEMO_MILESTONE_ID,
  applyDemoPortalAction,
  createInitialDemoPortalState,
  getDemoInvoiceDetail,
  getDemoStepStatus,
  getDemoSummaries,
  getUnbilledApprovedItems,
} from '../demo-portal'

const NOW = '2026-12-25T10:00:00.000Z'

describe('demo-portal state engine', () => {
  it('seeds realistic minor-unit scope totals and initial progress', () => {
    const state = createInitialDemoPortalState()
    const summaries = getDemoSummaries(state)
    const steps = getDemoStepStatus(state)

    expect(summaries.milestoneSummary.totalMinor).toBe(4_800_000)
    expect(summaries.changeOrderSummary.approvedDeltaMinor).toBe(180_000)
    expect(summaries.adjustedScopeMinor).toBe(4_980_000)
    expect(summaries.approvedValueMinor).toBe(1_180_000)
    expect(steps).toEqual({
      changeOrderDone: false,
      milestoneDone: false,
      invoiceDone: false,
      completedCount: 0,
      allDone: false,
      nextHighlight: 'change-order',
    })
  })

  it('completes all 3 guided steps with live KPI and audit log updates', () => {
    let state = createInitialDemoPortalState()

    // Step 1: Approve change order
    const coRes = applyDemoPortalAction(state, {
      type: 'APPROVE_CHANGE_ORDER',
      changeOrderId: DEMO_CHANGE_ORDER_ID,
      signerName: 'Alex Rivera',
      nowIso: NOW,
    })
    expect(coRes.ok).toBe(true)
    if (!coRes.ok) return
    state = coRes.state
    expect(getDemoSummaries(state).adjustedScopeMinor).toBe(5_400_000)
    expect(getDemoStepStatus(state).nextHighlight).toBe('milestone')
    expect(state.auditLog[0]).toMatchObject({
      action: 'change_order.approved',
      actorName: 'Alex Rivera',
      amountMinor: 420_000,
    })

    // Step 2: Sign off milestone
    const msRes = applyDemoPortalAction(state, {
      type: 'SIGN_OFF_MILESTONE',
      milestoneId: DEMO_MILESTONE_ID,
      signerName: 'Alex Rivera',
      nowIso: NOW,
    })
    expect(msRes.ok).toBe(true)
    if (!msRes.ok) return
    state = msRes.state
    expect(getDemoSummaries(state).approvedValueMinor).toBe(2_800_000)
    expect(getDemoStepStatus(state).nextHighlight).toBe('invoice')
    expect(state.auditLog[0]?.action).toBe('milestone.signed_off')

    // Step 3: Simulate paying invoice
    const beforeDetail = getDemoInvoiceDetail(state, DEMO_INVOICE_ID)
    expect(beforeDetail?.canPay).toBe(true)

    const payRes = applyDemoPortalAction(state, {
      type: 'PAY_INVOICE',
      invoiceId: DEMO_INVOICE_ID,
      nowIso: NOW,
    })
    expect(payRes.ok).toBe(true)
    if (!payRes.ok) return
    state = payRes.state

    const afterDetail = getDemoInvoiceDetail(state, DEMO_INVOICE_ID)
    expect(afterDetail?.invoice.status).toBe('paid')
    expect(afterDetail?.canPay).toBe(false)
    expect(getDemoStepStatus(state)).toEqual({
      changeOrderDone: true,
      milestoneDone: true,
      invoiceDone: true,
      completedCount: 3,
      allDone: true,
      nextHighlight: null,
    })

    // Reset restores initial state
    const resetRes = applyDemoPortalAction(state, { type: 'RESET' })
    expect(resetRes.ok).toBe(true)
    if (!resetRes.ok) return
    expect(getDemoStepStatus(resetRes.state).completedCount).toBe(0)
    expect(resetRes.state.auditLog).toHaveLength(3)
  })

  it('supports revision requests and CO declines, and rejects invalid transitions/names', () => {
    const state = createInitialDemoPortalState()

    const badName = applyDemoPortalAction(state, {
      type: 'APPROVE_CHANGE_ORDER',
      changeOrderId: DEMO_CHANGE_ORDER_ID,
      signerName: 'A',
    })
    expect(badName.ok).toBe(false)

    const missingNote = applyDemoPortalAction(state, {
      type: 'REQUEST_MILESTONE_REVISION',
      milestoneId: DEMO_MILESTONE_ID,
      signerName: 'Maya Lin',
      note: '   ',
    })
    expect(missingNote.ok).toBe(false)

    const revRes = applyDemoPortalAction(state, {
      type: 'REQUEST_MILESTONE_REVISION',
      milestoneId: DEMO_MILESTONE_ID,
      signerName: 'Maya Lin',
      note: 'Swap hero color palette',
      nowIso: NOW,
    })
    expect(revRes.ok).toBe(true)
    if (!revRes.ok) return
    expect(revRes.state.milestones.find((m) => m.id === DEMO_MILESTONE_ID)?.status).toBe(
      'in_progress',
    )
    expect(getDemoStepStatus(revRes.state).milestoneDone).toBe(true)

    const decRes = applyDemoPortalAction(revRes.state, {
      type: 'DECLINE_CHANGE_ORDER',
      changeOrderId: DEMO_CHANGE_ORDER_ID,
      signerName: 'Maya Lin',
      note: 'Hold for phase 2',
      nowIso: NOW,
    })
    expect(decRes.ok).toBe(true)
    if (!decRes.ok) return
    expect(getDemoStepStatus(decRes.state).changeOrderDone).toBe(true)

    // Declined CO cannot be approved afterwards (state machine guard)
    const doubleTransition = applyDemoPortalAction(decRes.state, {
      type: 'APPROVE_CHANGE_ORDER',
      changeOrderId: DEMO_CHANGE_ORDER_ID,
      signerName: 'Maya Lin',
    })
    expect(doubleTransition.ok).toBe(false)
  })

  it('allows creating a change order from the agency tab and appends to audit log', () => {
    const state = createInitialDemoPortalState()
    const bad = applyDemoPortalAction(state, {
      type: 'CREATE_CHANGE_ORDER',
      title: '   ',
      amountDeltaMinor: 100_000,
      daysDelta: 2,
    })
    expect(bad.ok).toBe(false)

    const zeroAmount = applyDemoPortalAction(state, {
      type: 'CREATE_CHANGE_ORDER',
      title: 'Extra banner',
      amountDeltaMinor: 0,
      daysDelta: 1,
    })
    expect(zeroAmount.ok).toBe(false)

    const created = applyDemoPortalAction(state, {
      type: 'CREATE_CHANGE_ORDER',
      title: 'Add Pricing Comparison Table',
      description: 'Side-by-side plan matrix requested in Slack.',
      amountDeltaMinor: 250_000,
      daysDelta: 3,
      nowIso: NOW,
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect(created.state.changeOrders).toHaveLength(3)
    expect(created.state.changeOrders[0]).toMatchObject({
      title: 'Add Pricing Comparison Table',
      description: 'Side-by-side plan matrix requested in Slack.',
      status: 'sent',
      amountDeltaMinor: 250_000,
      daysDelta: 3,
    })
    expect(created.state.auditLog[0]).toMatchObject({
      action: 'change_order.sent',
      amountMinor: 250_000,
      detailNote: 'Side-by-side plan matrix requested in Slack.',
    })
  })

  it('triggers an invoice only from unbilled approved items and records decline notes in audit log', () => {
    let state = createInitialDemoPortalState()
    // Initially all already-approved items are already billed (INV-1041 + INV-1042)
    expect(getUnbilledApprovedItems(state).totalMinor).toBe(0)
    expect(applyDemoPortalAction(state, { type: 'ISSUE_TRIGGERED_INVOICE' }).ok).toBe(false)

    // Approve CO ($4,200) and sign off Milestone 2 ($12,000)
    const coRes = applyDemoPortalAction(state, {
      type: 'APPROVE_CHANGE_ORDER',
      changeOrderId: DEMO_CHANGE_ORDER_ID,
      signerName: 'Maya Lin',
      nowIso: NOW,
    })
    expect(coRes.ok).toBe(true)
    if (!coRes.ok) return
    state = coRes.state

    const msRes = applyDemoPortalAction(state, {
      type: 'SIGN_OFF_MILESTONE',
      milestoneId: DEMO_MILESTONE_ID,
      signerName: 'Maya Lin',
      nowIso: NOW,
    })
    expect(msRes.ok).toBe(true)
    if (!msRes.ok) return
    state = msRes.state

    expect(getUnbilledApprovedItems(state).totalMinor).toBe(1_620_000)
    const invRes = applyDemoPortalAction(state, { type: 'ISSUE_TRIGGERED_INVOICE', nowIso: NOW })
    expect(invRes.ok).toBe(true)
    if (!invRes.ok) return
    state = invRes.state
    expect(state.invoices[0]).toMatchObject({
      invoiceNumber: 'INV-1043',
      status: 'sent',
      totalMinor: 1_620_000,
    })
    // Zero double-billing: cannot issue again with nothing unbilled
    expect(getUnbilledApprovedItems(state).totalMinor).toBe(0)
    expect(applyDemoPortalAction(state, { type: 'ISSUE_TRIGGERED_INVOICE' }).ok).toBe(false)

    // Verify decline note is captured in audit log
    const customCo = applyDemoPortalAction(state, {
      type: 'CREATE_CHANGE_ORDER',
      title: 'Dark Mode',
      amountDeltaMinor: 300_000,
      daysDelta: 2,
      nowIso: NOW,
    })
    if (!customCo.ok) throw new Error('expected ok')
    const coId = customCo.state.changeOrders[0]?.id ?? ''
    const dec = applyDemoPortalAction(customCo.state, {
      type: 'DECLINE_CHANGE_ORDER',
      changeOrderId: coId,
      signerName: 'Maya Lin',
      note: 'Defer until Q2',
      nowIso: NOW,
    })
    expect(dec.ok).toBe(true)
    if (!dec.ok) return
    expect(dec.state.auditLog[0]?.detailNote).toBe('Defer until Q2')
  })
})
