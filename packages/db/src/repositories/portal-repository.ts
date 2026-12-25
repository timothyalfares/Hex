import { randomUUID } from 'node:crypto'
import { canAcceptOnlinePayments } from '@hex/core/billing'
import { buildIssuerSnapshot, canClientPayInvoice } from '@hex/core/business-profile'
import {
  type PublicApproveChangeOrderInput,
  type PublicDeclineChangeOrderInput,
  computeChangeOrderSummary,
} from '@hex/core/change-orders'
import { buildPaymentJournalEntries } from '@hex/core/invoices'
import {
  PORTAL_TOKEN_REGEX,
  type PublicRequestChangesInput,
  type PublicSignOffInput,
  computeMilestoneSummary,
} from '@hex/core/projects'
import { WORKSPACE_SETTINGS_DEFAULTS, parseRoleList } from '@hex/core/schemas'
import {
  InvalidStateTransitionError,
  type ProjectStatus,
  transitionChangeOrder,
  transitionInvoice,
  transitionMilestone,
} from '@hex/core/states'
import { and, asc, desc, eq, ne } from 'drizzle-orm'
import type { Database } from '../client'
import { RepoError } from '../errors'
import {
  changeOrder,
  client,
  invoice,
  invoiceItem,
  ledgerEntry,
  member,
  milestone,
  organization,
  payment,
  project,
  user,
  workspaceSettings,
} from '../schema'
import { assertAdjustedScopeNonNegative, lockActivePortalProject, writeAuditLog } from './helpers'
import type { InvoiceRecord } from './invoice-types'
import type {
  ChangeOrderRecord,
  MilestoneRecord,
  PortalCheckoutTarget,
  PortalNotificationTarget,
  PortalRepository,
  PublicPortalChangeOrderDTO,
  PublicPortalInvoiceDTO,
  PublicPortalInvoiceDetail,
  PublicPortalMilestoneDTO,
  PublicPortalView,
  StripeWebhookSettlementInput,
  StripeWebhookSettlementResult,
} from './project-types'

/**
 * Explicit allowlist projection for zero-login public client portal responses.
 * Intentionally strips `organizationId`, `projectId`, `createdAt`, and `updatedAt`.
 */
export function toPublicMilestoneDto(row: MilestoneRecord): PublicPortalMilestoneDTO {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    deliverableUrl: row.deliverableUrl ?? null,
    deliverableLabel: row.deliverableLabel ?? null,
    dueDate: row.dueDate,
    amountMinor: row.amountMinor,
    currency: row.currency,
    sortOrder: row.sortOrder,
    status: row.status,
    signedOffAt: row.signedOffAt,
    signedOffBy: row.signedOffBy,
    revisionNote: row.revisionNote,
    revisionRequestedAt: row.revisionRequestedAt,
  }
}

/**
 * Explicit allowlist projection for public portal change orders.
 * Intentionally strips `organizationId`, `projectId`, `createdAt`, `updatedAt`, and rejects `draft`.
 */
export function toPublicChangeOrderDto(row: ChangeOrderRecord): PublicPortalChangeOrderDTO {
  if (row.status === 'draft') {
    throw new Error('Draft change orders cannot be projected to the public portal.')
  }
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    deliverableUrl: row.deliverableUrl ?? null,
    deliverableLabel: row.deliverableLabel ?? null,
    amountDeltaMinor: row.amountDeltaMinor,
    currency: row.currency,
    daysDelta: row.daysDelta,
    status: row.status,
    sentAt: row.sentAt,
    approvedAt: row.approvedAt,
    approvedBy: row.approvedBy,
    declinedAt: row.declinedAt,
    declinedBy: row.declinedBy,
    declineNote: row.declineNote,
  }
}

/**
 * Explicit allowlist projection for public portal invoices.
 * Intentionally strips `organizationId`, `projectId`, `clientId`, `pdfStorageKey`, `notes`,
 * `createdAt`, `updatedAt`, and rejects `draft`.
 */
