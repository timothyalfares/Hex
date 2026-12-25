import { describe, expect, it } from 'vitest'
import { RepoError } from '../errors'
import { normalizeDeliverableInput } from '../repositories/helpers'
import { toPublicChangeOrderDto, toPublicMilestoneDto } from '../repositories/portal-repository'

describe('Deliverable link repo helpers and portal DTOs (Spec 014)', () => {
  it('clears deliverableLabel automatically when deliverableUrl is cleared', () => {
    expect(
      normalizeDeliverableInput('https://figma.com/file/1', 'Figma Prototype', {
        deliverableUrl: null,
      }),
    ).toEqual({
      deliverableUrl: null,
      deliverableLabel: null,
    })
  })

  it('rejects setting a non-null label without a deliverableUrl', () => {
    expect(() =>
      normalizeDeliverableInput(null, null, { deliverableLabel: 'Figma Prototype' }),
    ).toThrow(RepoError)

    expect(() =>
      normalizeDeliverableInput('https://figma.com/file/1', 'Old', {
        deliverableUrl: null,
        deliverableLabel: 'New',
      }),
    ).toThrow(RepoError)
  })

  it('allows updating label alone when URL already exists and passes URL+label through', () => {
    expect(
      normalizeDeliverableInput('https://figma.com/file/1', 'Old', {
        deliverableLabel: 'Updated Label',
      }),
    ).toEqual({ deliverableLabel: 'Updated Label' })

    expect(
      normalizeDeliverableInput(null, null, {
        deliverableUrl: 'https://loom.com/share/123',
        deliverableLabel: 'Walkthrough',
      }),
    ).toEqual({
      deliverableUrl: 'https://loom.com/share/123',
      deliverableLabel: 'Walkthrough',
    })
  })

  it('projects deliverableUrl and deliverableLabel on public portal DTOs', () => {
    const now = new Date('2026-12-25T00:00:00Z')
    const msDto = toPublicMilestoneDto({
      id: 'ms-1',
      organizationId: 'org-secret',
      projectId: 'proj-secret',
      title: 'UI',
      description: null,
      deliverableUrl: 'https://figma.com/file/1',
      deliverableLabel: 'Figma File',
      dueDate: null,
      amountMinor: 100_000,
      currency: 'USD',
      sortOrder: 0,
      status: 'ready_for_review',
      signedOffAt: null,
      signedOffBy: null,
      revisionNote: null,
      revisionRequestedAt: null,
      createdAt: now,
      updatedAt: now,
    })
    expect(msDto.deliverableUrl).toBe('https://figma.com/file/1')
    expect(msDto.deliverableLabel).toBe('Figma File')
    expect('organizationId' in msDto).toBe(false)

    const coDto = toPublicChangeOrderDto({
      id: 'co-1',
      organizationId: 'org-secret',
      projectId: 'proj-secret',
      title: 'Add SSO',
      description: null,
      deliverableUrl: 'https://docs.google.com/document/d/1',
      deliverableLabel: null,
      amountDeltaMinor: 50_000,
      currency: 'USD',
      daysDelta: 2,
      status: 'sent',
      sentAt: now,
      approvedAt: null,
      approvedBy: null,
      declinedAt: null,
      declinedBy: null,
      declineNote: null,
      createdAt: now,
      updatedAt: now,
    })
    expect(coDto.deliverableUrl).toBe('https://docs.google.com/document/d/1')
    expect(coDto.deliverableLabel).toBeNull()
    expect('organizationId' in coDto).toBe(false)
  })
})
