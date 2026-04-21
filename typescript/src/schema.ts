import { createHash, randomUUID } from "node:crypto";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const IDENTITY_SYSTEMS = [
  "coc", "erc8004", "a2a", "w3c_vc", "w3c_did", "mcp", "uri",
] as const;

export const EVIDENCE_TYPES = [
  "chain_entry", "interaction_log", "transaction_receipt", "rating_record",
  "telemetry", "communication", "external_attestation", "self_report",
] as const;

export const PROVENANCE_TIERS: Record<number, { name: string; weight: number }> = {
  1: { name: "cryptographic", weight: 1.0 },
  2: { name: "attested", weight: 0.75 },
  3: { name: "bilateral", weight: 0.50 },
  4: { name: "self_reported", weight: 0.25 },
};

export const INCIDENT_TYPES = [
  "service_failure", "data_loss", "unauthorized_action",
  "contractual_breach", "security_incident", "quality_deficiency",
  "timeout", "cascade_failure",
] as const;

export const SEVERITY_LEVELS = ["critical", "high", "medium", "low"] as const;

export const HARM_TYPES = [
  "financial", "reputational", "data_loss", "service_disruption",
  "security_breach", "contractual_breach",
] as const;

export const REMEDIATION_TYPES = [
  "compensation", "service_credit", "reputation_adjustment",
  "behavioral_restriction", "apology", "human_escalation",
  "referral", "no_action",
] as const;

export const RESOLUTION_TIERS = ["automated", "peer_arbitration", "human_escalation"] as const;

export const VOTE_OPTIONS = ["for_claimant", "for_respondent", "split", "abstain"] as const;

export const CAUSAL_INDICATOR_TYPES = [
  "temporal_correlation", "policy_violation", "behavioral_anomaly",
] as const;

export const ROOT_CAUSE_CATEGORIES = [
  "design", "configuration", "training", "environment",
  "interaction", "external",
] as const;

export const FAULT_BASIS_TYPES = [
  "proximate_cause", "contributing_cause", "negligence", "strict_liability",
] as const;

export const RISK_LEVELS: Array<[number, number, string]> = [
  [0, 100, "minimal"],
  [101, 300, "low"],
  [301, 500, "moderate"],
  [501, 700, "elevated"],
  [701, 900, "high"],
  [901, 1000, "critical"],
];

export const RISK_DIMENSIONS = [
  "incident_frequency", "severity_profile", "fault_history",
  "cooperation_score", "recovery_capability",
] as const;

export const DEFAULT_RISK_WEIGHTS: Record<string, number> = {
  incident_frequency: 0.25,
  severity_profile: 0.25,
  fault_history: 0.25,
  cooperation_score: 0.15,
  recovery_capability: 0.10,
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function genId(): string {
  return randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString().replace(/(\.\d{3})Z$/, "$1000Z");
}

export function canonicalJson(obj: unknown): string {
  return JSON.stringify(obj, Object.keys(obj as Record<string, unknown>).sort(), undefined)
    ? _sortedStringify(obj)
    : "null";
}

function _sortedStringify(obj: unknown): string {
  if (obj === null || obj === undefined) return "null";
  if (typeof obj === "number" || typeof obj === "boolean") return JSON.stringify(obj);
  if (typeof obj === "string") return JSON.stringify(obj);
  if (Array.isArray(obj)) {
    return "[" + obj.map(_sortedStringify).join(",") + "]";
  }
  const keys = Object.keys(obj as Record<string, unknown>).sort();
  const pairs = keys.map(k => JSON.stringify(k) + ":" + _sortedStringify((obj as Record<string, unknown>)[k]));
  return "{" + pairs.join(",") + "}";
}

export function hashDict(d: Record<string, unknown>, excludeKeys?: string[]): string {
  const filtered: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d)) {
    if (!excludeKeys || !excludeKeys.includes(k)) {
      filtered[k] = v;
    }
  }
  const canonical = _sortedStringify(filtered);
  return createHash("sha256").update(canonical, "utf-8").digest("hex");
}

export function contentHash(content: unknown): string {
  let data: string;
  if (typeof content === "string") {
    data = content;
  } else {
    data = _sortedStringify(content);
  }
  return createHash("sha256").update(data, "utf-8").digest("hex");
}

export function riskLevelForScore(score: number): string {
  for (const [lo, hi, level] of RISK_LEVELS) {
    if (score >= lo && score <= hi) return level;
  }
  return "unknown";
}

// ---------------------------------------------------------------------------
// AgentReference (Section 4.2.1)
// ---------------------------------------------------------------------------

export interface AgentReferenceOpts {
  agentId: string;
  identitySystem?: string;
  identityProof?: string;
  operationalAgeDays?: number | null;
  arpComposite?: number | null;
  arpConfidence?: number | null;
}

export class AgentReference {
  agentId: string;
  identitySystem: string;
  identityProof: string;
  operationalAgeDays: number | null;
  arpComposite: number | null;
  arpConfidence: number | null;

  constructor(opts: AgentReferenceOpts) {
    this.agentId = opts.agentId;
    this.identitySystem = opts.identitySystem ?? "uri";
    this.identityProof = opts.identityProof ?? "";
    this.operationalAgeDays = opts.operationalAgeDays ?? null;
    this.arpComposite = opts.arpComposite ?? null;
    this.arpConfidence = opts.arpConfidence ?? null;
    if (!(IDENTITY_SYSTEMS as readonly string[]).includes(this.identitySystem)) {
      throw new Error(
        `identity_system must be one of ${IDENTITY_SYSTEMS.join(", ")}, got '${this.identitySystem}'`
      );
    }
  }

  toDict(): Record<string, unknown> {
    const d: Record<string, unknown> = {
      agent_id: this.agentId,
      identity_system: this.identitySystem,
      identity_proof: this.identityProof,
    };
    if (this.operationalAgeDays !== null) {
      d.operational_age_days = this.operationalAgeDays;
    }
    if (this.arpComposite !== null || this.arpConfidence !== null) {
      d.arp_reputation = {
        composite: this.arpComposite,
        confidence: this.arpConfidence,
      };
    }
    return d;
  }

