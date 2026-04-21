import { createHash } from "node:crypto";
import {
  AgentReference,
  ArbitrationDecision,
  DisputeClaim,
  ForensicFinding,
  contentHash,
  genId,
  nowIso,
} from "./schema";

// ---------------------------------------------------------------------------
// Dispute phases and response types
// ---------------------------------------------------------------------------

export enum DisputePhase {
  CLAIM_FILED = "claim_filed",
  RESPONSE_PENDING = "response_pending",
  EVIDENCE_EXCHANGE = "evidence_exchange",
  TIER_SELECTION = "tier_selection",
  ARBITRATION = "arbitration",
  DECIDED = "decided",
  WITHDRAWN = "withdrawn",
  SETTLED = "settled",
}

export enum ResponseType {
  ACCEPT = "accept",
  CONTEST = "contest",
  DEFAULT = "default",
}

export const AGENT_RESPONSE_HOURS = 72;
export const OPERATOR_RESPONSE_DAYS = 14;
export const AGENT_EVIDENCE_HOURS = 48;
export const OPERATOR_EVIDENCE_DAYS = 7;
export const TIER_1_MAX_VALUE = 1000.0;
export const TIER_3_MIN_VALUE = 50000.0;

// ---------------------------------------------------------------------------
// Commit-Reveal (Section 6.5)
// ---------------------------------------------------------------------------

export interface CommitmentOpts {
  partyId: string;
  commitmentHash: string;
  committedAt?: string;
}

export class Commitment {
  partyId: string;
  commitmentHash: string;
  committedAt: string;

  constructor(opts: CommitmentOpts) {
    this.partyId = opts.partyId;
    this.commitmentHash = opts.commitmentHash;
    this.committedAt = opts.committedAt || nowIso();
  }

  toDict(): Record<string, unknown> {
    return {
      party_id: this.partyId,
      commitment_hash: this.commitmentHash,
      committed_at: this.committedAt,
    };
  }
}

export function createCommitment(content: unknown, nonce: string): string {
  const contentBytes = contentHash(content);
  return createHash("sha256")
    .update(contentBytes + nonce, "utf-8")
    .digest("hex");
}

export function verifyCommitment(
  commitmentHash: string,
  content: unknown,
  nonce: string,
): boolean {
  return createCommitment(content, nonce) === commitmentHash;
}

// ---------------------------------------------------------------------------
// DisputeResponse
// ---------------------------------------------------------------------------

export interface DisputeResponseOpts {
  disputeId: string;
  respondent: AgentReference;
  responseType: string;
  counterEvidenceIds?: string[];
  proposedRemediation?: string;
  explanation?: string;
  responseId?: string;
  timestamp?: string;
}

export class DisputeResponse {
  disputeId: string;
  respondent: AgentReference;
  responseType: string;
  counterEvidenceIds: string[];
  proposedRemediation: string;
  explanation: string;
  responseId: string;
  timestamp: string;

  constructor(opts: DisputeResponseOpts) {
    this.disputeId = opts.disputeId;
    this.respondent = opts.respondent;
    this.responseType = opts.responseType;
    this.counterEvidenceIds = opts.counterEvidenceIds ?? [];
    this.proposedRemediation = opts.proposedRemediation ?? "";
    this.explanation = opts.explanation ?? "";
    this.responseId = opts.responseId || genId();
    this.timestamp = opts.timestamp || nowIso();

    const validTypes = Object.values(ResponseType) as string[];
    if (!validTypes.includes(this.responseType)) {
      throw new Error(`response_type must be one of ${validTypes.join(", ")}`);
    }
  }

  toDict(): Record<string, unknown> {
    return {
      response_id: this.responseId,
      dispute_id: this.disputeId,
      respondent: this.respondent.toDict(),
      response_type: this.responseType,
      counter_evidence_ids: this.counterEvidenceIds,
      proposed_remediation: this.proposedRemediation,
      explanation: this.explanation,
      timestamp: this.timestamp,
    };
  }

