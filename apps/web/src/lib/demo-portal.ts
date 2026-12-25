import type { SerializedPortalInvoiceDetail } from '@/components/portal-invoice-view'
import type {
  SerializedPortalChangeOrder,
  SerializedPortalClient,
  SerializedPortalInvoice,
  SerializedPortalMilestone,
  SerializedPortalProject,
  SerializedPortalWorkspace,
} from '@/components/public-portal-view'
import { type IssuerSnapshot, canClientPayInvoice } from '@hex/core/business-profile'
import {
  type ChangeOrderSummary,
  computeAdjustedScopeTotal,
  computeChangeOrderSummary,
} from '@hex/core/change-orders'
import { addMoney, money } from '@hex/core/money'
import {
  type MilestoneSummary,
  SignerNameSchema,
  computeMilestoneSummary,
} from '@hex/core/projects'
import {
  InvalidStateTransitionError,
  transitionChangeOrder,
  transitionInvoice,
  transitionMilestone,
} from '@hex/core/states'

export const DEMO_CHANGE_ORDER_ID = 'demo-co-booking'
export const DEMO_MILESTONE_ID = 'demo-ms-design-system'
export const DEMO_INVOICE_ID = 'demo-inv-1042'

export type DemoHighlightTarget = 'change-order' | 'milestone' | 'invoice' | null

export interface DemoAuditEntry {
  id: string
  action:
    | 'milestone.signed_off'
    | 'milestone.changes_requested'
    | 'change_order.sent'
    | 'change_order.approved'
    | 'change_order.declined'
    | 'invoice.issued'
    | 'invoice.paid'
  label: string
  actorName: string
  timestamp: string
  amountMinor?: number
  detailNote?: string | null
}

export interface DemoInvoiceLineItem {
  description: string
  quantity: number
  unitPriceMinor: number
  lineTotalMinor: number
}

export interface DemoPortalState {
  workspace: SerializedPortalWorkspace
  issuer: IssuerSnapshot
  project: SerializedPortalProject
  client: SerializedPortalClient
  milestones: SerializedPortalMilestone[]
  changeOrders: SerializedPortalChangeOrder[]
  invoices: SerializedPortalInvoice[]
  invoiceItems: Record<string, DemoInvoiceLineItem[]>
  billedMilestoneIds: string[]
  billedChangeOrderIds: string[]
  auditLog: DemoAuditEntry[]
}

export type DemoPortalAction =
  | { type: 'SIGN_OFF_MILESTONE'; milestoneId: string; signerName: string; nowIso?: string }
  | {
      type: 'REQUEST_MILESTONE_REVISION'
      milestoneId: string
      signerName: string
      note: string
      nowIso?: string
    }
  | { type: 'APPROVE_CHANGE_ORDER'; changeOrderId: string; signerName: string; nowIso?: string }
  | {
      type: 'DECLINE_CHANGE_ORDER'
      changeOrderId: string
      signerName: string
      note: string | null
      nowIso?: string
    }
  | {
      type: 'CREATE_CHANGE_ORDER'
      title: string
      description?: string | null
      amountDeltaMinor: number
      daysDelta: number
      nowIso?: string
    }
  | { type: 'ISSUE_TRIGGERED_INVOICE'; nowIso?: string }
  | { type: 'PAY_INVOICE'; invoiceId: string; nowIso?: string }
  | { type: 'RESET' }

export interface DemoStepStatus {
  changeOrderDone: boolean
  milestoneDone: boolean
  invoiceDone: boolean
  completedCount: number
  allDone: boolean
  nextHighlight: DemoHighlightTarget
}

export interface DemoPortalSummaries {
  milestoneSummary: MilestoneSummary
  changeOrderSummary: ChangeOrderSummary
  adjustedScopeMinor: number
  approvedValueMinor: number
}

export type DemoTransitionResult =
  | { ok: true; state: DemoPortalState }
  | { ok: false; error: string }