  static fromDict(d: Record<string, unknown>): AgentReference {
    const arp = (d.arp_reputation ?? {}) as Record<string, unknown>;
    return new AgentReference({
      agentId: d.agent_id as string,
      identitySystem: (d.identity_system as string) ?? "uri",
      identityProof: (d.identity_proof as string) ?? "",
      operationalAgeDays: (d.operational_age_days as number) ?? null,
      arpComposite: arp ? (arp.composite as number) ?? null : null,
      arpConfidence: arp ? (arp.confidence as number) ?? null : null,
    });
  }
}

// ---------------------------------------------------------------------------
// CustodyEntry (Section 4.2.2)
// ---------------------------------------------------------------------------

export interface CustodyEntryOpts {
  custodian: string;
  received?: string;
  action?: string;
  integrityHash?: string;
}

export class CustodyEntry {
  custodian: string;
  received: string;
  action: string;
  integrityHash: string;

  constructor(opts: CustodyEntryOpts) {
    this.custodian = opts.custodian;
    this.received = opts.received ?? "";
    this.action = opts.action ?? "collected";
    this.integrityHash = opts.integrityHash ?? "";
  }

  toDict(): Record<string, unknown> {
    return {
      custodian: this.custodian,
      received: this.received || nowIso(),
      action: this.action,
      integrity_hash: this.integrityHash,
    };
  }

  static fromDict(d: Record<string, unknown>): CustodyEntry {
    return new CustodyEntry({
      custodian: d.custodian as string,
      received: d.received as string,
      action: d.action as string,
      integrityHash: d.integrity_hash as string,
    });
  }
}

// ---------------------------------------------------------------------------
// EvidenceRecord (Section 4.2.2)
// ---------------------------------------------------------------------------

export interface EvidenceRecordOpts {
  evidenceType: string;
  provenanceTier: number;
  sourceAgentId: string;
  content: unknown;
  evidenceId?: string;
  sourceSystem?: string;
  sourceTimestamp?: string;
  anchorProof?: string;
  contentHash?: string;
  chainOfCustody?: CustodyEntry[];
}

export class EvidenceRecord {
  evidenceType: string;
  provenanceTier: number;
  sourceAgentId: string;
  content: unknown;
  evidenceId: string;
  sourceSystem: string;
  sourceTimestamp: string;
  anchorProof: string;
  contentHash: string;
  chainOfCustody: CustodyEntry[];

  constructor(opts: EvidenceRecordOpts) {
    this.evidenceType = opts.evidenceType;
    this.provenanceTier = opts.provenanceTier;
    this.sourceAgentId = opts.sourceAgentId;
    this.content = opts.content;
    this.evidenceId = opts.evidenceId || genId();
    this.sourceSystem = opts.sourceSystem ?? "custom";
    this.sourceTimestamp = opts.sourceTimestamp || nowIso();
    this.anchorProof = opts.anchorProof ?? "";
    this.contentHash = opts.contentHash || contentHash(opts.content);
    this.chainOfCustody = opts.chainOfCustody ?? [];

    if (!(EVIDENCE_TYPES as readonly string[]).includes(this.evidenceType)) {
      throw new Error(
        `evidence_type must be one of ${EVIDENCE_TYPES.join(", ")}, got '${this.evidenceType}'`
      );
    }
    if (!(this.provenanceTier in PROVENANCE_TIERS)) {
      throw new Error(`provenance_tier must be 1-4, got ${this.provenanceTier}`);
    }
  }

  get weight(): number {
    return PROVENANCE_TIERS[this.provenanceTier].weight;
  }

  toDict(): Record<string, unknown> {
    return {
      evidence_id: this.evidenceId,
      evidence_type: this.evidenceType,
      provenance_tier: this.provenanceTier,
      source: {
        agent_id: this.sourceAgentId,
        system: this.sourceSystem,
        timestamp: this.sourceTimestamp,
        anchor_proof: this.anchorProof,
      },
      content_hash: this.contentHash,
      content: this.content,
      chain_of_custody: this.chainOfCustody.map(c => c.toDict()),
    };
  }

  static fromDict(d: Record<string, unknown>): EvidenceRecord {
    const src = (d.source ?? {}) as Record<string, unknown>;
    const custody = ((d.chain_of_custody ?? []) as Record<string, unknown>[]).map(
      c => CustodyEntry.fromDict(c)
    );
    return new EvidenceRecord({
      evidenceId: (d.evidence_id as string) ?? "",
      evidenceType: d.evidence_type as string,
      provenanceTier: d.provenance_tier as number,
      sourceAgentId: (src.agent_id as string) ?? "",
      sourceSystem: (src.system as string) ?? "custom",
      sourceTimestamp: (src.timestamp as string) ?? "",
      anchorProof: (src.anchor_proof as string) ?? "",
      contentHash: (d.content_hash as string) ?? "",
      content: d.content,
      chainOfCustody: custody,
    });
  }

  verifyContentHash(): boolean {
    return this.contentHash === contentHash(this.content);
  }
}

// ---------------------------------------------------------------------------
// TimelineEvent
// ---------------------------------------------------------------------------

export interface TimelineEventOpts {
  sequence: number;
  timestamp: string;
  agentId: string;
  action: string;
  evidenceIds?: string[];
  confidence?: number;
  notes?: string;
}

export class TimelineEvent {
  sequence: number;
  timestamp: string;
  agentId: string;
  action: string;
  evidenceIds: string[];
  confidence: number;
  notes: string;

  constructor(opts: TimelineEventOpts) {
    this.sequence = opts.sequence;
    this.timestamp = opts.timestamp;
    this.agentId = opts.agentId;
    this.action = opts.action;
    this.evidenceIds = opts.evidenceIds ?? [];
    this.confidence = opts.confidence ?? 1.0;
    this.notes = opts.notes ?? "";
  }

  toDict(): Record<string, unknown> {
    return {
      sequence: this.sequence,
      timestamp: this.timestamp,
      agent_id: this.agentId,
      action: this.action,
      evidence_ids: this.evidenceIds,
      confidence: this.confidence,
      notes: this.notes,
    };
  }

  static fromDict(d: Record<string, unknown>): TimelineEvent {
    return new TimelineEvent({
      sequence: d.sequence as number,
      timestamp: d.timestamp as string,
      agentId: d.agent_id as string,
      action: d.action as string,
      evidenceIds: (d.evidence_ids as string[]) ?? [],
      confidence: (d.confidence as number) ?? 1.0,
      notes: (d.notes as string) ?? "",
    });
  }
}

