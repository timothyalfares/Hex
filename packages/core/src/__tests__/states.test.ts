import { describe, expect, it } from 'vitest'
import {
  InvalidStateTransitionError,
  canTransitionChangeOrder,
  canTransitionInvoice,
  transitionChangeOrder,
  transitionInvoice,
  transitionMilestone,
  transitionProject,
  transitionProposal,
} from '../states'

describe('domain state machines', () => {
  it('allows valid project transitions and rejects invalid ones', () => {
    expect(transitionProject('inquiry', 'proposal')).toBe('proposal')
    expect(transitionProject('proposal', 'active')).toBe('active')
    expect(transitionProject('active', 'completed')).toBe('completed')
    expect(() => transitionProject('archived', 'active')).toThrow(InvalidStateTransitionError)
  })

  it('enforces proposal lifecycle', () => {
    expect(transitionProposal('draft', 'sent')).toBe('sent')
    expect(transitionProposal('sent', 'accepted')).toBe('accepted')
    expect(() => transitionProposal('accepted', 'sent')).toThrow(InvalidStateTransitionError)
  })

  it('enforces invoice lifecycle', () => {
    expect(canTransitionInvoice('draft', 'sent')).toBe(true)
    expect(transitionInvoice('sent', 'overdue')).toBe('overdue')
    expect(transitionInvoice('overdue', 'paid')).toBe('paid')
    expect(canTransitionInvoice('paid', 'void')).toBe(false)
    expect(() => transitionInvoice('paid', 'draft')).toThrow(InvalidStateTransitionError)
  })

  it('enforces milestone lifecycle including rework loop', () => {
    expect(transitionMilestone('pending', 'in_progress')).toBe('in_progress')
    expect(transitionMilestone('in_progress', 'ready_for_review')).toBe('ready_for_review')
    expect(transitionMilestone('ready_for_review', 'in_progress')).toBe('in_progress')
    expect(transitionMilestone('ready_for_review', 'signed_off')).toBe('signed_off')
    expect(() => transitionMilestone('signed_off', 'in_progress')).toThrow(
      InvalidStateTransitionError,
    )
  })

  it('enforces change order lifecycle including agency recall', () => {
    expect(canTransitionChangeOrder('draft', 'sent')).toBe(true)
    expect(transitionChangeOrder('sent', 'draft')).toBe('draft')
    expect(transitionChangeOrder('sent', 'approved')).toBe('approved')
    expect(transitionChangeOrder('sent', 'declined')).toBe('declined')
    expect(() => transitionChangeOrder('approved', 'draft')).toThrow(InvalidStateTransitionError)
    expect(() => transitionChangeOrder('declined', 'approved')).toThrow(InvalidStateTransitionError)
  })
})