export function createInitialDemoPortalState(): DemoPortalState {
  return {
    workspace: {
      name: 'Northstar Studio',
      brandColor: '#003441',
      logo: null,
    },
    issuer: {
      legalName: 'Northstar Studio LLC',
      taxIdLabel: 'EIN',
      taxId: '84-2910443',
      addressLines: ['410 Market Street, Suite 700', 'San Francisco CA 94105', 'United States'],
      bankDetails: 'Demo routing: 021000021 · Account: 0000-1234-5678 (no real transfer)',
      invoiceFooter: 'Interactive demo invoice — no real funds are charged or owed.',
      paymentTermsDays: 14,
    },
    project: {
      title: 'Website Redesign',
      description:
        'Marketing site rebuild, responsive component library, and CMS migration for Meridian Health.',
      status: 'active',
      currency: 'USD',
    },
    client: {
      name: 'Maya Lin',
      company: 'Meridian Health',
    },
    milestones: [
      {
        id: 'demo-ms-discovery',
        title: 'Discovery & Content Architecture',
        description: 'Stakeholder interviews, sitemap, and conversion wireframes for key pages.',
        dueDate: '2026-12-08',
        amountMinor: 1_000_000,
        currency: 'USD',
        sortOrder: 0,
        status: 'signed_off',
        signedOffAt: '2026-12-08T16:12:00.000Z',
        signedOffBy: 'Maya Lin',
        revisionNote: null,
        revisionRequestedAt: null,
      },
      {
        id: DEMO_MILESTONE_ID,
        title: 'Responsive UI & Design System',
        description:
          'High-fidelity desktop and mobile layouts, typography scale, and reusable Figma tokens.',
        dueDate: '2026-12-26',
        amountMinor: 1_200_000,
        currency: 'USD',
        sortOrder: 1,
        status: 'ready_for_review',
        signedOffAt: null,
        signedOffBy: null,
        revisionNote: null,
        revisionRequestedAt: null,
      },
      {
        id: 'demo-ms-build',
        title: 'Next.js Build & CMS Migration',
        description: 'Production frontend build, CMS schemas, and SEO redirects.',
        dueDate: '2027-01-14',
        amountMinor: 1_600_000,
        currency: 'USD',
        sortOrder: 2,
        status: 'in_progress',
        signedOffAt: null,
        signedOffBy: null,
        revisionNote: null,
        revisionRequestedAt: null,
      },
      {
        id: 'demo-ms-launch',
        title: 'QA, Analytics & Launch',
        description: 'Cross-browser QA, accessibility audit, and launch cutover support.',
        dueDate: '2027-01-29',
        amountMinor: 1_000_000,
        currency: 'USD',
        sortOrder: 3,
        status: 'pending',
        signedOffAt: null,
        signedOffBy: null,
        revisionNote: null,
        revisionRequestedAt: null,
      },
    ],
    changeOrders: [
      {
        id: DEMO_CHANGE_ORDER_ID,
        title: 'Add Multi-Location Booking Page',
        description:
          'Requested in Slack: add clinic selector map, location hours, and embedded booking CTA across 4 regions.',
        amountDeltaMinor: 420_000,
        currency: 'USD',
        daysDelta: 5,
        status: 'sent',
        sentAt: '2026-12-23T14:20:00.000Z',
        approvedAt: null,
        approvedBy: null,
        declinedAt: null,
        declinedBy: null,
        declineNote: null,
      },
      {
        id: 'demo-co-copy',
        title: 'Copywriting Polish for 4 Landing Pages',
        description: 'Tighten hero headlines, proof points, and clinician bio copy.',
        amountDeltaMinor: 180_000,
        currency: 'USD',
        daysDelta: 2,
        status: 'approved',
        sentAt: '2026-12-10T10:00:00.000Z',
        approvedAt: '2026-12-11T09:15:00.000Z',
        approvedBy: 'Maya Lin',
        declinedAt: null,
        declinedBy: null,
        declineNote: null,
      },
    ],
    invoices: [
      {
        id: DEMO_INVOICE_ID,
        invoiceNumber: 'INV-1042',
        status: 'sent',
        currency: 'USD',
        subtotalMinor: 180_000,
        taxRateBps: 0,
        taxMinor: 0,
        totalMinor: 180_000,
        dueDate: '2027-01-08',
        issuedAt: '2026-12-24T09:00:00.000Z',
        paidAt: null,
        voidedAt: null,
      },
      {
        id: 'demo-inv-1041',
        invoiceNumber: 'INV-1041',
        status: 'paid',
        currency: 'USD',
        subtotalMinor: 1_000_000,
        taxRateBps: 0,
        taxMinor: 0,
        totalMinor: 1_000_000,
        dueDate: '2026-12-22',
        issuedAt: '2026-12-08T16:30:00.000Z',
        paidAt: '2026-12-09T11:04:00.000Z',
        voidedAt: null,
      },
    ],
    invoiceItems: {
      [DEMO_INVOICE_ID]: [
        {
          description: 'Approved change order — Copywriting Polish for 4 Landing Pages',
          quantity: 1,
          unitPriceMinor: 180_000,
          lineTotalMinor: 180_000,
        },
      ],
      'demo-inv-1041': [
        {
          description: 'Milestone 1 — Discovery & Content Architecture',
          quantity: 1,
          unitPriceMinor: 1_000_000,
          lineTotalMinor: 1_000_000,
        },
      ],
    },
    billedMilestoneIds: ['demo-ms-discovery'],
    billedChangeOrderIds: ['demo-co-copy'],
    auditLog: [
      {
        id: 'audit-init-3',
        action: 'change_order.approved',
        label: 'Approved "Copywriting Polish for 4 Landing Pages"',
        actorName: 'Maya Lin',
        timestamp: '2026-12-11T09:15:00.000Z',
        amountMinor: 180_000,
      },
      {
        id: 'audit-init-2',
        action: 'invoice.paid',
        label: 'Paid invoice INV-1041 (simulated history)',
        actorName: 'Meridian Health',
        timestamp: '2026-12-09T11:04:00.000Z',
        amountMinor: 1_000_000,
      },
      {
        id: 'audit-init-1',
        action: 'milestone.signed_off',
        label: 'Signed off "Discovery & Content Architecture"',
        actorName: 'Maya Lin',
        timestamp: '2026-12-08T16:12:00.000Z',
        amountMinor: 1_000_000,
      },
    ],
  }
}