// ---------------------------------------------------------------------------
// CausalIndicator
// ---------------------------------------------------------------------------

export interface CausalIndicatorOpts {
  indicatorType: string;
  description: string;
  agentId: string;
  evidenceIds?: string[];
  ruleMatchConfidence?: number;
}

export class CausalIndicator {
  indicatorType: string;
  description: string;
  agentId: string;
  evidenceIds: string[];
  ruleMatchConfidence: number;

  constructor(opts: CausalIndicatorOpts) {
    this.indicatorType = opts.indicatorType;
    this.description = opts.description;
    this.agentId = opts.agentId;
    this.evidenceIds = opts.evidenceIds ?? [];
    this.ruleMatchConfidence = opts.ruleMatchConfidence ?? 0.0;

    if (!(CAUSAL_INDICATOR_TYPES as readonly string[]).includes(this.indicatorType)) {
      throw new Error(`indicator_type must be one of ${CAUSAL_INDICATOR_TYPES.join(", ")}`);
    }
  }

  toDict(): Record<string, unknown> {
    return {
      indicator_type: this.indicatorType,
      description: this.description,
      agent_id: this.agentId,
      evidence_ids: this.evidenceIds,
      rule_match_confidence: this.ruleMatchConfidence,
    };
  }

  static fromDict(d: Record<string, unknown>): CausalIndicator {
    return new CausalIndicator({
      indicatorType: d.indicator_type as string,
      description: d.description as string,
      agentId: d.agent_id as string,
      evidenceIds: (d.evidence_ids as string[]) ?? [],
      ruleMatchConfidence: (d.rule_match_confidence as number) ?? 0.0,
    });
  }
}

// ---------------------------------------------------------------------------
// FaultAllocation
// ---------------------------------------------------------------------------

export interface FaultAllocationOpts {
  agentId: string;
  faultPercentage: number;
  basis?: string;
  evidenceSummary?: string;
}

export class FaultAllocation {
  agentId: string;
  faultPercentage: number;
  basis: string;
  evidenceSummary: string;

  constructor(opts: FaultAllocationOpts) {
    this.agentId = opts.agentId;
    this.faultPercentage = opts.faultPercentage;
    this.basis = opts.basis ?? "proximate_cause";
    this.evidenceSummary = opts.evidenceSummary ?? "";

    if (this.faultPercentage < 0 || this.faultPercentage > 100) {
      throw new Error("fault_percentage must be 0-100");
    }
    if (!(FAULT_BASIS_TYPES as readonly string[]).includes(this.basis)) {
      throw new Error(`basis must be one of ${FAULT_BASIS_TYPES.join(", ")}`);
    }
  }

  toDict(): Record<string, unknown> {
    return {
      agent_id: this.agentId,
      fault_percentage: this.faultPercentage,
      basis: this.basis,
      evidence_summary: this.evidenceSummary,
    };
  }

  static fromDict(d: Record<string, unknown>): FaultAllocation {
    return new FaultAllocation({
      agentId: d.agent_id as string,
      faultPercentage: d.fault_percentage as number,
      basis: d.basis as string,
      evidenceSummary: (d.evidence_summary as string) ?? "",
    });
  }
}

// ---------------------------------------------------------------------------
// ForensicFinding (Section 5.3)
// ---------------------------------------------------------------------------

export interface ForensicFindingOpts {
  investigationId: string;
  incidentType: string;
  severity: string;
  reportedBy: AgentReference;
  description: string;
  subjects?: AgentReference[];
  reporters?: AgentReference[];
  witnesses?: AgentReference[];
  timeline?: TimelineEvent[];
  causalIndicators?: CausalIndicator[];
  faultAllocation?: FaultAllocation[];
  noFaultFactors?: string[];
  totalEvidenceItems?: number;
  tier1Count?: number;
  tier2Count?: number;
  tier3Count?: number;
  tier4Count?: number;
  keyEvidenceIds?: string[];
  recommendations?: Record<string, string>[];
  findingId?: string;
  incidentId?: string;
  timestamp?: string;
  reportedAt?: string;
  findingHash?: string;
  version?: number;
}

export class ForensicFinding {
  investigationId: string;
  incidentType: string;
  severity: string;
  reportedBy: AgentReference;
  description: string;
  subjects: AgentReference[];
  reporters: AgentReference[];
  witnesses: AgentReference[];
  timeline: TimelineEvent[];
  causalIndicators: CausalIndicator[];
  faultAllocation: FaultAllocation[];
  noFaultFactors: string[];
  totalEvidenceItems: number;
  tier1Count: number;
  tier2Count: number;
  tier3Count: number;
  tier4Count: number;
  keyEvidenceIds: string[];
  recommendations: Record<string, string>[];
  findingId: string;
  incidentId: string;
  timestamp: string;
  reportedAt: string;
  findingHash: string;
  version: number;

  constructor(opts: ForensicFindingOpts) {
    this.investigationId = opts.investigationId;
    this.incidentType = opts.incidentType;
    this.severity = opts.severity;
    this.reportedBy = opts.reportedBy;
    this.description = opts.description;
    this.subjects = opts.subjects ?? [];
    this.reporters = opts.reporters ?? [];
    this.witnesses = opts.witnesses ?? [];
    this.timeline = opts.timeline ?? [];
    this.causalIndicators = opts.causalIndicators ?? [];
    this.faultAllocation = opts.faultAllocation ?? [];
    this.noFaultFactors = opts.noFaultFactors ?? [];
    this.totalEvidenceItems = opts.totalEvidenceItems ?? 0;
    this.tier1Count = opts.tier1Count ?? 0;
    this.tier2Count = opts.tier2Count ?? 0;
    this.tier3Count = opts.tier3Count ?? 0;
    this.tier4Count = opts.tier4Count ?? 0;
    this.keyEvidenceIds = opts.keyEvidenceIds ?? [];
    this.recommendations = opts.recommendations ?? [];
    this.findingId = opts.findingId || genId();
    this.incidentId = opts.incidentId || genId();
    this.timestamp = opts.timestamp || nowIso();
    this.reportedAt = opts.reportedAt || this.timestamp;
    this.findingHash = opts.findingHash ?? "";
    this.version = opts.version ?? 1;

    if (!(INCIDENT_TYPES as readonly string[]).includes(this.incidentType)) {
      throw new Error(`incident_type must be one of ${INCIDENT_TYPES.join(", ")}`);
    }
    if (!(SEVERITY_LEVELS as readonly string[]).includes(this.severity)) {
      throw new Error(`severity must be one of ${SEVERITY_LEVELS.join(", ")}`);
    }
  }