export function toPublicInvoiceDto(row: InvoiceRecord): PublicPortalInvoiceDTO {
  if (row.status === 'draft') {
    throw new Error('Draft invoices cannot be projected to the public portal.')
  }
  return {
    id: row.id,
    invoiceNumber: row.invoiceNumber,
    status: row.status,
    currency: row.currency,
    subtotalMinor: row.subtotalMinor,
    taxRateBps: row.taxRateBps,
    taxMinor: row.taxMinor,
    totalMinor: row.totalMinor,
    dueDate: row.dueDate,
    issuedAt: row.issuedAt,
    paidAt: row.paidAt,
    voidedAt: row.voidedAt,
  }
}

export class DrizzlePortalRepository implements PortalRepository {
  constructor(private readonly db: Database) {}

  async getByToken(portalToken: string): Promise<PublicPortalView | null> {
    if (!PORTAL_TOKEN_REGEX.test(portalToken)) return null

    const [found] = await this.db
      .select({
        projectId: project.id,
        organizationId: project.organizationId,
        projectTitle: project.title,
        projectDescription: project.description,
        projectStatus: project.status,
        projectCurrency: project.currency,
        orgName: organization.name,
        orgLogo: organization.logo,
        brandColor: workspaceSettings.brandColor,
        stripeConnectAccountId: workspaceSettings.stripeConnectAccountId,
        stripeConnectStatus: workspaceSettings.stripeConnectStatus,
        stripeConnectChargesEnabled: workspaceSettings.stripeConnectChargesEnabled,
        clientName: client.name,
        clientCompany: client.company,
      })
      .from(project)
      .innerJoin(organization, eq(project.organizationId, organization.id))
      .innerJoin(
        client,
        and(eq(project.clientId, client.id), eq(client.organizationId, project.organizationId)),
      )
      .leftJoin(workspaceSettings, eq(workspaceSettings.organizationId, project.organizationId))
      .where(eq(project.portalToken, portalToken))
      .limit(1)

    if (!found || found.projectStatus === 'archived') return null

    const [milestones, visibleChangeOrders, visibleInvoices] = await Promise.all([
      this.db
        .select()
        .from(milestone)
        .where(
          and(
            eq(milestone.projectId, found.projectId),
            eq(milestone.organizationId, found.organizationId),
          ),
        )
        .orderBy(asc(milestone.sortOrder), asc(milestone.createdAt), asc(milestone.id)),
      this.db
        .select()
        .from(changeOrder)
        .where(
          and(
            eq(changeOrder.projectId, found.projectId),
            eq(changeOrder.organizationId, found.organizationId),
            ne(changeOrder.status, 'draft'),
          ),
        )
        .orderBy(desc(changeOrder.createdAt), asc(changeOrder.id)),
      this.db
        .select()
        .from(invoice)
        .where(
          and(
            eq(invoice.projectId, found.projectId),
            eq(invoice.organizationId, found.organizationId),
            ne(invoice.status, 'draft'),
            ne(invoice.status, 'void'),
          ),
        )
        .orderBy(desc(invoice.createdAt), asc(invoice.id)),
    ])

    return {
      workspace: {
        name: found.orgName,
        brandColor: found.brandColor ?? WORKSPACE_SETTINGS_DEFAULTS.brandColor,
        logo: found.orgLogo ?? null,
      },
      project: {
        title: found.projectTitle,
        description: found.projectDescription,
        status: found.projectStatus as Exclude<ProjectStatus, 'archived'>,
        currency: found.projectCurrency,
      },
      client: { name: found.clientName, company: found.clientCompany },
      onlinePaymentsReady: canAcceptOnlinePayments(
        {
          accountId: found.stripeConnectAccountId ?? null,
          status: found.stripeConnectStatus ?? 'not_connected',
          chargesEnabled: Boolean(found.stripeConnectChargesEnabled),
        },
        true,
      ),
      milestones: milestones.map(toPublicMilestoneDto),
      summary: computeMilestoneSummary(milestones, found.projectCurrency),
      changeOrders: visibleChangeOrders.map(toPublicChangeOrderDto),
      changeOrderSummary: computeChangeOrderSummary(visibleChangeOrders, found.projectCurrency),
      invoices: visibleInvoices.map(toPublicInvoiceDto),
    }
  }

