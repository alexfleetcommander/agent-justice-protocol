import {
  AgentReference,
  ArbitrationDecision,
  ArbitratorVote,
  genId,
  nowIso,
} from "./schema";

export const MIN_OPERATIONAL_AGE_DAYS = 90;
export const MIN_PROTOCOL_COMPLIANCE = 70;
export const MIN_COMPLETED_ARBITRATIONS = 5;
export const PANEL_SIZE = 3;

export const BOOTSTRAP_DURATION_DAYS = 180;
export const BOOTSTRAP_POOL_THRESHOLD = 50;
export const BOOTSTRAP_GRACE_PERIOD_DAYS = 90;
export const BOOTSTRAP_MIN_ARBITRATIONS_GRACE = 3;

// ---------------------------------------------------------------------------
// ArbitratorCandidate
// ---------------------------------------------------------------------------

export interface ArbitratorCandidateOpts {
  agent: AgentReference;
  operationalAgeDays?: number;
  protocolCompliance?: number;
  completedArbitrations?: number;
  operatorId?: string;
  ratingPartners?: string[];
}

export class ArbitratorCandidate {
  agent: AgentReference;
  operationalAgeDays: number;
  protocolCompliance: number;
  completedArbitrations: number;
  operatorId: string;
  ratingPartners: string[];

  constructor(opts: ArbitratorCandidateOpts) {
    this.agent = opts.agent;
    this.operationalAgeDays = opts.operationalAgeDays ?? 0;
    this.protocolCompliance = opts.protocolCompliance ?? 0.0;
    this.completedArbitrations = opts.completedArbitrations ?? 0;
    this.operatorId = opts.operatorId ?? "";
    this.ratingPartners = opts.ratingPartners ?? [];
  }

  get arbweight(): number {
    const ageFactor = Math.log2(1 + this.operationalAgeDays);
    const arbFactor = Math.log2(1 + this.completedArbitrations);
    const complianceFactor = this.protocolCompliance / 100.0;
    return ageFactor * arbFactor * complianceFactor;
  }

  toDict(): Record<string, unknown> {
    return {
      agent: this.agent.toDict(),
      operational_age_days: this.operationalAgeDays,
      protocol_compliance: this.protocolCompliance,
      completed_arbitrations: this.completedArbitrations,
      operator_id: this.operatorId,
      arbweight: Math.round(this.arbweight * 10000) / 10000,
    };
  }
}

// ---------------------------------------------------------------------------
// ArbitratorPool
// ---------------------------------------------------------------------------

export class ArbitratorPool {
  private _candidates: ArbitratorCandidate[] = [];
  bootstrapping: boolean;
  private _rng: () => number;

  constructor(bootstrapping = false, seed?: number) {
    this.bootstrapping = bootstrapping;
    this._rng = seed !== undefined ? seededRandom(seed) : Math.random;
  }

  addCandidate(candidate: ArbitratorCandidate): void {
    this._candidates.push(candidate);
  }

  get candidates(): ArbitratorCandidate[] {
    return [...this._candidates];
  }

  eligibleCandidates(
    claimantId: string,
    respondentId: string,
    claimantOperator = "",
    respondentOperator = "",
  ): ArbitratorCandidate[] {
    const eligible: ArbitratorCandidate[] = [];
    for (const c of this._candidates) {
      if (c.operationalAgeDays < MIN_OPERATIONAL_AGE_DAYS) continue;
      if (c.protocolCompliance < MIN_PROTOCOL_COMPLIANCE) continue;
      if (!this.bootstrapping && c.completedArbitrations < MIN_COMPLETED_ARBITRATIONS) continue;
      if (c.ratingPartners.includes(claimantId) || c.ratingPartners.includes(respondentId)) continue;
      if (c.operatorId && (c.operatorId === claimantOperator || c.operatorId === respondentOperator)) continue;
      if (c.agent.agentId === claimantId || c.agent.agentId === respondentId) continue;
      eligible.push(c);
    }
    return eligible;
  }