export function getDemoSummaries(state: DemoPortalState): DemoPortalSummaries {
  const milestoneSummary = computeMilestoneSummary(state.milestones, state.project.currency)
  const changeOrderSummary = computeChangeOrderSummary(state.changeOrders, state.project.currency)
  const adjustedScope = computeAdjustedScopeTotal(
    milestoneSummary.totalMinor,
    changeOrderSummary.approvedDeltaMinor,
    state.project.currency,
  )
  const approvedValue = addMoney(
    money(milestoneSummary.signedOffMinor, milestoneSummary.currency),
    money(changeOrderSummary.approvedDeltaMinor, changeOrderSummary.currency),
  )

  return {
    milestoneSummary,
    changeOrderSummary,
    adjustedScopeMinor: adjustedScope.amountMinor,
    approvedValueMinor: approvedValue.amountMinor,
  }
}

export function getDemoStepStatus(state: DemoPortalState): DemoStepStatus {
  const co = state.changeOrders.find((item) => item.id === DEMO_CHANGE_ORDER_ID)
  const ms = state.milestones.find((item) => item.id === DEMO_MILESTONE_ID)
  const inv = state.invoices.find((item) => item.id === DEMO_INVOICE_ID)

  const changeOrderDone = Boolean(co && co.status !== 'sent')
  const milestoneDone = Boolean(ms && ms.status !== 'ready_for_review')
  const invoiceDone = Boolean(inv && inv.status === 'paid')

  const completedCount = [changeOrderDone, milestoneDone, invoiceDone].filter(Boolean).length
  const nextHighlight: DemoHighlightTarget = !changeOrderDone
    ? 'change-order'
    : !milestoneDone
      ? 'milestone'
      : !invoiceDone
        ? 'invoice'
        : null

  return {
    changeOrderDone,
    milestoneDone,
    invoiceDone,
    completedCount,
    allDone: completedCount === 3,
    nextHighlight,
  }
}