  static fromDict(d: Record<string, unknown>): DisputeResponse {
    return new DisputeResponse({
      responseId: (d.response_id as string) ?? "",
      disputeId: d.dispute_id as string,
      respondent: AgentReference.fromDict(
        (d.respondent as Record<string, unknown>) ?? { agent_id: "unknown" }
      ),
      responseType: d.response_type as string,
      counterEvidenceIds: (d.counter_evidence_ids as string[]) ?? [],
      proposedRemediation: (d.proposed_remediation as string) ?? "",
      explanation: (d.explanation as string) ?? "",
      timestamp: (d.timestamp as string) ?? "",
    });
  }
}

// ---------------------------------------------------------------------------
// SettlementOffer
// ---------------------------------------------------------------------------

export interface SettlementOfferOpts {
  disputeId: string;
  proposer: AgentReference;
  terms: string;
  compensationAmount?: number | null;
  compensationCurrency?: string;
  includesReputationImpact?: boolean;
  confidentialTerms?: boolean;
  offerId?: string;
  timestamp?: string;
  status?: string;
}

export class SettlementOffer {
  disputeId: string;
  proposer: AgentReference;
  terms: string;
  compensationAmount: number | null;
  compensationCurrency: string;
  includesReputationImpact: boolean;
  confidentialTerms: boolean;
  offerId: string;
  timestamp: string;
  status: string;

  constructor(opts: SettlementOfferOpts) {
    this.disputeId = opts.disputeId;
    this.proposer = opts.proposer;
    this.terms = opts.terms;
    this.compensationAmount = opts.compensationAmount ?? null;
    this.compensationCurrency = opts.compensationCurrency ?? "USD";
    this.includesReputationImpact = opts.includesReputationImpact ?? false;
    this.confidentialTerms = opts.confidentialTerms ?? false;
    this.offerId = opts.offerId || genId();
    this.timestamp = opts.timestamp || nowIso();
    this.status = opts.status ?? "pending";
  }

  toDict(): Record<string, unknown> {
    return {
      offer_id: this.offerId,
      dispute_id: this.disputeId,
      proposer: this.proposer.toDict(),
      terms: this.terms,
      compensation: {
        amount: this.compensationAmount,
        currency: this.compensationCurrency,
      },
      includes_reputation_impact: this.includesReputationImpact,
      confidential_terms: this.confidentialTerms,
      timestamp: this.timestamp,
      status: this.status,
    };
  }

  static fromDict(d: Record<string, unknown>): SettlementOffer {
    const comp = (d.compensation ?? {}) as Record<string, unknown>;
    return new SettlementOffer({
      offerId: (d.offer_id as string) ?? "",
      disputeId: d.dispute_id as string,
      proposer: AgentReference.fromDict(
        (d.proposer as Record<string, unknown>) ?? { agent_id: "unknown" }
      ),
      terms: (d.terms as string) ?? "",
      compensationAmount: (comp.amount as number) ?? null,
      compensationCurrency: (comp.currency as string) ?? "USD",
      includesReputationImpact: (d.includes_reputation_impact as boolean) ?? false,
      confidentialTerms: (d.confidential_terms as boolean) ?? false,
      timestamp: (d.timestamp as string) ?? "",
      status: (d.status as string) ?? "pending",
    });
  }
}

// ---------------------------------------------------------------------------
// Dispute (lifecycle manager)
// ---------------------------------------------------------------------------

export class Dispute {
  disputeId: string;
  claim: DisputeClaim;
  finding: ForensicFinding;
  phase: DisputePhase;
  response: DisputeResponse | null;
  commitments: Record<string, Commitment>;
  settlementOffers: SettlementOffer[];
  decision: ArbitrationDecision | null;
  selectedTier: string | null;
  private _filedAt: string;

  constructor(claim: DisputeClaim, finding: ForensicFinding) {
    this.disputeId = genId();
    this.claim = claim;
    this.finding = finding;
    this.phase = DisputePhase.CLAIM_FILED;
    this.response = null;
    this.commitments = {};
    this.settlementOffers = [];
    this.decision = null;
    this.selectedTier = null;
    this._filedAt = nowIso();

    if (claim.findingId !== finding.findingId) {
      throw new Error(
        `Claim references finding ${claim.findingId} but provided finding has ID ${finding.findingId}`
      );
    }
  }