  async signOffMilestone(
    portalToken: string,
    milestoneId: string,
    input: PublicSignOffInput,
  ): Promise<PublicPortalMilestoneDTO> {
    return this.db.transaction(async (tx) => {
      const proj = await lockActivePortalProject(tx, portalToken)
      const scope = and(
        eq(milestone.id, milestoneId),
        eq(milestone.projectId, proj.id),
        eq(milestone.organizationId, proj.organizationId),
      )

      const [existing] = await tx
        .select({ status: milestone.status })
        .from(milestone)
        .where(scope)
        .for('update')
        .limit(1)
      if (!existing) throw new RepoError(404, 'NOT_FOUND', 'Milestone not found for this project.')

      const nextStatus = transitionMilestone(existing.status, 'signed_off')

      const [updated] = await tx
        .update(milestone)
        .set({
          status: nextStatus,
          signedOffAt: new Date(),
          signedOffBy: input.signerName,
          revisionNote: null,
          revisionRequestedAt: null,
        })
        .where(and(scope, eq(milestone.status, 'ready_for_review')))
        .returning()

      if (!updated) {
        throw new InvalidStateTransitionError('milestone', existing.status, 'signed_off')
      }

      await writeAuditLog(tx, {
        organizationId: proj.organizationId,
        actorId: proj.clientId,
        actorType: 'client',
        action: 'milestone.signed_off',
        entityType: 'milestone',
        entityId: updated.id,
        metadata: {
          fromStatus: 'ready_for_review',
          toStatus: 'signed_off',
          amountMinor: updated.amountMinor,
          currency: updated.currency,
          sortOrder: updated.sortOrder,
          attested: true,
          attestationVersion: 'v1',
        },
      })

      return toPublicMilestoneDto(updated)
    })
  }

  async requestMilestoneChanges(
    portalToken: string,
    milestoneId: string,
    input: PublicRequestChangesInput,
  ): Promise<PublicPortalMilestoneDTO> {
    return this.db.transaction(async (tx) => {
      const proj = await lockActivePortalProject(tx, portalToken)
      const scope = and(
        eq(milestone.id, milestoneId),
        eq(milestone.projectId, proj.id),
        eq(milestone.organizationId, proj.organizationId),
      )

      const [existing] = await tx
        .select({ status: milestone.status })
        .from(milestone)
        .where(scope)
        .for('update')
        .limit(1)
      if (!existing) throw new RepoError(404, 'NOT_FOUND', 'Milestone not found for this project.')

      if (existing.status !== 'ready_for_review') {
        throw new InvalidStateTransitionError('milestone', existing.status, 'in_progress')
      }
      const nextStatus = transitionMilestone(existing.status, 'in_progress')

      const [updated] = await tx
        .update(milestone)
        .set({
          status: nextStatus,
          revisionNote: input.note,
          revisionRequestedAt: new Date(),
        })
        .where(and(scope, eq(milestone.status, 'ready_for_review')))
        .returning()

      if (!updated) {
        throw new InvalidStateTransitionError('milestone', existing.status, 'in_progress')
      }

      await writeAuditLog(tx, {
        organizationId: proj.organizationId,
        actorId: proj.clientId,
        actorType: 'client',
        action: 'milestone.changes_requested',
        entityType: 'milestone',
        entityId: updated.id,
        metadata: {
          fromStatus: 'ready_for_review',
          toStatus: 'in_progress',
          hasNote: true,
          requestedBy: input.signerName,
        },
      })

      return toPublicMilestoneDto(updated)
    })
  }

