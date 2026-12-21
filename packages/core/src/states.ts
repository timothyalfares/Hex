import { z } from "zod";

export class InvalidStateTransitionError extends Error {
  constructor(entity: string, from: string, to: string) {
    super(`Invalid ${entity} state transition from "${from}" to "${to}".`);
    this.name = "InvalidStateTransitionError";
  }
}

export const ProjectStatusSchema = z.enum([
  "inquiry",
  "proposal",
  "active",
  "completed",
  "archived",
]);
export type ProjectStatus = z.infer<typeof ProjectStatusSchema>;

export const ProposalStatusSchema = z.enum(["draft", "sent", "accepted", "declined", "expired"]);
export type ProposalStatus = z.infer<typeof ProposalStatusSchema>;

export const InvoiceStatusSchema = z.enum(["draft", "sent", "paid", "overdue", "void"]);
export type InvoiceStatus = z.infer<typeof InvoiceStatusSchema>;

export const ChangeOrderStatusSchema = z.enum(["draft", "sent", "approved", "declined"]);
export type ChangeOrderStatus = z.infer<typeof ChangeOrderStatusSchema>;

export const MilestoneStatusSchema = z.enum([
  "pending",
  "in_progress",
  "ready_for_review",
  "signed_off",
]);
export type MilestoneStatus = z.infer<typeof MilestoneStatusSchema>;

export const BookingStatusSchema = z.enum(["pending", "confirmed", "cancelled", "completed"]);
export type BookingStatus = z.infer<typeof BookingStatusSchema>;

export const PaymentStatusSchema = z.enum(["pending", "succeeded", "failed", "refunded"]);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

const PROJECT_TRANSITIONS: Record<ProjectStatus, readonly ProjectStatus[]> = {
  inquiry: ["proposal", "active", "archived"],
  proposal: ["active", "archived"],
  active: ["completed", "archived"],
  completed: ["archived"],
  archived: [],
};

const PROPOSAL_TRANSITIONS: Record<ProposalStatus, readonly ProposalStatus[]> = {
  draft: ["sent"],
  sent: ["accepted", "declined", "expired"],
  accepted: [],
  declined: [],
  expired: [],
};

const INVOICE_TRANSITIONS: Record<InvoiceStatus, readonly InvoiceStatus[]> = {
  draft: ["sent", "void"],
  sent: ["paid", "overdue", "void"],
  overdue: ["paid", "void"],
  paid: [],
  void: [],
};

const CHANGE_ORDER_TRANSITIONS: Record<ChangeOrderStatus, readonly ChangeOrderStatus[]> = {
  draft: ["sent"],
  sent: ["approved", "declined"],
  approved: [],
  declined: [],
};

const MILESTONE_TRANSITIONS: Record<MilestoneStatus, readonly MilestoneStatus[]> = {
  pending: ["in_progress", "ready_for_review"],
  in_progress: ["ready_for_review"],
  ready_for_review: ["signed_off", "in_progress"],
  signed_off: [],
};

export function assertTransition<S extends string>(
  entity: string,
  map: Record<S, readonly S[]>,
  from: S,
  to: S,
): S {
  if (!map[from].includes(to)) {
    throw new InvalidStateTransitionError(entity, from, to);
  }
  return to;
}

export function canTransitionProject(from: ProjectStatus, to: ProjectStatus): boolean {
  return PROJECT_TRANSITIONS[from].includes(to);
}

export function transitionProject(from: ProjectStatus, to: ProjectStatus): ProjectStatus {
  return assertTransition("project", PROJECT_TRANSITIONS, from, to);
}

export function canTransitionProposal(from: ProposalStatus, to: ProposalStatus): boolean {
  return PROPOSAL_TRANSITIONS[from].includes(to);
}

export function transitionProposal(from: ProposalStatus, to: ProposalStatus): ProposalStatus {
  return assertTransition("proposal", PROPOSAL_TRANSITIONS, from, to);
}

export function canTransitionInvoice(from: InvoiceStatus, to: InvoiceStatus): boolean {
  return INVOICE_TRANSITIONS[from].includes(to);
}

export function transitionInvoice(from: InvoiceStatus, to: InvoiceStatus): InvoiceStatus {
  return assertTransition("invoice", INVOICE_TRANSITIONS, from, to);
}

export function canTransitionChangeOrder(from: ChangeOrderStatus, to: ChangeOrderStatus): boolean {
  return CHANGE_ORDER_TRANSITIONS[from].includes(to);
}

export function transitionChangeOrder(
  from: ChangeOrderStatus,
  to: ChangeOrderStatus,
): ChangeOrderStatus {
  return assertTransition("change_order", CHANGE_ORDER_TRANSITIONS, from, to);
}

export function canTransitionMilestone(from: MilestoneStatus, to: MilestoneStatus): boolean {
  return MILESTONE_TRANSITIONS[from].includes(to);
}

export function transitionMilestone(from: MilestoneStatus, to: MilestoneStatus): MilestoneStatus {
  return assertTransition("milestone", MILESTONE_TRANSITIONS, from, to);
}