  get isActive(): boolean {
    return ![DisputePhase.DECIDED, DisputePhase.WITHDRAWN, DisputePhase.SETTLED].includes(
      this.phase
    );
  }

  submitResponse(response: DisputeResponse): void {
    if (!this.isActive) {
      throw new Error("Cannot respond to an inactive dispute");
    }
    response.disputeId = this.disputeId;
    this.response = response;
    if (response.responseType === ResponseType.ACCEPT) {
      this.phase = DisputePhase.TIER_SELECTION;
    } else {
      this.phase = DisputePhase.EVIDENCE_EXCHANGE;
    }
  }

  submitCommitment(partyId: string, content: unknown, nonce: string): Commitment {
    const commitment = new Commitment({
      partyId,
      commitmentHash: createCommitment(content, nonce),
    });
    this.commitments[partyId] = commitment;
    return commitment;
  }

  revealCommitment(partyId: string, content: unknown, nonce: string): boolean {
    if (!(partyId in this.commitments)) return false;
    return verifyCommitment(this.commitments[partyId].commitmentHash, content, nonce);
  }

  selectTier(): string {
    this.selectedTier = this.claim.selectTier();

    let findingConfidence = 0.0;
    for (const ci of this.finding.causalIndicators) {
      findingConfidence = Math.max(findingConfidence, ci.ruleMatchConfidence);
    }

    if (this.selectedTier === "automated" && findingConfidence < 0.9) {
      this.selectedTier = "peer_arbitration";
    }

    if (
      this.response &&
      this.response.responseType === ResponseType.DEFAULT &&
      this.selectedTier === "automated"
    ) {
      this.selectedTier = "peer_arbitration";
    }

    this.phase = DisputePhase.TIER_SELECTION;
    return this.selectedTier;
  }

  proposeSettlement(offer: SettlementOffer): void {
    if (!this.isActive) {
      throw new Error("Cannot settle an inactive dispute");
    }
    offer.disputeId = this.disputeId;
    this.settlementOffers.push(offer);
  }

  acceptSettlement(offerId: string): SettlementOffer | null {
    for (const offer of this.settlementOffers) {
      if (offer.offerId === offerId && offer.status === "pending") {
        offer.status = "accepted";
        this.phase = DisputePhase.SETTLED;
        return offer;
      }
    }
    return null;
  }

  withdraw(): DisputePhase {
    if (!this.isActive) {
      throw new Error("Cannot withdraw an inactive dispute");
    }
    this.phase = DisputePhase.WITHDRAWN;
    return this.phase;
  }

  recordDecision(decision: ArbitrationDecision): void {
    decision.disputeId = this.disputeId;
    decision.claimId = this.claim.claimId;
    this.decision = decision;
    this.phase = DisputePhase.DECIDED;
  }

  checkAdverseInference(): string[] {
    const inferences: string[] = [];
    if (this.response === null && this.phase !== DisputePhase.CLAIM_FILED) {
      inferences.push(
        "Respondent failed to respond within window — treated as accepting the claim as filed"
      );
    } else if (this.response && this.response.responseType === ResponseType.DEFAULT) {
      inferences.push("Respondent defaulted — assumed claim accepted");
    }

    const claimantId = this.claim.claimant.agentId;
    const respondentId = this.claim.respondent.agentId;
    if (claimantId in this.commitments && !(respondentId in this.commitments)) {
      inferences.push(
        "Respondent did not submit evidence in exchange phase — assumed no favorable evidence"
      );
    }
    if (respondentId in this.commitments && !(claimantId in this.commitments)) {
      inferences.push(
        "Claimant did not submit evidence in exchange phase — assumed no favorable evidence"
      );
    }
    return inferences;
  }

  toDict(): Record<string, unknown> {
    return {
      dispute_id: this.disputeId,
      phase: this.phase,
      claim: this.claim.toDict(),
      finding_id: this.finding.findingId,
      response: this.response ? this.response.toDict() : null,
      selected_tier: this.selectedTier,
      settlement_offers: this.settlementOffers.map(s => s.toDict()),
      decision: this.decision ? this.decision.toDict() : null,
      filed_at: this._filedAt,
    };
  }
}
