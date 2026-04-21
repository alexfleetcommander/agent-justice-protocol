// Schema / data structures
export {
  IDENTITY_SYSTEMS,
  EVIDENCE_TYPES,
  PROVENANCE_TIERS,
  INCIDENT_TYPES,
  SEVERITY_LEVELS,
  HARM_TYPES,
  REMEDIATION_TYPES,
  RESOLUTION_TIERS,
  VOTE_OPTIONS,
  CAUSAL_INDICATOR_TYPES,
  ROOT_CAUSE_CATEGORIES,
  FAULT_BASIS_TYPES,
  RISK_LEVELS,
  RISK_DIMENSIONS,
  DEFAULT_RISK_WEIGHTS,
  genId,
  nowIso,
  canonicalJson,
  hashDict,
  contentHash,
  riskLevelForScore,
  AgentReference,
  CustodyEntry,
  EvidenceRecord,
  TimelineEvent,
  CausalIndicator,
  FaultAllocation,
  ForensicFinding,
  DisputeClaim,
  ArbitratorVote,
  ArbitrationDecision,
  RiskProfile,
} from "./schema";

export type {
  AgentReferenceOpts,
  CustodyEntryOpts,
  EvidenceRecordOpts,
  TimelineEventOpts,
  CausalIndicatorOpts,
  FaultAllocationOpts,
  ForensicFindingOpts,
  DisputeClaimOpts,
  ArbitratorVoteOpts,
  ArbitrationDecisionOpts,
  RiskProfileOpts,
} from "./schema";

// Store
export { JusticeStore } from "./store";

// Evidence
export {
  MAX_WINDOW_HOURS,
  DEFAULT_WINDOW_HOURS,
  parseIso,
  EvidenceRequest,
  filterRelevantEvidence,
  RedactionEntry,
  RedactionManifest,
} from "./evidence";

export type {
  EvidenceRequestOpts,
  RedactionEntryOpts,
  RedactionManifestOpts,
} from "./evidence";

// Forensics (Module 1)
export {
  PHASES,
  IncidentReport,
  ForensicInvestigation,
} from "./forensics";

export type { IncidentReportOpts } from "./forensics";

// Privacy
export {
  PER_INITIATOR_LIMIT,
  PER_RESPONDENT_LIMIT,
  TRACKING_WINDOW_DAYS,
  InvestigationRecord,
  PrivacyGuard,
} from "./privacy";

// Dispute Resolution (Module 2)
export {
  DisputePhase,
  ResponseType,
  AGENT_RESPONSE_HOURS,
  OPERATOR_RESPONSE_DAYS,
  AGENT_EVIDENCE_HOURS,
  OPERATOR_EVIDENCE_DAYS,
  TIER_1_MAX_VALUE,
  TIER_3_MIN_VALUE,
  Commitment,
  createCommitment,
  verifyCommitment,
  DisputeResponse,
  SettlementOffer,
  Dispute,
} from "./dispute";

export type {
  CommitmentOpts,
  DisputeResponseOpts,
  SettlementOfferOpts,
} from "./dispute";

// Arbitration
export {
  MIN_OPERATIONAL_AGE_DAYS,
  MIN_PROTOCOL_COMPLIANCE,
  MIN_COMPLETED_ARBITRATIONS,
  PANEL_SIZE,
  ArbitratorCandidate,
  ArbitratorPool,
  aggregateVotes,
  renderDecision,
} from "./arbitration";

export type { ArbitratorCandidateOpts } from "./arbitration";

// Remediation
export {
  RemediationOrder,
  RemediationTracker,
} from "./remediation";

export type { RemediationOrderOpts } from "./remediation";

// Risk Assessment (Module 3)
export {
  DEFAULT_DECAY_LAMBDA,
  DEFAULT_ROLLING_WINDOW_DAYS,
  temporalWeight,
  confidence,
  loadingFactor,
  RiskEngine,
  populationRiskSummary,
} from "./risk";