  async approveChangeOrder(
    portalToken: string,
    changeOrderId: string,
    input: PublicApproveChangeOrderInput,
  ): Promise<PublicPortalChangeOrderDTO> {
    return this.db.transaction(async (tx) => {
      const proj = await lockActivePortalProject(tx, portalToken, 'update')
      const scope = and(
        eq(changeOrder.id, changeOrderId),
        eq(changeOrder.projectId, proj.id),
        eq(changeOrder.organizationId, proj.organizationId),
      )

      const [existing] = await tx
        .select({
          status: changeOrder.status,
          amountDeltaMinor: changeOrder.amountDeltaMinor,
          currency: changeOrder.currency,
          daysDelta: changeOrder.daysDelta,
        })
        .from(changeOrder)
        .where(scope)
        .for('update')
        .limit(1)

      if (!existing || existing.status === 'draft') {
        throw new RepoError(404, 'NOT_FOUND', 'Change order not found for this project.')
      }

      const nextStatus = transitionChangeOrder(existing.status, 'approved')
      if (existing.amountDeltaMinor < 0) {
        await assertAdjustedScopeNonNegative(
          tx,
          proj.organizationId,
          proj.id,
          existing.amountDeltaMinor,
        )
      }

      const [updated] = await tx
        .update(changeOrder)
        .set({
          status: nextStatus,
          approvedAt: new Date(),
          approvedBy: input.signerName,
        })
        .where(and(scope, eq(changeOrder.status, 'sent')))
        .returning()

      if (!updated) {
        throw new InvalidStateTransitionError('change_order', existing.status, 'approved')
      }

      await writeAuditLog(tx, {
        organizationId: proj.organizationId,
        actorId: proj.clientId,
        actorType: 'client',
        action: 'change_order.approved',
        entityType: 'change_order',
        entityId: updated.id,
        metadata: {
          fromStatus: 'sent',
          toStatus: 'approved',
          amountDeltaMinor: updated.amountDeltaMinor,
          currency: updated.currency,
          daysDelta: updated.daysDelta,
          attested: true,
          attestationVersion: 'v1',
        },
      })

      return toPublicChangeOrderDto(updated)
    })
  }

  async declineChangeOrder(
    portalToken: string,
    changeOrderId: string,
    input: PublicDeclineChangeOrderInput,
  ): Promise<PublicPortalChangeOrderDTO> {
    return this.db.transaction(async (tx) => {
      const proj = await lockActivePortalProject(tx, portalToken, 'share')
      const scope = and(
        eq(changeOrder.id, changeOrderId),
        eq(changeOrder.projectId, proj.id),
        eq(changeOrder.organizationId, proj.organizationId),
      )

      const [existing] = await tx
        .select({
          status: changeOrder.status,
          amountDeltaMinor: changeOrder.amountDeltaMinor,
          currency: changeOrder.currency,
          daysDelta: changeOrder.daysDelta,
        })
        .from(changeOrder)
        .where(scope)
        .for('update')
        .limit(1)

      if (!existing || existing.status === 'draft') {
        throw new RepoError(404, 'NOT_FOUND', 'Change order not found for this project.')
      }

      const nextStatus = transitionChangeOrder(existing.status, 'declined')

      const [updated] = await tx
        .update(changeOrder)
        .set({
          status: nextStatus,
          declinedAt: new Date(),
          declinedBy: input.signerName,
          declineNote: input.note ?? null,
        })
        .where(and(scope, eq(changeOrder.status, 'sent')))
        .returning()

      if (!updated) {
        throw new InvalidStateTransitionError('change_order', existing.status, 'declined')
      }

      await writeAuditLog(tx, {
        organizationId: proj.organizationId,
        actorId: proj.clientId,
        actorType: 'client',
        action: 'change_order.declined',
        entityType: 'change_order',
        entityId: updated.id,
        metadata: {
          fromStatus: 'sent',
          toStatus: 'declined',
          amountDeltaMinor: updated.amountDeltaMinor,
          currency: updated.currency,
          daysDelta: updated.daysDelta,
          hasNote: Boolean(input.note),
        },
      })

      return toPublicChangeOrderDto(updated)
    })
  }