export interface UnbilledApprovedSummary {
  milestones: SerializedPortalMilestone[]
  changeOrders: SerializedPortalChangeOrder[]
  totalMinor: number
}

export function getUnbilledApprovedItems(state: DemoPortalState): UnbilledApprovedSummary {
  const milestones = state.milestones.filter(
    (item) => item.status === 'signed_off' && !state.billedMilestoneIds.includes(item.id),
  )
  const changeOrders = state.changeOrders.filter(
    (item) => item.status === 'approved' && !state.billedChangeOrderIds.includes(item.id),
  )
  let total = money(0, state.project.currency)
  for (const ms of milestones) {
    total = addMoney(total, money(ms.amountMinor, ms.currency))
  }
  for (const co of changeOrders) {
    total = addMoney(total, money(co.amountDeltaMinor, co.currency))
  }
  return { milestones, changeOrders, totalMinor: total.amountMinor }
}

export function getDemoInvoiceDetail(
  state: DemoPortalState,
  invoiceId: string,
): SerializedPortalInvoiceDetail | null {
  const inv = state.invoices.find((item) => item.id === invoiceId)
  if (!inv) return null
  return {
    workspace: {
      name: state.workspace.name,
      brandColor: state.workspace.brandColor,
      logo: state.workspace.logo ?? null,
    },
    client: state.client,
    projectTitle: state.project.title,
    invoice: inv,
    items: state.invoiceItems[inv.id] ?? [],
    issuer: state.issuer,
    issuerIsSnapshot: true,
    canPay: canClientPayInvoice(inv.status) && inv.totalMinor > 0,
  }
}

function validateSigner(
  rawName: string,
): { ok: true; name: string } | { ok: false; error: string } {
  const parsed = SignerNameSchema.safeParse(rawName)
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Please enter your full name.',
    }
  }
  return { ok: true, name: parsed.data }
}