  computeHash(): string {
    const d = this.toDict();
    delete d.finding_hash;
    this.findingHash = hashDict(d as Record<string, unknown>);
    return this.findingHash;
  }

  verifyHash(): boolean {
    if (!this.findingHash) return false;
    const d = this.toDict();
    delete d.finding_hash;
    return this.findingHash === hashDict(d as Record<string, unknown>);
  }

  toDict(): Record<string, unknown> {
    const d: Record<string, unknown> = {
      version: this.version,
      finding_id: this.findingId,
      investigation_id: this.investigationId,
      timestamp: this.timestamp,
      incident: {
        incident_id: this.incidentId,
        incident_type: this.incidentType,
        severity: this.severity,
        reported_by: this.reportedBy.toDict(),
        reported_at: this.reportedAt,
        description: this.description,
      },
      parties: {
        subjects: this.subjects.map(s => s.toDict()),
        reporters: this.reporters.map(r => r.toDict()),
        witnesses: this.witnesses.map(w => w.toDict()),
      },
      timeline: this.timeline.map(t => t.toDict()),
      causal_indicators: {
        automated_flags: this.causalIndicators.map(c => c.toDict()),
        note: "Automated causal indicators (Phase 4a). Advisory only.",
      },
      attribution: {
        fault_allocation: this.faultAllocation.map(f => f.toDict()),
        no_fault_factors: this.noFaultFactors,
      },
      evidence_summary: {
        total_evidence_items: this.totalEvidenceItems,
        by_tier: {
          tier_1_cryptographic: this.tier1Count,
          tier_2_attested: this.tier2Count,
          tier_3_bilateral: this.tier3Count,
          tier_4_self_reported: this.tier4Count,
        },
        key_evidence: this.keyEvidenceIds,
      },
      recommendations: this.recommendations,
    };
    if (this.findingHash) {
      d.finding_hash = this.findingHash;
    }
    return d;
  }

  static fromDict(d: Record<string, unknown>): ForensicFinding {
    const incident = (d.incident ?? {}) as Record<string, unknown>;
    const parties = (d.parties ?? {}) as Record<string, unknown>;
    const attrib = (d.attribution ?? {}) as Record<string, unknown>;
    const evSum = (d.evidence_summary ?? {}) as Record<string, unknown>;
    const byTier = (evSum.by_tier ?? {}) as Record<string, unknown>;
    const ci = (d.causal_indicators ?? {}) as Record<string, unknown>;

    return new ForensicFinding({
      version: (d.version as number) ?? 1,
      findingId: (d.finding_id as string) ?? "",
      investigationId: (d.investigation_id as string) ?? "",
      timestamp: (d.timestamp as string) ?? "",
      incidentType: (incident.incident_type as string) ?? "service_failure",
      severity: (incident.severity as string) ?? "medium",
      reportedBy: AgentReference.fromDict(
        (incident.reported_by as Record<string, unknown>) ?? { agent_id: "unknown" }
      ),
      reportedAt: (incident.reported_at as string) ?? "",
      description: (incident.description as string) ?? "",
      incidentId: (incident.incident_id as string) ?? "",
      subjects: ((parties.subjects ?? []) as Record<string, unknown>[]).map(s =>
        AgentReference.fromDict(s)
      ),
      reporters: ((parties.reporters ?? []) as Record<string, unknown>[]).map(r =>
        AgentReference.fromDict(r)
      ),
      witnesses: ((parties.witnesses ?? []) as Record<string, unknown>[]).map(w =>
        AgentReference.fromDict(w)
      ),
      timeline: ((d.timeline ?? []) as Record<string, unknown>[]).map(t =>
        TimelineEvent.fromDict(t)
      ),
      causalIndicators: ((ci.automated_flags ?? []) as Record<string, unknown>[]).map(c =>
        CausalIndicator.fromDict(c)
      ),
      faultAllocation: (((attrib.fault_allocation ?? []) as Record<string, unknown>[]).map(f =>
        FaultAllocation.fromDict(f)
      )),
      noFaultFactors: (attrib.no_fault_factors as string[]) ?? [],
      totalEvidenceItems: (evSum.total_evidence_items as number) ?? 0,
      tier1Count: (byTier.tier_1_cryptographic as number) ?? 0,
      tier2Count: (byTier.tier_2_attested as number) ?? 0,
      tier3Count: (byTier.tier_3_bilateral as number) ?? 0,
      tier4Count: (byTier.tier_4_self_reported as number) ?? 0,
      keyEvidenceIds: (evSum.key_evidence as string[]) ?? [],
      recommendations: (d.recommendations as Record<string, string>[]) ?? [],
      findingHash: (d.finding_hash as string) ?? "",
    });
  }
}

// ---------------------------------------------------------------------------
// DisputeClaim (Section 6.3)
// ---------------------------------------------------------------------------

export interface DisputeClaimOpts {
  claimant: AgentReference;
  respondent: AgentReference;
  findingId: string;
  findingHash: string;
  harmType: string;
  harmDescription: string;
  requestedRemediationType: string;
  requestedRemediationDetails?: string;
  quantifiedAmount?: number | null;
  quantifiedCurrency?: string;
  quantifiedBasis?: string;
  supportingEvidenceIds?: string[];
  asaId?: string;
  termsHash?: string;
  breachedClauses?: string[];
  claimId?: string;
  incidentId?: string;
  interactionId?: string;
  timestamp?: string;
  claimHash?: string;
  version?: number;
}

export class DisputeClaim {
  claimant: AgentReference;
  respondent: AgentReference;
  findingId: string;
  findingHash: string;
  harmType: string;
  harmDescription: string;
  requestedRemediationType: string;
  requestedRemediationDetails: string;
  quantifiedAmount: number | null;
  quantifiedCurrency: string;
  quantifiedBasis: string;
  supportingEvidenceIds: string[];
  asaId: string;
  termsHash: string;
  breachedClauses: string[];
  claimId: string;
  incidentId: string;
  interactionId: string;
  timestamp: string;
  claimHash: string;
  version: number;