  async getInvoiceDetail(
    portalToken: string,
    invoiceId: string,
  ): Promise<PublicPortalInvoiceDetail> {
    const notFound = () => new RepoError(404, 'NOT_FOUND', 'Invoice not found for this project.')
    if (!PORTAL_TOKEN_REGEX.test(portalToken)) {
      throw new RepoError(404, 'NOT_FOUND', 'Client portal link not found.')
    }

    // Tenant is resolved from the opaque portal token before touching any invoice row.
    const [found] = await this.db
      .select({
        projectId: project.id,
        organizationId: project.organizationId,
        projectTitle: project.title,
        projectStatus: project.status,
        orgName: organization.name,
        orgLogo: organization.logo,
        clientName: client.name,
        clientCompany: client.company,
      })
      .from(project)
      .innerJoin(organization, eq(project.organizationId, organization.id))
      .innerJoin(
        client,
        and(eq(project.clientId, client.id), eq(client.organizationId, project.organizationId)),
      )
      .where(eq(project.portalToken, portalToken))
      .limit(1)

    if (!found || found.projectStatus === 'archived') {
      throw new RepoError(404, 'NOT_FOUND', 'Client portal link not found.')
    }

    const [inv] = await this.db
      .select()
      .from(invoice)
      .where(
        and(
          eq(invoice.id, invoiceId),
          eq(invoice.projectId, found.projectId),
          eq(invoice.organizationId, found.organizationId),
        ),
      )
      .limit(1)

    if (!inv || inv.status === 'draft' || inv.status === 'void') throw notFound()

    const [items, [settings]] = await Promise.all([
      this.db
        .select()
        .from(invoiceItem)
        .where(eq(invoiceItem.invoiceId, inv.id))
        .orderBy(asc(invoiceItem.sortOrder), asc(invoiceItem.id)),
      this.db
        .select()
        .from(workspaceSettings)
        .where(eq(workspaceSettings.organizationId, found.organizationId))
        .limit(1),
    ])

    return {
      workspace: {
        name: found.orgName,
        brandColor: settings?.brandColor ?? WORKSPACE_SETTINGS_DEFAULTS.brandColor,
        logo: found.orgLogo ?? null,
      },
      client: { name: found.clientName, company: found.clientCompany },
      projectTitle: found.projectTitle,
      invoice: toPublicInvoiceDto(inv),
      items: items.map((item) => ({
        description: item.description,
        quantity: item.quantity,
        unitPriceMinor: item.unitPriceMinor,
        lineTotalMinor: item.lineTotalMinor,
      })),
      issuer: inv.issuerSnapshot ?? buildIssuerSnapshot(settings ?? {}),
      issuerIsSnapshot: inv.issuerSnapshot != null,
      canPay: canClientPayInvoice(inv.status) && inv.totalMinor > 0,
    }
  }

  async getCheckoutTarget(portalToken: string, invoiceId: string): Promise<PortalCheckoutTarget> {
    if (!PORTAL_TOKEN_REGEX.test(portalToken)) {
      throw new RepoError(404, 'NOT_FOUND', 'Client portal link not found.')
    }

    const [found] = await this.db
      .select({
        projectId: project.id,
        organizationId: project.organizationId,
        projectStatus: project.status,
        customerEmail: client.email,
      })
      .from(project)
      .innerJoin(
        client,
        and(eq(client.id, project.clientId), eq(client.organizationId, project.organizationId)),
      )
      .where(eq(project.portalToken, portalToken))
      .limit(1)

    if (!found || found.projectStatus === 'archived') {
      throw new RepoError(404, 'NOT_FOUND', 'Client portal link not found.')
    }

    const [inv] = await this.db
      .select()
      .from(invoice)
      .where(
        and(
          eq(invoice.id, invoiceId),
          eq(invoice.projectId, found.projectId),
          eq(invoice.organizationId, found.organizationId),
        ),
      )
      .limit(1)

    if (!inv || inv.status === 'draft' || inv.status === 'void') {
      throw new RepoError(404, 'NOT_FOUND', 'Invoice not found for this project.')
    }

    if ((inv.status !== 'sent' && inv.status !== 'overdue') || inv.totalMinor <= 0) {
      throw new RepoError(409, 'INVALID_STATE_TRANSITION', 'Invoice is not payable.')
    }

    return {
      organizationId: found.organizationId,
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      amountMinor: inv.totalMinor,
      currency: inv.currency,
      customerEmail: found.customerEmail,
    }
  }