  selectPanel(
    claimantId: string,
    respondentId: string,
    claimantOperator = "",
    respondentOperator = "",
    panelSize = PANEL_SIZE,
  ): ArbitratorCandidate[] {
    const eligible = this.eligibleCandidates(
      claimantId, respondentId, claimantOperator, respondentOperator,
    );
    if (eligible.length < panelSize) {
      throw new Error(
        `Insufficient eligible arbitrators: need ${panelSize}, have ${eligible.length}. ` +
        (this.bootstrapping
          ? "Pool is too small even in bootstrapping mode."
          : "Consider enabling bootstrapping mode.")
      );
    }

    const weights = eligible.map(c => Math.max(c.arbweight, 0.01));
    const selected: ArbitratorCandidate[] = [];
    const remaining: Array<[ArbitratorCandidate, number]> = eligible.map((c, i) => [c, weights[i]]);

    for (let n = 0; n < panelSize; n++) {
      const total = remaining.reduce((sum, [, w]) => sum + w, 0);
      let r = this._rng() * total;
      let cumulative = 0.0;
      for (let i = 0; i < remaining.length; i++) {
        cumulative += remaining[i][1];
        if (cumulative >= r) {
          selected.push(remaining[i][0]);
          remaining.splice(i, 1);
          break;
        }
      }
    }

    return selected;
  }
}

// ---------------------------------------------------------------------------
// Vote Aggregation
// ---------------------------------------------------------------------------

export function aggregateVotes(votes: ArbitratorVote[]): Record<string, unknown> {
  const counts: Record<string, number> = {};
  for (const v of votes) {
    counts[v.vote] = (counts[v.vote] ?? 0) + 1;
  }

  let majority = "abstain";
  let bestCount = 0;
  for (const [vote, count] of Object.entries(counts)) {
    if (count > bestCount) {
      majority = vote;
      bestCount = count;
    }
  }

  const dissenting = votes.filter(v => v.vote !== majority).map(v => v.agentId);

  return {
    majority_vote: majority,
    vote_counts: counts,
    unanimous: new Set(votes.map(v => v.vote)).size <= 1,
    dissenting,
  };
}

export function renderDecision(opts: {
  disputeId: string;
  claimId: string;
  votes: ArbitratorVote[];
  findingsOfFact: Record<string, unknown>[];
  claimantFaultPct: number;
  respondentFaultPct: number;
  noFaultPct: number;
  faultBasis: string;
  remediationType?: string;
  remediationDetails?: string;
  compensationAmount?: number | null;
  compensationCurrency?: string;
  respondentRepAdjustment?: number;
  claimantRepAdjustment?: number;
  dimensionsAffected?: string[];
  precedentTags?: string[];
  appealHours?: number;
}): ArbitrationDecision {
  const agg = aggregateVotes(opts.votes);
  const dissenting = agg.dissenting as string[];
  const dissentingOpinions = dissenting.map(aid => {
    const vote = opts.votes.find(v => v.agentId === aid);
    return {
      arbitrator_id: aid,
      dissent: `Voted ${vote ? vote.vote : "unknown"}`,
    };
  });

  const appealHours = opts.appealHours ?? 336;
  const expires = new Date(Date.now() + appealHours * 3600000)
    .toISOString()
    .replace(/(\.\d{3})Z$/, "$1000Z");

  const decision = new ArbitrationDecision({
    disputeId: opts.disputeId,
    claimId: opts.claimId,
    resolutionTier: "peer_arbitration",
    arbitrators: opts.votes,
    findingsOfFact: opts.findingsOfFact,
    claimantFaultPct: opts.claimantFaultPct,
    respondentFaultPct: opts.respondentFaultPct,
    noFaultPct: opts.noFaultPct,
    faultBasis: opts.faultBasis,
    remediationType: opts.remediationType ?? "no_action",
    remediationDetails: opts.remediationDetails ?? "",
    compensationAmount: opts.compensationAmount ?? null,
    compensationCurrency: opts.compensationCurrency ?? "USD",
    respondentRepAdjustment: opts.respondentRepAdjustment ?? 0.0,
    claimantRepAdjustment: opts.claimantRepAdjustment ?? 0.0,
    dimensionsAffected: opts.dimensionsAffected ?? [],
    precedentTags: opts.precedentTags ?? [],
    dissentingOpinions: dissentingOpinions,
    appealWindowExpires: expires,
    escalationTier: "human_escalation",
  });
  decision.computeHash();
  return decision;
}

// ---------------------------------------------------------------------------
// Seeded PRNG (LCG)
// ---------------------------------------------------------------------------

function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) & 0xffffffff;
    return (s >>> 0) / 0x100000000;
  };
}
