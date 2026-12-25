import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { afterAll, describe, expect, it } from 'vitest'
import { RepoError } from '../../errors'
import { DrizzleBillingRepository } from '../../repositories/billing-repository'
import { DrizzleClientRepository } from '../../repositories/client-repository'
import { DrizzleInvoiceRepository } from '../../repositories/invoice-repository'
import { DrizzleMilestoneRepository } from '../../repositories/milestone-repository'
import { DrizzlePortalRepository } from '../../repositories/portal-repository'
import { DrizzleProjectRepository } from '../../repositories/project-repository'
import { DrizzleTeamRepository } from '../../repositories/team-repository'
import { DrizzleWorkspaceRepository } from '../../repositories/workspace-repository'
import * as schema from '../../schema'
import { auditLog, ledgerEntry, member, organization, user } from '../../schema'

const TEST_DB_URL = process.env.TEST_DATABASE_URL

describe.skipIf(!TEST_DB_URL)('PostgreSQL integration: core money path & constraints', () => {
  const pgClient = TEST_DB_URL ? postgres(TEST_DB_URL, { max: 4 }) : null
  const db = pgClient ? drizzle(pgClient, { schema }) : null

  afterAll(async () => {
    await pgClient?.end({ timeout: 5 })
  })

  it('runs org → trial cap → milestone → invoice → stripe settle → void reconciliation against Postgres', async () => {
    if (!db) return

    const orgId = `org-int-${randomUUID()}`
    const userId = `usr-int-${randomUUID()}`
    const slug = `int-${randomUUID().slice(0, 8)}`

    await db.insert(user).values({
      id: userId,
      name: 'Integration Owner',
      email: `${userId}@hex.test`,
      emailVerified: true,
    })
    await db.insert(organization).values({
      id: orgId,
      name: 'Integration Studio',
      slug,
    })
    await db.insert(member).values({
      id: `mem-int-${randomUUID()}`,
      organizationId: orgId,
      userId,
      role: 'owner',
    })

    const workspaceRepo = new DrizzleWorkspaceRepository(db)
    await workspaceRepo.seedDefaultSettings(orgId, 'USD')

    const clientRepo = new DrizzleClientRepository(db)
    const createdClient = await clientRepo.create(orgId, userId, {
      name: 'Acme Client',
      email: `acme-${randomUUID().slice(0, 8)}@example.test`,
    })

    const projectRepo = new DrizzleProjectRepository(db)
    const firstProject = await projectRepo.create(orgId, userId, {
      clientId: createdClient.id,
      title: 'Project 1',
      currency: 'USD',
    })

    // Fill trial cap (5 active projects) and assert 6th hits 402 TRIAL_LIMIT_REACHED inside tx.
    for (let i = 2; i <= 5; i += 1) {
      await projectRepo.create(orgId, userId, {
        clientId: createdClient.id,
        title: `Project ${i}`,
        currency: 'USD',
      })
    }
    await expect(
      projectRepo.create(orgId, userId, {
        clientId: createdClient.id,
        title: 'Project 6 Blocked',
        currency: 'USD',
      }),
    ).rejects.toMatchObject({ status: 402, code: 'TRIAL_LIMIT_REACHED' })

    // Duplicate pending invitation hits real partial unique index (409 ALREADY_INVITED).
    const teamRepo = new DrizzleTeamRepository(db)
    const inviteEmail = `teammate-${randomUUID().slice(0, 8)}@example.test`
    await teamRepo.createInvitation(orgId, userId, { email: inviteEmail, role: 'member' })
    await expect(
      teamRepo.createInvitation(orgId, userId, {
        email: inviteEmail.toUpperCase(),
        role: 'member',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'ALREADY_INVITED' })

    // Milestone sign-off -> invoice -> issue -> balanced ledger -> Stripe settlement.
    const milestoneRepo = new DrizzleMilestoneRepository(db)
    const ms = await milestoneRepo.create(orgId, userId, firstProject.id, {
      title: 'Design System',
      amountMinor: 100_000,
    })
    if (!ms) throw new Error('Expected created milestone')
    await milestoneRepo.transitionStatus(orgId, userId, firstProject.id, ms.id, 'in_progress')
    await milestoneRepo.transitionStatus(orgId, userId, firstProject.id, ms.id, 'ready_for_review')

    const portalRepo = new DrizzlePortalRepository(db)
    await portalRepo.signOffMilestone(firstProject.portalToken, ms.id, {
      signerName: 'Acme Client',
      authorized: true,
    })

    const invoiceRepo = new DrizzleInvoiceRepository(db)
    const draftInv = await invoiceRepo.createFromProject(orgId, firstProject.id, userId, {
      milestoneIds: [ms.id],
      changeOrderIds: [],
      taxRateBps: 1000,
    })
    const issued = await invoiceRepo.issue(orgId, draftInv.invoice.id, userId)
    expect(issued.status).toBe('sent')
    expect(issued.totalMinor).toBe(110_000)

    const settle1 = await portalRepo.settleStripeWebhookPayment({
      eventId: `evt-int-${randomUUID()}`,
      organizationId: orgId,
      invoiceId: issued.id,
      amountMinor: 110_000,
      currency: 'USD',
      providerRef: `pi_int_${randomUUID()}`,
    })
    expect(settle1).toEqual({ settled: true, duplicate: false })

    // Double-entry ledger sums to zero across the whole org.
    const entries = await db
      .select({ entryType: ledgerEntry.entryType, amountMinor: ledgerEntry.amountMinor })
      .from(ledgerEntry)
      .where(eq(ledgerEntry.organizationId, orgId))
    const debitSum = entries
      .filter((e) => e.entryType === 'debit')
      .reduce((acc, e) => acc + e.amountMinor, 0)
    const creditSum = entries
      .filter((e) => e.entryType === 'credit')
      .reduce((acc, e) => acc + e.amountMinor, 0)
    expect(debitSum).toBeGreaterThan(0)
    expect(debitSum).toBe(creditSum)

    // Voided invoice receiving a late Stripe webhook writes payment.reconciliation_required.
    const ms2 = await milestoneRepo.create(orgId, userId, firstProject.id, {
      title: 'Handoff',
      amountMinor: 50_000,
    })
    if (!ms2) throw new Error('Expected second milestone')
    await milestoneRepo.transitionStatus(orgId, userId, firstProject.id, ms2.id, 'in_progress')
    await milestoneRepo.transitionStatus(orgId, userId, firstProject.id, ms2.id, 'ready_for_review')
    await portalRepo.signOffMilestone(firstProject.portalToken, ms2.id, {
      signerName: 'Acme Client',
      authorized: true,
    })
    const draftInv2 = await invoiceRepo.createFromProject(orgId, firstProject.id, userId, {
      milestoneIds: [ms2.id],
      changeOrderIds: [],
      taxRateBps: 0,
    })
    const issued2 = await invoiceRepo.issue(orgId, draftInv2.invoice.id, userId)
    await invoiceRepo.voidInvoice(orgId, issued2.id, userId)

    const lateSettle = await portalRepo.settleStripeWebhookPayment({
      eventId: `evt-late-${randomUUID()}`,
      organizationId: orgId,
      invoiceId: issued2.id,
      amountMinor: 50_000,
      currency: 'USD',
      providerRef: `pi_late_${randomUUID()}`,
    })
    expect(lateSettle).toEqual({ settled: false, duplicate: true })

    const reconLogs = await db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.organizationId, orgId))
    expect(reconLogs.some((r) => r.action === 'payment.reconciliation_required')).toBe(true)

    // Persistent Stripe billing webhook event deduplication against real UNIQUE(event_id).
    const billingRepo = new DrizzleBillingRepository(db)
    const evt1 = `evt-bill-${randomUUID()}`
    const t1 = new Date('2026-12-01T00:00:00Z')
    const t2 = new Date('2026-12-01T00:00:01Z')
    expect(
      await billingRepo.applySubscriptionWebhook({
        eventId: evt1,
        eventType: 'checkout.session.completed',
        eventCreatedAt: t1,
        organizationId: orgId,
        customerId: `cus_int_${randomUUID()}`,
        subscriptionId: `sub_int_${randomUUID()}`,
        status: 'active',
      }),
    ).toEqual({ applied: true, organizationId: orgId })
    // Replaying the exact same eventId with a newer timestamp / different status is rejected.
    expect(
      await billingRepo.applySubscriptionWebhook({
        eventId: evt1,
        eventType: 'customer.subscription.updated',
        eventCreatedAt: t2,
        organizationId: orgId,
        status: 'past_due',
      }),
    ).toEqual({ applied: false, reason: 'duplicate', organizationId: orgId })

    // Stripe Connect Express lifecycle + portal onlinePaymentsReady toggle against real Postgres.
    const portalBeforeConnect = await portalRepo.getByToken(firstProject.portalToken)
    expect(portalBeforeConnect?.onlinePaymentsReady).toBe(false)

    const acctId = `acct_int_${randomUUID().slice(0, 12)}`
    expect(await billingRepo.saveConnectAccount(orgId, acctId, userId)).toEqual({
      saved: true,
      accountId: acctId,
    })
    expect(
      await billingRepo.saveConnectAccount(orgId, 'acct_should_not_overwrite', userId),
    ).toEqual({
      saved: false,
      accountId: acctId,
    })

    const connectEvt1 = `evt-conn-${randomUUID()}`
    expect(
      await billingRepo.applyConnectWebhook({
        eventId: connectEvt1,
        eventCreatedAt: t1,
        organizationId: orgId,
        accountId: 'acct_mismatch',
        chargesEnabled: true,
        payoutsEnabled: true,
      }),
    ).toEqual({ applied: false, reason: 'account_mismatch', organizationId: orgId })

    expect(
      await billingRepo.applyConnectWebhook({
        eventId: connectEvt1,
        eventCreatedAt: t1,
        organizationId: orgId,
        accountId: acctId,
        chargesEnabled: true,
        payoutsEnabled: true,
        detailsSubmitted: true,
      }),
    ).toEqual({ applied: true, organizationId: orgId })

    expect(
      await billingRepo.applyConnectWebhook({
        eventId: connectEvt1,
        eventCreatedAt: t2,
        organizationId: orgId,
        accountId: acctId,
        chargesEnabled: false,
        payoutsEnabled: false,
        disabledReason: 'requirements.past_due',
      }),
    ).toEqual({ applied: false, reason: 'duplicate', organizationId: orgId })

    const portalAfterConnect = await portalRepo.getByToken(firstProject.portalToken)
    expect(portalAfterConnect?.onlinePaymentsReady).toBe(true)

    // Sanity check RepoError import stays used for real DB error checks.
    expect(RepoError).toBeDefined()
  })
})