  constructor(opts: DisputeClaimOpts) {
    this.claimant = opts.claimant;
    this.respondent = opts.respondent;
    this.findingId = opts.findingId;
    this.findingHash = opts.findingHash;
    this.harmType = opts.harmType;
    this.harmDescription = opts.harmDescription;
    this.requestedRemediationType = opts.requestedRemediationType;
    this.requestedRemediationDetails = opts.requestedRemediationDetails ?? "";
    this.quantifiedAmount = opts.quantifiedAmount ?? null;
    this.quantifiedCurrency = opts.quantifiedCurrency ?? "USD";
    this.quantifiedBasis = opts.quantifiedBasis ?? "";
    this.supportingEvidenceIds = opts.supportingEvidenceIds ?? [];
    this.asaId = opts.asaId ?? "";
    this.termsHash = opts.termsHash ?? "";
    this.breachedClauses = opts.breachedClauses ?? [];
    this.claimId = opts.claimId || genId();
    this.incidentId = opts.incidentId ?? "";
    this.interactionId = opts.interactionId ?? "";
    this.timestamp = opts.timestamp || nowIso();
    this.claimHash = opts.claimHash ?? "";
    this.version = opts.version ?? 1;

    if (!(HARM_TYPES as readonly string[]).includes(this.harmType)) {
      throw new Error(`harm_type must be one of ${HARM_TYPES.join(", ")}`);
    }
    if (!(REMEDIATION_TYPES as readonly string[]).includes(this.requestedRemediationType)) {
      throw new Error(
        `requested_remediation_type must be one of ${REMEDIATION_TYPES.join(", ")}`
      );
    }
  }

  computeHash(): string {
    const d = this.toDict();
    delete d.claim_hash;
    this.claimHash = hashDict(d as Record<string, unknown>);
    return this.claimHash;
  }

  verifyHash(): boolean {
    if (!this.claimHash) return false;
    const d = this.toDict();
    delete d.claim_hash;
    return this.claimHash === hashDict(d as Record<string, unknown>);
  }

  selectTier(): string {
    const amount = this.quantifiedAmount ?? 0;
    if (amount < 1000 && this.asaId) return "automated";
    if (amount > 50000) return "human_escalation";
    return "peer_arbitration";
  }

  toDict(): Record<string, unknown> {
    const d: Record<string, unknown> = {
      version: this.version,
      claim_id: this.claimId,
      timestamp: this.timestamp,
      claimant: this.claimant.toDict(),
      respondent: this.respondent.toDict(),
      finding_id: this.findingId,
      finding_hash: this.findingHash,
      incident_id: this.incidentId,
      interaction_id: this.interactionId,
      harm: {
        type: this.harmType,
        description: this.harmDescription,
        quantified_value: {
          amount: this.quantifiedAmount,
          currency: this.quantifiedCurrency,
          basis: this.quantifiedBasis,
        },
      },
      requested_remediation: {
        type: this.requestedRemediationType,
        details: this.requestedRemediationDetails,
      },
      supporting_evidence: this.supportingEvidenceIds,
      agreement_reference: {
        asa_id: this.asaId,
        terms_hash: this.termsHash,
        breached_clauses: this.breachedClauses,
      },
    };
    if (this.claimHash) {
      d.claim_hash = this.claimHash;
    }
    return d;
  }

  static fromDict(d: Record<string, unknown>): DisputeClaim {
    const harm = (d.harm ?? {}) as Record<string, unknown>;
    const qv = (harm.quantified_value ?? {}) as Record<string, unknown>;
    const rem = (d.requested_remediation ?? {}) as Record<string, unknown>;
    const agr = (d.agreement_reference ?? {}) as Record<string, unknown>;
    return new DisputeClaim({
      version: (d.version as number) ?? 1,
      claimId: (d.claim_id as string) ?? "",
      timestamp: (d.timestamp as string) ?? "",
      claimant: AgentReference.fromDict(
        (d.claimant as Record<string, unknown>) ?? { agent_id: "unknown" }
      ),
      respondent: AgentReference.fromDict(
        (d.respondent as Record<string, unknown>) ?? { agent_id: "unknown" }
      ),
      findingId: (d.finding_id as string) ?? "",
      findingHash: (d.finding_hash as string) ?? "",
      incidentId: (d.incident_id as string) ?? "",
      interactionId: (d.interaction_id as string) ?? "",
      harmType: (harm.type as string) ?? "financial",
      harmDescription: (harm.description as string) ?? "",
      quantifiedAmount: (qv.amount as number) ?? null,
      quantifiedCurrency: (qv.currency as string) ?? "USD",
      quantifiedBasis: (qv.basis as string) ?? "",
      requestedRemediationType: (rem.type as string) ?? "compensation",
      requestedRemediationDetails: (rem.details as string) ?? "",
      supportingEvidenceIds: (d.supporting_evidence as string[]) ?? [],
      asaId: (agr.asa_id as string) ?? "",
      termsHash: (agr.terms_hash as string) ?? "",
      breachedClauses: (agr.breached_clauses as string[]) ?? [],
      claimHash: (d.claim_hash as string) ?? "",
    });
  }
}

// ---------------------------------------------------------------------------
// ArbitratorVote
// ---------------------------------------------------------------------------

export interface ArbitratorVoteOpts {
  agentId: string;
  vote: string;
  arbweightAtDecision?: number;
}

export class ArbitratorVote {
  agentId: string;
  vote: string;
  arbweightAtDecision: number;

  constructor(opts: ArbitratorVoteOpts) {
    this.agentId = opts.agentId;
    this.vote = opts.vote;
    this.arbweightAtDecision = opts.arbweightAtDecision ?? 0.0;

    if (!(VOTE_OPTIONS as readonly string[]).includes(this.vote)) {
      throw new Error(`vote must be one of ${VOTE_OPTIONS.join(", ")}`);
    }
  }

  toDict(): Record<string, unknown> {
    return {
      agent_id: this.agentId,
      arbweight_at_decision: this.arbweightAtDecision,
      vote: this.vote,
    };
  }

  static fromDict(d: Record<string, unknown>): ArbitratorVote {
    return new ArbitratorVote({
      agentId: d.agent_id as string,
      vote: d.vote as string,
      arbweightAtDecision: (d.arbweight_at_decision as number) ?? 0.0,
    });
  }
}

