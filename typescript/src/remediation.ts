import {
  ArbitrationDecision,
  REMEDIATION_TYPES,
  genId,
  nowIso,
} from "./schema";

// ---------------------------------------------------------------------------
// RemediationOrder
// ---------------------------------------------------------------------------

export interface RemediationOrderOpts {
  decisionId: string;
  respondentId: string;
  remediationType: string;
  details: string;
  compensationAmount?: number | null;
  compensationCurrency?: string;
  reputationDimensions?: string[];
  reputationAdjustment?: number;
  behavioralRequirements?: string[];
  deadline?: string;
  orderId?: string;
  createdAt?: string;
  status?: string;
}

export class RemediationOrder {
  decisionId: string;
  respondentId: string;
  remediationType: string;
  details: string;
  compensationAmount: number | null;
  compensationCurrency: string;
  reputationDimensions: string[];
  reputationAdjustment: number;
  behavioralRequirements: string[];
  deadline: string;
  orderId: string;
  createdAt: string;
  status: string;

  constructor(opts: RemediationOrderOpts) {
    this.decisionId = opts.decisionId;
    this.respondentId = opts.respondentId;
    this.remediationType = opts.remediationType;
    this.details = opts.details;
    this.compensationAmount = opts.compensationAmount ?? null;
    this.compensationCurrency = opts.compensationCurrency ?? "USD";
    this.reputationDimensions = opts.reputationDimensions ?? [];
    this.reputationAdjustment = opts.reputationAdjustment ?? 0.0;
    this.behavioralRequirements = opts.behavioralRequirements ?? [];
    this.deadline = opts.deadline ?? "";
    this.orderId = opts.orderId || genId();
    this.createdAt = opts.createdAt || nowIso();
    this.status = opts.status ?? "pending";

    if (!(REMEDIATION_TYPES as readonly string[]).includes(this.remediationType)) {
      throw new Error(`remediation_type must be one of ${REMEDIATION_TYPES.join(", ")}`);
    }
  }

  markCompleted(): void { this.status = "completed"; }
  markExpired(): void { this.status = "expired"; }
  markAppealed(): void { this.status = "appealed"; }

  get isPending(): boolean {
    return this.status === "pending" || this.status === "in_progress";
  }

  toDict(): Record<string, unknown> {
    return {
      order_id: this.orderId,
      decision_id: this.decisionId,
      respondent_id: this.respondentId,
      remediation_type: this.remediationType,
      details: this.details,
      compensation: {
        amount: this.compensationAmount,
        currency: this.compensationCurrency,
      },
      reputation_impact: {
        dimensions: this.reputationDimensions,
        adjustment: this.reputationAdjustment,
      },
      behavioral_requirements: this.behavioralRequirements,
      deadline: this.deadline,
      created_at: this.createdAt,
      status: this.status,
    };
  }

  static fromDict(d: Record<string, unknown>): RemediationOrder {
    const comp = (d.compensation ?? {}) as Record<string, unknown>;
    const rep = (d.reputation_impact ?? {}) as Record<string, unknown>;
    return new RemediationOrder({
      orderId: (d.order_id as string) ?? "",
      decisionId: d.decision_id as string,
      respondentId: d.respondent_id as string,
      remediationType: d.remediation_type as string,
      details: (d.details as string) ?? "",
      compensationAmount: (comp.amount as number) ?? null,
      compensationCurrency: (comp.currency as string) ?? "USD",
      reputationDimensions: (rep.dimensions as string[]) ?? [],
      reputationAdjustment: (rep.adjustment as number) ?? 0.0,
      behavioralRequirements: (d.behavioral_requirements as string[]) ?? [],
      deadline: (d.deadline as string) ?? "",
      createdAt: (d.created_at as string) ?? "",
      status: (d.status as string) ?? "pending",
    });
  }
}

// ---------------------------------------------------------------------------
// RemediationTracker
// ---------------------------------------------------------------------------

export class RemediationTracker {
  private _orders: RemediationOrder[] = [];

  createFromDecision(
    decision: ArbitrationDecision,
    respondentId: string,
    deadline = "",
  ): RemediationOrder {
    const order = new RemediationOrder({
      decisionId: decision.decisionId,
      respondentId,
      remediationType: decision.remediationType,
      details: decision.remediationDetails,
      compensationAmount: decision.compensationAmount,
      compensationCurrency: decision.compensationCurrency,
      reputationDimensions: decision.dimensionsAffected,
      reputationAdjustment: decision.respondentRepAdjustment,
      deadline,
    });
    this._orders.push(order);
    return order;
  }

  addOrder(order: RemediationOrder): void {
    this._orders.push(order);
  }

  getOrdersFor(respondentId: string): RemediationOrder[] {
    return this._orders.filter(o => o.respondentId === respondentId);
  }

  getPendingOrders(respondentId: string): RemediationOrder[] {
    return this._orders.filter(o => o.respondentId === respondentId && o.isPending);
  }

  completeOrder(orderId: string): RemediationOrder | null {
    for (const o of this._orders) {
      if (o.orderId === orderId) {
        o.markCompleted();
        return o;
      }
    }
    return null;
  }

  complianceRate(respondentId: string): number {
    const orders = this.getOrdersFor(respondentId);
    if (!orders.length) return 1.0;
    const completed = orders.filter(o => o.status === "completed").length;
    return completed / orders.length;
  }

  totalCompensationOwed(respondentId: string): number {
    return this.getPendingOrders(respondentId).reduce(
      (sum, o) => sum + (o.compensationAmount ?? 0),
      0,
    );
  }

  get allOrders(): RemediationOrder[] {
    return [...this._orders];
  }

  exportOrders(): Record<string, unknown>[] {
    return this._orders.map(o => o.toDict());
  }

  loadOrders(records: Record<string, unknown>[]): void {
    this._orders = records.map(r => RemediationOrder.fromDict(r));
  }
}