export function applyDemoPortalAction(
  state: DemoPortalState,
  action: DemoPortalAction,
): DemoTransitionResult {
  if (action.type === 'RESET') {
    return { ok: true, state: createInitialDemoPortalState() }
  }

  const nowIso = action.nowIso ?? new Date().toISOString()

  try {
    switch (action.type) {
      case 'SIGN_OFF_MILESTONE': {
        const signer = validateSigner(action.signerName)
        if (!signer.ok) return signer

        const target = state.milestones.find((item) => item.id === action.milestoneId)
        if (!target) return { ok: false, error: 'Milestone not found.' }

        const nextStatus = transitionMilestone(target.status, 'signed_off')
        const milestones = state.milestones.map((item) =>
          item.id === target.id
            ? {
                ...item,
                status: nextStatus,
                signedOffAt: nowIso,
                signedOffBy: signer.name,
                revisionNote: null,
                revisionRequestedAt: null,
              }
            : item,
        )
        const entry: DemoAuditEntry = {
          id: `audit-${state.auditLog.length + 1}-${target.id}`,
          action: 'milestone.signed_off',
          label: `Signed off "${target.title}"`,
          actorName: signer.name,
          timestamp: nowIso,
          amountMinor: target.amountMinor,
        }
        return { ok: true, state: { ...state, milestones, auditLog: [entry, ...state.auditLog] } }
      }

      case 'REQUEST_MILESTONE_REVISION': {
        const note = action.note.trim()
        if (!note) return { ok: false, error: 'Please add a short revision note.' }
        const signer = validateSigner(action.signerName)
        if (!signer.ok) return signer

        const target = state.milestones.find((item) => item.id === action.milestoneId)
        if (!target) return { ok: false, error: 'Milestone not found.' }

        const nextStatus = transitionMilestone(target.status, 'in_progress')
        const milestones = state.milestones.map((item) =>
          item.id === target.id
            ? {
                ...item,
                status: nextStatus,
                revisionNote: note,
                revisionRequestedAt: nowIso,
              }
            : item,
        )
        const entry: DemoAuditEntry = {
          id: `audit-${state.auditLog.length + 1}-${target.id}`,
          action: 'milestone.changes_requested',
          label: `Requested changes on "${target.title}"`,
          actorName: signer.name,
          timestamp: nowIso,
          detailNote: note,
        }
        return { ok: true, state: { ...state, milestones, auditLog: [entry, ...state.auditLog] } }
      }

      case 'APPROVE_CHANGE_ORDER': {
        const signer = validateSigner(action.signerName)
        if (!signer.ok) return signer

        const target = state.changeOrders.find((item) => item.id === action.changeOrderId)
        if (!target) return { ok: false, error: 'Change order not found.' }

        const nextStatus = transitionChangeOrder(target.status, 'approved')
        if (nextStatus === 'draft') {
          return { ok: false, error: 'Invalid change order transition.' }
        }
        const changeOrders = state.changeOrders.map((item) =>
          item.id === target.id
            ? {
                ...item,
                status: nextStatus,
                approvedAt: nowIso,
                approvedBy: signer.name,
                declinedAt: null,
                declinedBy: null,
                declineNote: null,
              }
            : item,
        )
        const entry: DemoAuditEntry = {
          id: `audit-${state.auditLog.length + 1}-${target.id}`,
          action: 'change_order.approved',
          label: `Approved "${target.title}"`,
          actorName: signer.name,
          timestamp: nowIso,
          amountMinor: target.amountDeltaMinor,
        }
        return { ok: true, state: { ...state, changeOrders, auditLog: [entry, ...state.auditLog] } }
      }

      case 'DECLINE_CHANGE_ORDER': {
        const signer = validateSigner(action.signerName)
        if (!signer.ok) return signer

        const target = state.changeOrders.find((item) => item.id === action.changeOrderId)
        if (!target) return { ok: false, error: 'Change order not found.' }

        const nextStatus = transitionChangeOrder(target.status, 'declined')
        if (nextStatus === 'draft') {
          return { ok: false, error: 'Invalid change order transition.' }
        }
        const changeOrders = state.changeOrders.map((item) =>
          item.id === target.id
            ? {
                ...item,
                status: nextStatus,
                declinedAt: nowIso,
                declinedBy: signer.name,
                declineNote: action.note?.trim() || null,
                approvedAt: null,
                approvedBy: null,
              }
            : item,
        )
        const entry: DemoAuditEntry = {
          id: `audit-${state.auditLog.length + 1}-${target.id}`,
          action: 'change_order.declined',
          label: `Declined "${target.title}"`,
          actorName: signer.name,
          timestamp: nowIso,
          detailNote: action.note?.trim() || null,
        }
        return { ok: true, state: { ...state, changeOrders, auditLog: [entry, ...state.auditLog] } }
      }

      case 'CREATE_CHANGE_ORDER': {
        const title = action.title.trim()
        if (!title || title.length > 160) {
          return { ok: false, error: 'Please enter a short change order title.' }
        }
        if (!Number.isSafeInteger(action.amountDeltaMinor) || action.amountDeltaMinor === 0) {
          return { ok: false, error: 'Enter a non-zero price adjustment.' }
        }
        if (!Number.isSafeInteger(action.daysDelta)) {
          return { ok: false, error: 'Timeline adjustment must be whole days.' }
        }
        const id = `demo-co-custom-${state.changeOrders.length + 1}`
        const trimmedDescription = action.description?.trim() || null
        const newCo: SerializedPortalChangeOrder = {
          id,
          title,
          description: trimmedDescription,
          amountDeltaMinor: action.amountDeltaMinor,
          currency: state.project.currency,
          daysDelta: action.daysDelta,
          status: 'sent',
          sentAt: nowIso,
          approvedAt: null,
          approvedBy: null,
          declinedAt: null,
          declinedBy: null,
          declineNote: null,
        }
        const entry: DemoAuditEntry = {
          id: `audit-${state.auditLog.length + 1}-${id}`,
          action: 'change_order.sent',
          label: `Sent change order "${title}" to client portal`,
          actorName: state.workspace.name,
          timestamp: nowIso,
          amountMinor: action.amountDeltaMinor,
          detailNote: trimmedDescription,
        }
        return {
          ok: true,
          state: {
            ...state,
            changeOrders: [newCo, ...state.changeOrders],
            auditLog: [entry, ...state.auditLog],
          },
        }
      }

      case 'ISSUE_TRIGGERED_INVOICE': {
        const unbilled = getUnbilledApprovedItems(state)
        if (unbilled.milestones.length === 0 && unbilled.changeOrders.length === 0) {
          return {
            ok: false,
            error: 'No unbilled approved milestones or change orders to invoice yet.',
          }
        }
        if (unbilled.totalMinor <= 0) {
          return { ok: false, error: 'Invoice total must be greater than $0.00.' }
        }
        const nextSeq = 1041 + state.invoices.length
        const invoiceNumber = `INV-${nextSeq}`
        const invoiceId = `demo-inv-${nextSeq}`
        const dueDateObj = new Date(nowIso)
        dueDateObj.setUTCDate(dueDateObj.getUTCDate() + 14)

        const newInvoice: SerializedPortalInvoice = {
          id: invoiceId,
          invoiceNumber,
          status: 'sent',
          currency: state.project.currency,
          subtotalMinor: unbilled.totalMinor,
          taxRateBps: 0,
          taxMinor: 0,
          totalMinor: unbilled.totalMinor,
          dueDate: dueDateObj.toISOString().slice(0, 10),
          issuedAt: nowIso,
          paidAt: null,
          voidedAt: null,
        }
        const items: DemoInvoiceLineItem[] = [
          ...unbilled.milestones.map((ms) => ({
            description: `Signed milestone — ${ms.title}`,
            quantity: 1,
            unitPriceMinor: ms.amountMinor,
            lineTotalMinor: ms.amountMinor,
          })),
          ...unbilled.changeOrders.map((co) => ({
            description: `Approved change order — ${co.title}`,
            quantity: 1,
            unitPriceMinor: co.amountDeltaMinor,
            lineTotalMinor: co.amountDeltaMinor,
          })),
        ]
        const entry: DemoAuditEntry = {
          id: `audit-${state.auditLog.length + 1}-${invoiceId}`,
          action: 'invoice.issued',
          label: `Issued invoice ${invoiceNumber} from approved scope`,
          actorName: state.workspace.name,
          timestamp: nowIso,
          amountMinor: unbilled.totalMinor,
        }
        return {
          ok: true,
          state: {
            ...state,
            invoices: [newInvoice, ...state.invoices],
            invoiceItems: { ...state.invoiceItems, [invoiceId]: items },
            billedMilestoneIds: [
              ...state.billedMilestoneIds,
              ...unbilled.milestones.map((m) => m.id),
            ],
            billedChangeOrderIds: [
              ...state.billedChangeOrderIds,
              ...unbilled.changeOrders.map((c) => c.id),
            ],
            auditLog: [entry, ...state.auditLog],
          },
        }
      }

      case 'PAY_INVOICE': {
        const target = state.invoices.find((item) => item.id === action.invoiceId)
        if (!target) return { ok: false, error: 'Invoice not found.' }

        const nextStatus = transitionInvoice(target.status, 'paid')
        if (nextStatus === 'draft') {
          return { ok: false, error: 'Invalid invoice transition.' }
        }
        const invoices = state.invoices.map((item) =>
          item.id === target.id ? { ...item, status: nextStatus, paidAt: nowIso } : item,
        )
        const entry: DemoAuditEntry = {
          id: `audit-${state.auditLog.length + 1}-${target.id}`,
          action: 'invoice.paid',
          label: `Paid invoice ${target.invoiceNumber} (simulated)`,
          actorName: state.client.company ?? state.client.name,
          timestamp: nowIso,
          amountMinor: target.totalMinor,
        }
        return { ok: true, state: { ...state, invoices, auditLog: [entry, ...state.auditLog] } }
      }
    }
  } catch (error) {
    if (error instanceof InvalidStateTransitionError) {
      return { ok: false, error: error.message }
    }
    throw error
  }
}