// ---------------------------------------------------------------------------
// ArbitrationDecision (Section 6.6)
// ---------------------------------------------------------------------------

export interface ArbitrationDecisionOpts {
  disputeId: string;
  claimId: string;
  resolutionTier: string;
  claimantFaultPct?: number;
  respondentFaultPct?: number;
  noFaultPct?: number;
  faultBasis?: string;
  remediationType?: string;
  remediationDetails?: string;
  compensationAmount?: number | null;
  compensationCurrency?: string;
  respondentRepAdjustment?: number;
  claimantRepAdjustment?: number;
  dimensionsAffected?: string[];
  arbitrators?: ArbitratorVote[];
  findingsOfFact?: Record<string, unknown>[];
  precedentTags?: string[];
  dissentingOpinions?: Record<string, string>[];
  appealWindowExpires?: string;
  escalationTier?: string;
  decisionId?: string;
  timestamp?: string;
  decisionHash?: string;
  version?: number;
}

export class ArbitrationDecision {
  disputeId: string;
  claimId: string;
  resolutionTier: string;
  claimantFaultPct: number;
  respondentFaultPct: number;
  noFaultPct: number;
  faultBasis: string;
  remediationType: string;
  remediationDetails: string;
  compensationAmount: number | null;
  compensationCurrency: string;
  respondentRepAdjustment: number;
  claimantRepAdjustment: number;
  dimensionsAffected: string[];
  arbitrators: ArbitratorVote[];
  findingsOfFact: Record<string, unknown>[];
  precedentTags: string[];
  dissentingOpinions: Record<string, string>[];
  appealWindowExpires: string;
  escalationTier: string;
  decisionId: string;
  timestamp: string;
  decisionHash: string;
  version: number;

  constructor(opts: ArbitrationDecisionOpts) {
    this.disputeId = opts.disputeId;
    this.claimId = opts.claimId;
    this.resolutionTier = opts.resolutionTier;
    this.claimantFaultPct = opts.claimantFaultPct ?? 0;
    this.respondentFaultPct = opts.respondentFaultPct ?? 0;
    this.noFaultPct = opts.noFaultPct ?? 0;
    this.faultBasis = opts.faultBasis ?? "";
    this.remediationType = opts.remediationType ?? "no_action";
    this.remediationDetails = opts.remediationDetails ?? "";
    this.compensationAmount = opts.compensationAmount ?? null;
    this.compensationCurrency = opts.compensationCurrency ?? "USD";
    this.respondentRepAdjustment = opts.respondentRepAdjustment ?? 0.0;
    this.claimantRepAdjustment = opts.claimantRepAdjustment ?? 0.0;
    this.dimensionsAffected = opts.dimensionsAffected ?? [];
    this.arbitrators = opts.arbitrators ?? [];
    this.findingsOfFact = opts.findingsOfFact ?? [];
    this.precedentTags = opts.precedentTags ?? [];
    this.dissentingOpinions = opts.dissentingOpinions ?? [];
    this.appealWindowExpires = opts.appealWindowExpires ?? "";
    this.escalationTier = opts.escalationTier ?? "";
    this.decisionId = opts.decisionId || genId();
    this.timestamp = opts.timestamp || nowIso();
    this.decisionHash = opts.decisionHash ?? "";
    this.version = opts.version ?? 1;

    if (!(RESOLUTION_TIERS as readonly string[]).includes(this.resolutionTier)) {
      throw new Error(`resolution_tier must be one of ${RESOLUTION_TIERS.join(", ")}`);
    }
    const total = this.claimantFaultPct + this.respondentFaultPct + this.noFaultPct;
    if (total !== 100) {
      throw new Error(`Fault percentages must sum to 100, got ${total}`);
    }
  }

  computeHash(): string {
    const d = this.toDict();
    delete d.decision_hash;
    this.decisionHash = hashDict(d as Record<string, unknown>);
    return this.decisionHash;
  }

  verifyHash(): boolean {
    if (!this.decisionHash) return false;
    const d = this.toDict();
    delete d.decision_hash;
    return this.decisionHash === hashDict(d as Record<string, unknown>);
  }

  get majorityVote(): string {
    if (!this.arbitrators.length) return "abstain";
    const counts: Record<string, number> = {};
    for (const v of this.arbitrators) {
      counts[v.vote] = (counts[v.vote] ?? 0) + 1;
    }
    let best = "abstain";
    let bestCount = 0;
    for (const [vote, count] of Object.entries(counts)) {
      if (count > bestCount) {
        best = vote;
        bestCount = count;
      }
    }
    return best;
  }

  toDict(): Record<string, unknown> {
    const d: Record<string, unknown> = {
      version: this.version,
      decision_id: this.decisionId,
      dispute_id: this.disputeId,
      claim_id: this.claimId,
      timestamp: this.timestamp,
      resolution_tier: this.resolutionTier,
      arbitrators: this.arbitrators.map(a => a.toDict()),
      findings_of_fact: this.findingsOfFact,
      fault_determination: {
        claimant_fault_pct: this.claimantFaultPct,
        respondent_fault_pct: this.respondentFaultPct,
        no_fault_pct: this.noFaultPct,
        basis: this.faultBasis,
      },
      remediation: {
        type: this.remediationType,
        details: this.remediationDetails,
        compensation: {
          amount: this.compensationAmount,
          currency: this.compensationCurrency,
        },
        reputation_impact: {
          respondent_adjustment: this.respondentRepAdjustment,
          claimant_adjustment: this.claimantRepAdjustment,
          dimensions_affected: this.dimensionsAffected,
        },
      },
      precedent_tags: this.precedentTags,
      dissenting_opinions: this.dissentingOpinions,
      appeal_window: {
        expires: this.appealWindowExpires,
        escalation_tier: this.escalationTier,
      },
    };
    if (this.decisionHash) {
      d.decision_hash = this.decisionHash;
    }
    return d;
  }