  async settleStripeWebhookPayment(
    input: StripeWebhookSettlementInput,
  ): Promise<StripeWebhookSettlementResult> {
    const idempotencyKey = `stripe:event:${input.eventId}`

    return this.db.transaction(async (tx) => {
      const [existingPayment] = await tx
        .select({ id: payment.id })
        .from(payment)
        .where(eq(payment.idempotencyKey, idempotencyKey))
        .limit(1)

      if (existingPayment) {
        return { settled: false, duplicate: true }
      }

      const [inv] = await tx
        .select()
        .from(invoice)
        .where(
          and(eq(invoice.id, input.invoiceId), eq(invoice.organizationId, input.organizationId)),
        )
        .for('update')
        .limit(1)

      if (!inv) {
        throw new RepoError(404, 'NOT_FOUND', 'Invoice not found.')
      }

      if (inv.status === 'paid' || inv.status === 'void') {
        const isAlreadyPaidBySameRef =
          inv.status === 'paid' &&
          input.providerRef !== null &&
          Boolean(
            (
              await tx
                .select({ id: payment.id })
                .from(payment)
                .where(
                  and(
                    eq(payment.organizationId, input.organizationId),
                    eq(payment.provider, 'stripe'),
                    eq(payment.providerRef, input.providerRef),
                  ),
                )
                .limit(1)
            )[0],
          )

        if (!isAlreadyPaidBySameRef) {
          const reason = inv.status === 'void' ? 'invoice_voided' : 'invoice_already_paid'
          console.warn('[hex:payment:reconciliation_required]', { reason })
          await writeAuditLog(tx, {
            organizationId: input.organizationId,
            actorId: null,
            actorType: 'system',
            action: 'payment.reconciliation_required',
            entityType: 'invoice',
            entityId: inv.id,
            metadata: {
              reason,
              eventId: input.eventId,
              provider: 'stripe',
              providerRef: input.providerRef,
              amountMinor: input.amountMinor,
              currency: input.currency,
            },
          })
        }

        // Return 200-safe duplicate result to prevent indefinite Stripe retry storms.
        return { settled: false, duplicate: true }
      }

      if (inv.currency !== input.currency || inv.totalMinor !== input.amountMinor) {
        throw new RepoError(
          409,
          'VALIDATION_ERROR',
          'Webhook payment amount or currency does not match invoice.',
        )
      }

      transitionInvoice(inv.status, 'paid')
      const now = new Date()

      const [recordedPayment] = await tx
        .insert(payment)
        .values({
          organizationId: input.organizationId,
          invoiceId: inv.id,
          idempotencyKey,
          provider: 'stripe',
          providerRef: input.providerRef,
          amountMinor: input.amountMinor,
          currency: input.currency,
          status: 'succeeded',
          receivedAt: now,
        })
        .onConflictDoNothing()
        .returning()

      if (!recordedPayment) {
        return { settled: false, duplicate: true }
      }

      await tx
        .update(invoice)
        .set({ status: 'paid', paidAt: now })
        .where(and(eq(invoice.id, inv.id), eq(invoice.organizationId, input.organizationId)))

      const journalEntries = buildPaymentJournalEntries(
        {
          paymentId: recordedPayment.id,
          invoiceNumber: inv.invoiceNumber,
          amountMinor: recordedPayment.amountMinor,
          currency: recordedPayment.currency,
        },
        randomUUID(),
      )
      await tx.insert(ledgerEntry).values(
        journalEntries.map((entry) => ({
          organizationId: input.organizationId,
          ...entry,
        })),
      )

      await writeAuditLog(tx, {
        organizationId: input.organizationId,
        actorId: null,
        actorType: 'system',
        action: 'invoice.paid',
        entityType: 'invoice',
        entityId: inv.id,
        metadata: {
          invoiceNumber: inv.invoiceNumber,
          provider: 'stripe',
          amountMinor: recordedPayment.amountMinor,
          currency: recordedPayment.currency,
        },
      })

      return { settled: true, duplicate: false }
    })
  }

  async getNotificationTarget(portalToken: string): Promise<PortalNotificationTarget | null> {
    if (!PORTAL_TOKEN_REGEX.test(portalToken)) {
      return null
    }

    const rows = await this.db
      .select({
        workspaceName: organization.name,
        projectId: project.id,
        projectTitle: project.title,
        memberRole: member.role,
        recipientEmail: user.email,
      })
      .from(project)
      .innerJoin(organization, eq(organization.id, project.organizationId))
      .innerJoin(member, eq(member.organizationId, project.organizationId))
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(project.portalToken, portalToken), ne(project.status, 'archived')))
      .orderBy(asc(member.createdAt))

    if (rows.length === 0) {
      return null
    }

    const owner = rows.find((row) => parseRoleList(row.memberRole).includes('owner'))
    const admin = rows.find((row) => parseRoleList(row.memberRole).includes('admin'))
    const chosen = owner ?? admin ?? rows[0]
    if (!chosen) {
      return null
    }

    return {
      workspaceName: chosen.workspaceName,
      projectId: chosen.projectId,
      projectTitle: chosen.projectTitle,
      recipientEmail: chosen.recipientEmail,
    }
  }
}