  static fromDict(d: Record<string, unknown>): ArbitrationDecision {
    const fault = (d.fault_determination ?? {}) as Record<string, unknown>;
    const rem = (d.remediation ?? {}) as Record<string, unknown>;
    const comp = (rem.compensation ?? {}) as Record<string, unknown>;
    const rep = (rem.reputation_impact ?? {}) as Record<string, unknown>;
    const appeal = (d.appeal_window ?? {}) as Record<string, unknown>;
    return new ArbitrationDecision({
      version: (d.version as number) ?? 1,
      decisionId: (d.decision_id as string) ?? "",
      disputeId: (d.dispute_id as string) ?? "",
      claimId: (d.claim_id as string) ?? "",
      timestamp: (d.timestamp as string) ?? "",
      resolutionTier: (d.resolution_tier as string) ?? "automated",
      arbitrators: ((d.arbitrators ?? []) as Record<string, unknown>[]).map(a =>
        ArbitratorVote.fromDict(a)
      ),
      findingsOfFact: (d.findings_of_fact as Record<string, unknown>[]) ?? [],
      claimantFaultPct: (fault.claimant_fault_pct as number) ?? 0,
      respondentFaultPct: (fault.respondent_fault_pct as number) ?? 0,
      noFaultPct: (fault.no_fault_pct as number) ?? 0,
      faultBasis: (fault.basis as string) ?? "",
      remediationType: (rem.type as string) ?? "no_action",
      remediationDetails: (rem.details as string) ?? "",
      compensationAmount: (comp.amount as number) ?? null,
      compensationCurrency: (comp.currency as string) ?? "USD",
      respondentRepAdjustment: (rep.respondent_adjustment as number) ?? 0.0,
      claimantRepAdjustment: (rep.claimant_adjustment as number) ?? 0.0,
      dimensionsAffected: (rep.dimensions_affected as string[]) ?? [],
      precedentTags: (d.precedent_tags as string[]) ?? [],
      dissentingOpinions: (d.dissenting_opinions as Record<string, string>[]) ?? [],
      appealWindowExpires: (appeal.expires as string) ?? "",
      escalationTier: (appeal.escalation_tier as string) ?? "",
      decisionHash: (d.decision_hash as string) ?? "",
    });
  }
}

// ---------------------------------------------------------------------------
// RiskProfile (Section 7.2)
// ---------------------------------------------------------------------------

export interface RiskProfileOpts {
  subject: AgentReference;
  overallScore?: number;
  confidence?: number;
  trend?: string;
  percentile?: number;
  incidentFrequencyScore?: number;
  incidentsPer1000?: number;
  severityScore?: number;
  severityDistribution?: Record<string, number>;
  faultHistoryScore?: number;
  disputesAtFault?: number;
  averageFaultPct?: number;
  disputesNoFault?: number;
  cooperationScore?: number;
  evidenceProvisionRate?: number;
  responseRate?: number;
  adverseInferences?: number;
  recoveryScore?: number;
  meanTimeToResolution?: number;
  remediationComplianceRate?: number;
  riskFactors?: Record<string, string>[];
  agentClass?: string;
  classAverageScore?: number;
  classSize?: number;
  expectedLossRate?: number;
  lossP50?: number;
  lossP90?: number;
  lossP99?: number;
  recommendedPremiumBasis?: number;
  dataWindowStart?: string;
  dataWindowEnd?: string;
  findingsCount?: number;
  disputesCount?: number;
  profileId?: string;
  generatedAt?: string;
  profileHash?: string;
  version?: number;
}

export class RiskProfile {
  subject: AgentReference;
  overallScore: number;
  confidence: number;
  trend: string;
  percentile: number;
  incidentFrequencyScore: number;
  incidentsPer1000: number;
  severityScore: number;
  severityDistribution: Record<string, number>;
  faultHistoryScore: number;
  disputesAtFault: number;
  averageFaultPct: number;
  disputesNoFault: number;
  cooperationScore: number;
  evidenceProvisionRate: number;
  responseRate: number;
  adverseInferences: number;
  recoveryScore: number;
  meanTimeToResolution: number;
  remediationComplianceRate: number;
  riskFactors: Record<string, string>[];
  agentClass: string;
  classAverageScore: number;
  classSize: number;
  expectedLossRate: number;
  lossP50: number;
  lossP90: number;
  lossP99: number;
  recommendedPremiumBasis: number;
  dataWindowStart: string;
  dataWindowEnd: string;
  findingsCount: number;
  disputesCount: number;
  profileId: string;
  generatedAt: string;
  profileHash: string;
  version: number;

  constructor(opts: RiskProfileOpts) {
    this.subject = opts.subject;
    this.overallScore = opts.overallScore ?? 0;
    this.confidence = opts.confidence ?? 0.05;
    this.trend = opts.trend ?? "stable";
    this.percentile = opts.percentile ?? 50;
    this.incidentFrequencyScore = opts.incidentFrequencyScore ?? 0;
    this.incidentsPer1000 = opts.incidentsPer1000 ?? 0.0;
    this.severityScore = opts.severityScore ?? 0;
    this.severityDistribution = opts.severityDistribution ?? { critical: 0, high: 0, medium: 0, low: 0 };
    this.faultHistoryScore = opts.faultHistoryScore ?? 0;
    this.disputesAtFault = opts.disputesAtFault ?? 0;
    this.averageFaultPct = opts.averageFaultPct ?? 0.0;
    this.disputesNoFault = opts.disputesNoFault ?? 0;
    this.cooperationScore = opts.cooperationScore ?? 1000;
    this.evidenceProvisionRate = opts.evidenceProvisionRate ?? 1.0;
    this.responseRate = opts.responseRate ?? 1.0;
    this.adverseInferences = opts.adverseInferences ?? 0;
    this.recoveryScore = opts.recoveryScore ?? 1000;
    this.meanTimeToResolution = opts.meanTimeToResolution ?? 0;
    this.remediationComplianceRate = opts.remediationComplianceRate ?? 1.0;
    this.riskFactors = opts.riskFactors ?? [];
    this.agentClass = opts.agentClass ?? "";
    this.classAverageScore = opts.classAverageScore ?? 0;
    this.classSize = opts.classSize ?? 0;
    this.expectedLossRate = opts.expectedLossRate ?? 0.0;
    this.lossP50 = opts.lossP50 ?? 0.0;
    this.lossP90 = opts.lossP90 ?? 0.0;
    this.lossP99 = opts.lossP99 ?? 0.0;
    this.recommendedPremiumBasis = opts.recommendedPremiumBasis ?? 0.0;
    this.dataWindowStart = opts.dataWindowStart ?? "";
    this.dataWindowEnd = opts.dataWindowEnd ?? "";
    this.findingsCount = opts.findingsCount ?? 0;
    this.disputesCount = opts.disputesCount ?? 0;
    this.profileId = opts.profileId || genId();
    this.generatedAt = opts.generatedAt || nowIso();
    this.profileHash = opts.profileHash ?? "";
    this.version = opts.version ?? 1;
  }

  get riskLevel(): string {
    return riskLevelForScore(this.overallScore);
  }

  computeHash(): string {
    const d = this.toDict();
    delete d.profile_hash;
    this.profileHash = hashDict(d as Record<string, unknown>);
    return this.profileHash;
  }

  verifyHash(): boolean {
    if (!this.profileHash) return false;
    const d = this.toDict();
    delete d.profile_hash;
    return this.profileHash === hashDict(d as Record<string, unknown>);
  }

  toDict(): Record<string, unknown> {
    const d: Record<string, unknown> = {
      version: this.version,
      profile_id: this.profileId,
      subject: this.subject.toDict(),
      generated_at: this.generatedAt,
      data_window: {
        start: this.dataWindowStart,
        end: this.dataWindowEnd,
        findings_count: this.findingsCount,
        disputes_count: this.disputesCount,
      },
      risk_score: {
        overall: this.overallScore,
        confidence: this.confidence,
        trend: this.trend,
        percentile: this.percentile,
      },
      dimension_scores: {
        incident_frequency: {
          score: this.incidentFrequencyScore,
          incidents_per_1000_interactions: this.incidentsPer1000,
        },
        severity_profile: {
          score: this.severityScore,
          distribution: this.severityDistribution,
        },
        fault_history: {
          score: this.faultHistoryScore,
          disputes_at_fault: this.disputesAtFault,
          average_fault_pct: this.averageFaultPct,
          disputes_no_fault: this.disputesNoFault,
        },
        cooperation_score: {
          score: this.cooperationScore,
          evidence_provision_rate: this.evidenceProvisionRate,
          response_rate: this.responseRate,
          adverse_inferences: this.adverseInferences,
        },
        recovery_capability: {
          score: this.recoveryScore,
          mean_time_to_resolution: this.meanTimeToResolution,
          remediation_compliance_rate: this.remediationComplianceRate,
        },
      },
      risk_factors: this.riskFactors,
      comparable_agents: {
        class: this.agentClass,
        class_average_score: this.classAverageScore,
        class_size: this.classSize,
      },
      actuarial_outputs: {
        expected_loss_rate: this.expectedLossRate,
        loss_severity_distribution: {
          p50: this.lossP50,
          p90: this.lossP90,
          p99: this.lossP99,
        },
        recommended_premium_basis: this.recommendedPremiumBasis,
      },
    };
    if (this.profileHash) {
      d.profile_hash = this.profileHash;
    }
    return d;
  }

  static fromDict(d: Record<string, unknown>): RiskProfile {
    const rs = (d.risk_score ?? {}) as Record<string, unknown>;
    const ds = (d.dimension_scores ?? {}) as Record<string, unknown>;
    const ifreq = (ds.incident_frequency ?? {}) as Record<string, unknown>;
    const sev = (ds.severity_profile ?? {}) as Record<string, unknown>;
    const fh = (ds.fault_history ?? {}) as Record<string, unknown>;
    const coop = (ds.cooperation_score ?? {}) as Record<string, unknown>;
    const rec = (ds.recovery_capability ?? {}) as Record<string, unknown>;
    const comp = (d.comparable_agents ?? {}) as Record<string, unknown>;
    const act = (d.actuarial_outputs ?? {}) as Record<string, unknown>;
    const lsd = (act.loss_severity_distribution ?? {}) as Record<string, unknown>;
    const dw = (d.data_window ?? {}) as Record<string, unknown>;

    return new RiskProfile({
      version: (d.version as number) ?? 1,
      profileId: (d.profile_id as string) ?? "",
      subject: AgentReference.fromDict(
        (d.subject as Record<string, unknown>) ?? { agent_id: "unknown" }
      ),
      generatedAt: (d.generated_at as string) ?? "",
      dataWindowStart: (dw.start as string) ?? "",
      dataWindowEnd: (dw.end as string) ?? "",
      findingsCount: (dw.findings_count as number) ?? 0,
      disputesCount: (dw.disputes_count as number) ?? 0,
      overallScore: (rs.overall as number) ?? 0,
      confidence: (rs.confidence as number) ?? 0.05,
      trend: (rs.trend as string) ?? "stable",
      percentile: (rs.percentile as number) ?? 50,
      incidentFrequencyScore: (ifreq.score as number) ?? 0,
      incidentsPer1000: (ifreq.incidents_per_1000_interactions as number) ?? 0.0,
      severityScore: (sev.score as number) ?? 0,
      severityDistribution: (sev.distribution as Record<string, number>) ?? {},
      faultHistoryScore: (fh.score as number) ?? 0,
      disputesAtFault: (fh.disputes_at_fault as number) ?? 0,
      averageFaultPct: (fh.average_fault_pct as number) ?? 0.0,
      disputesNoFault: (fh.disputes_no_fault as number) ?? 0,
      cooperationScore: (coop.score as number) ?? 1000,
      evidenceProvisionRate: (coop.evidence_provision_rate as number) ?? 1.0,
      responseRate: (coop.response_rate as number) ?? 1.0,
      adverseInferences: (coop.adverse_inferences as number) ?? 0,
      recoveryScore: (rec.score as number) ?? 1000,
      meanTimeToResolution: (rec.mean_time_to_resolution as number) ?? 0,
      remediationComplianceRate: (rec.remediation_compliance_rate as number) ?? 1.0,
      riskFactors: (d.risk_factors as Record<string, string>[]) ?? [],
      agentClass: (comp.class as string) ?? "",
      classAverageScore: (comp.class_average_score as number) ?? 0,
      classSize: (comp.class_size as number) ?? 0,
      expectedLossRate: (act.expected_loss_rate as number) ?? 0.0,
      lossP50: (lsd.p50 as number) ?? 0.0,
      lossP90: (lsd.p90 as number) ?? 0.0,
      lossP99: (lsd.p99 as number) ?? 0.0,
      recommendedPremiumBasis: (act.recommended_premium_basis as number) ?? 0.0,
      profileHash: (d.profile_hash as string) ?? "",
    });
  }
}
