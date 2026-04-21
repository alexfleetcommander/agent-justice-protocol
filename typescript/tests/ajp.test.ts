import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";

import {
  // Constants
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
  FAULT_BASIS_TYPES,
  RISK_LEVELS,
  RISK_DIMENSIONS,
  DEFAULT_RISK_WEIGHTS,
  // Helpers
  genId,
  hashDict,
  contentHash,
  riskLevelForScore,
  // Schema classes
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
  // Store
  JusticeStore,
  // Evidence
  MAX_WINDOW_HOURS,
  DEFAULT_WINDOW_HOURS,
  EvidenceRequest,
  filterRelevantEvidence,
  RedactionEntry,
  RedactionManifest,
  // Forensics
  IncidentReport,
  ForensicInvestigation,
  // Privacy
  PrivacyGuard,
  PER_INITIATOR_LIMIT,
  PER_RESPONDENT_LIMIT,
  // Dispute
  DisputePhase,
  ResponseType,
  Commitment,
  createCommitment,
  verifyCommitment,
  DisputeResponse,
  SettlementOffer,
  Dispute,
  // Arbitration
  ArbitratorCandidate,
  ArbitratorPool,
  aggregateVotes,
  renderDecision,
  // Remediation
  RemediationOrder,
  RemediationTracker,
  // Risk
  RiskEngine,
  populationRiskSummary,
  temporalWeight,
  confidence,
  loadingFactor,
} from "../src/index";

// ---------------------------------------------------------------------------
// Schema Tests
// ---------------------------------------------------------------------------

describe("Schema — AgentReference", () => {
  it("create basic", () => {
    const ref = new AgentReference({ agentId: "agent-001" });
    assert.equal(ref.agentId, "agent-001");
    assert.equal(ref.identitySystem, "uri");
  });

  it("roundtrip", () => {
    const ref = new AgentReference({
      agentId: "agent-001",
      identitySystem: "coc",
      identityProof: "proof-123",
      operationalAgeDays: 90,
      arpComposite: 0.85,
      arpConfidence: 0.92,
    });
    const d = ref.toDict();
    const ref2 = AgentReference.fromDict(d as Record<string, unknown>);
    assert.equal(ref2.agentId, "agent-001");
    assert.equal(ref2.identitySystem, "coc");
    assert.equal(ref2.arpComposite, 0.85);
  });

  it("invalid identity system", () => {
    assert.throws(
      () => new AgentReference({ agentId: "a", identitySystem: "invalid" }),
      /identity_system/,
    );
  });
});

describe("Schema — EvidenceRecord", () => {
  it("create and weight", () => {
    const ev = new EvidenceRecord({
      evidenceType: "chain_entry",
      provenanceTier: 1,
      sourceAgentId: "agent-001",
      content: { action: "test" },
    });
    assert.equal(ev.weight, 1.0);
    assert.ok(ev.evidenceId);
  });

  it("tier weights", () => {
    for (const [tier, info] of Object.entries(PROVENANCE_TIERS)) {
      const ev = new EvidenceRecord({
        evidenceType: "telemetry",
        provenanceTier: Number(tier),
        sourceAgentId: "a",
        content: "x",
      });
      assert.equal(ev.weight, info.weight);
    }
  });

  it("verify content hash", () => {
    const ev = new EvidenceRecord({
      evidenceType: "self_report",
      provenanceTier: 4,
      sourceAgentId: "a",
      content: "original content",
    });
    assert.ok(ev.verifyContentHash());
  });

  it("roundtrip", () => {
    const ev = new EvidenceRecord({
      evidenceType: "interaction_log",
      provenanceTier: 2,
      sourceAgentId: "agent-001",
      content: { msg: "hello" },
      chainOfCustody: [new CustodyEntry({ custodian: "investigator-1" })],
    });
    const d = ev.toDict();
    const ev2 = EvidenceRecord.fromDict(d as Record<string, unknown>);
    assert.equal(ev2.evidenceId, ev.evidenceId);
    assert.equal(ev2.provenanceTier, 2);
    assert.equal(ev2.chainOfCustody.length, 1);
  });

  it("invalid type", () => {
    assert.throws(
      () => new EvidenceRecord({
        evidenceType: "invalid",
        provenanceTier: 1,
        sourceAgentId: "a",
        content: "x",
      }),
      /evidence_type/,
    );
  });

  it("invalid tier", () => {
    assert.throws(
      () => new EvidenceRecord({
        evidenceType: "telemetry",
        provenanceTier: 5,
        sourceAgentId: "a",
        content: "x",
      }),
      /provenance_tier/,
    );
  });
});

describe("Schema — ForensicFinding", () => {
  function makeFinding() {
    return new ForensicFinding({
      investigationId: "inv-001",
      incidentType: "service_failure",
      severity: "high",
      reportedBy: new AgentReference({ agentId: "reporter-01" }),
      description: "Test incident",
      subjects: [new AgentReference({ agentId: "suspect-01" })],
      totalEvidenceItems: 5,
      tier1Count: 2,
    });
  }

  it("create", () => {
    const f = makeFinding();
    assert.ok(f.findingId);
    assert.equal(f.incidentType, "service_failure");
  });

  it("hash roundtrip", () => {
    const f = makeFinding();
    f.computeHash();
    assert.ok(f.findingHash);
    assert.ok(f.verifyHash());
  });

  it("serialization", () => {
    const f = makeFinding();
    f.computeHash();
    const d = f.toDict();
    const f2 = ForensicFinding.fromDict(d as Record<string, unknown>);
    assert.equal(f2.findingId, f.findingId);
    assert.equal(f2.findingHash, f.findingHash);
  });

  it("invalid incident type", () => {
    assert.throws(
      () => new ForensicFinding({
        investigationId: "inv",
        incidentType: "invalid",
        severity: "high",
        reportedBy: new AgentReference({ agentId: "a" }),
        description: "x",
      }),
      /incident_type/,
    );
  });
});

describe("Schema — DisputeClaim", () => {
  it("create and tier selection", () => {
    const claim = new DisputeClaim({
      claimant: new AgentReference({ agentId: "claimant-01" }),
      respondent: new AgentReference({ agentId: "respondent-01" }),
      findingId: "finding-001",
      findingHash: "abc123",
      harmType: "financial",
      harmDescription: "Lost revenue",
      requestedRemediationType: "compensation",
      quantifiedAmount: 500.0,
      asaId: "asa-001",
    });
    assert.equal(claim.selectTier(), "automated");
  });

  it("tier peer", () => {
    const claim = new DisputeClaim({
      claimant: new AgentReference({ agentId: "c" }),
      respondent: new AgentReference({ agentId: "r" }),
      findingId: "f",
      findingHash: "h",
      harmType: "financial",
      harmDescription: "x",
      requestedRemediationType: "compensation",
      quantifiedAmount: 5000.0,
    });
    assert.equal(claim.selectTier(), "peer_arbitration");
  });

  it("tier human", () => {
    const claim = new DisputeClaim({
      claimant: new AgentReference({ agentId: "c" }),
      respondent: new AgentReference({ agentId: "r" }),
      findingId: "f",
      findingHash: "h",
      harmType: "financial",
      harmDescription: "x",
      requestedRemediationType: "human_escalation",
      quantifiedAmount: 100000.0,
    });
    assert.equal(claim.selectTier(), "human_escalation");
  });

  it("hash", () => {
    const claim = new DisputeClaim({
      claimant: new AgentReference({ agentId: "c" }),
      respondent: new AgentReference({ agentId: "r" }),
      findingId: "f",
      findingHash: "h",
      harmType: "financial",
      harmDescription: "x",
      requestedRemediationType: "compensation",
    });
    claim.computeHash();
    assert.ok(claim.verifyHash());
  });
});

describe("Schema — ArbitrationDecision", () => {
  it("create", () => {
    const decision = new ArbitrationDecision({
      disputeId: "d-001",
      claimId: "c-001",
      resolutionTier: "peer_arbitration",
      claimantFaultPct: 20,
      respondentFaultPct: 80,
      noFaultPct: 0,
    });
    assert.ok(decision.decisionId);
  });

  it("fault must sum 100", () => {
    assert.throws(
      () => new ArbitrationDecision({
        disputeId: "d",
        claimId: "c",
        resolutionTier: "automated",
        claimantFaultPct: 50,
        respondentFaultPct: 30,
        noFaultPct: 10,
      }),
      /sum to 100/,
    );
  });

  it("majority vote", () => {
    const decision = new ArbitrationDecision({
      disputeId: "d",
      claimId: "c",
      resolutionTier: "peer_arbitration",
      claimantFaultPct: 0,
      respondentFaultPct: 100,
      noFaultPct: 0,
      arbitrators: [
        new ArbitratorVote({ agentId: "a1", vote: "for_claimant" }),
        new ArbitratorVote({ agentId: "a2", vote: "for_claimant" }),
        new ArbitratorVote({ agentId: "a3", vote: "for_respondent" }),
      ],
    });
    assert.equal(decision.majorityVote, "for_claimant");
  });

  it("hash", () => {
    const decision = new ArbitrationDecision({
      disputeId: "d",
      claimId: "c",
      resolutionTier: "automated",
      claimantFaultPct: 0,
      respondentFaultPct: 100,
      noFaultPct: 0,
    });
    decision.computeHash();
    assert.ok(decision.verifyHash());
  });
});

describe("Schema — RiskProfile", () => {
  it("risk level", () => {
    const profile = new RiskProfile({
      subject: new AgentReference({ agentId: "a" }),
      overallScore: 250,
    });
    assert.equal(profile.riskLevel, "low");
  });

  it("risk levels mapping", () => {
    const cases: Array<[number, string]> = [
      [50, "minimal"], [200, "low"], [400, "moderate"],
      [600, "elevated"], [800, "high"], [950, "critical"],
    ];
    for (const [score, expected] of cases) {
      assert.equal(riskLevelForScore(score), expected);
    }
  });
});

describe("Schema — CausalIndicator", () => {
  it("invalid type", () => {
    assert.throws(
      () => new CausalIndicator({
        indicatorType: "invalid",
        description: "x",
        agentId: "a",
      }),
    );
  });
});

describe("Schema — FaultAllocation", () => {
  it("invalid percentage", () => {
    assert.throws(
      () => new FaultAllocation({ agentId: "a", faultPercentage: 101 }),
      /fault_percentage/,
    );
  });

  it("invalid basis", () => {
    assert.throws(
      () => new FaultAllocation({ agentId: "a", faultPercentage: 50, basis: "invalid" }),
      /basis/,
    );
  });
});

// ---------------------------------------------------------------------------
// Evidence Tests
// ---------------------------------------------------------------------------

describe("Evidence — EvidenceRequest", () => {
  it("default window", () => {
    const req = new EvidenceRequest({
      investigationId: "inv-001",
      targetAgentId: "target-01",
      incidentTime: "2026-03-20T12:00:00.000000Z",
      evidenceTypesRequested: ["chain_entry"],
      incidentRelevance: "Direct evidence",
    });
    assert.equal(req.windowHours, DEFAULT_WINDOW_HOURS);
    assert.ok(req.timeWindowStart.includes("2026-03-19"));
    assert.ok(req.timeWindowEnd.includes("2026-03-21"));
  });

  it("extended window requires justification", () => {
    assert.throws(
      () => new EvidenceRequest({
        investigationId: "inv-001",
        targetAgentId: "target-01",
        incidentTime: "2026-03-20T12:00:00.000000Z",
        evidenceTypesRequested: ["chain_entry"],
        incidentRelevance: "x",
        windowHours: 48,
      }),
      /justification/,
    );
  });

  it("extended window with justification", () => {
    const req = new EvidenceRequest({
      investigationId: "inv-001",
      targetAgentId: "target-01",
      incidentTime: "2026-03-20T12:00:00.000000Z",
      evidenceTypesRequested: ["chain_entry"],
      incidentRelevance: "x",
      windowHours: 48,
      justification: "Complex multi-day incident",
    });
    assert.equal(req.windowHours, 48);
  });

  it("max window exceeded", () => {
    assert.throws(
      () => new EvidenceRequest({
        investigationId: "inv",
        targetAgentId: "t",
        incidentTime: "2026-03-20T12:00:00.000000Z",
        evidenceTypesRequested: [],
        incidentRelevance: "x",
        windowHours: MAX_WINDOW_HOURS + 1,
        justification: "doesn't matter",
      }),
      /cannot exceed/,
    );
  });

  it("is within scope", () => {
    const req = new EvidenceRequest({
      investigationId: "inv",
      targetAgentId: "t",
      incidentTime: "2026-03-20T12:00:00.000000Z",
      evidenceTypesRequested: [],
      incidentRelevance: "x",
    });
    assert.ok(req.isWithinScope("2026-03-20T10:00:00.000000Z"));
    assert.ok(!req.isWithinScope("2026-03-18T10:00:00.000000Z"));
  });

  it("roundtrip", () => {
    const req = new EvidenceRequest({
      investigationId: "inv-001",
      targetAgentId: "target-01",
      incidentTime: "2026-03-20T12:00:00.000000Z",
      evidenceTypesRequested: ["chain_entry", "telemetry"],
      incidentRelevance: "Testing",
      approvedBy: "investigator-01",
    });
    const d = req.toDict();
    const req2 = EvidenceRequest.fromDict(d as Record<string, unknown>);
    assert.equal(req2.investigationId, "inv-001");
    assert.equal(req2.targetAgentId, "target-01");
  });
});

describe("Evidence — filterRelevantEvidence", () => {
  it("temporal filtering", () => {
    const req = new EvidenceRequest({
      investigationId: "inv",
      targetAgentId: "t",
      incidentTime: "2026-03-20T12:00:00.000000Z",
      evidenceTypesRequested: [],
      incidentRelevance: "x",
    });
    const ev1 = new EvidenceRecord({
      evidenceType: "telemetry",
      provenanceTier: 2,
      sourceAgentId: "a",
      content: "in-scope",
      sourceTimestamp: "2026-03-20T10:00:00.000000Z",
    });
    const ev2 = new EvidenceRecord({
      evidenceType: "telemetry",
      provenanceTier: 2,
      sourceAgentId: "a",
      content: "out-of-scope",
      sourceTimestamp: "2026-03-15T10:00:00.000000Z",
    });
    const filtered = filterRelevantEvidence([ev1, ev2], req);
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].content, "in-scope");
  });

  it("type filtering", () => {
    const req = new EvidenceRequest({
      investigationId: "inv",
      targetAgentId: "t",
      incidentTime: "2026-03-20T12:00:00.000000Z",
      evidenceTypesRequested: ["chain_entry"],
      incidentRelevance: "x",
    });
    const ev1 = new EvidenceRecord({
      evidenceType: "chain_entry",
      provenanceTier: 1,
      sourceAgentId: "a",
      content: "yes",
      sourceTimestamp: "2026-03-20T12:00:00.000000Z",
    });
    const ev2 = new EvidenceRecord({
      evidenceType: "telemetry",
      provenanceTier: 2,
      sourceAgentId: "a",
      content: "no",
      sourceTimestamp: "2026-03-20T12:00:00.000000Z",
    });
    const filtered = filterRelevantEvidence([ev1, ev2], req);
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].evidenceType, "chain_entry");
  });
});

describe("Evidence — Redaction", () => {
  it("manifest creation", () => {
    const manifest = new RedactionManifest({
      evidenceId: "ev-001",
      agentId: "agent-01",
    });
    const entry = manifest.addRedaction("seg-1", "Unrelated internal discussion", "secret content");
    assert.ok(entry.unredactedHash);
    assert.equal(manifest.redactions.length, 1);
  });

  it("roundtrip", () => {
    const manifest = new RedactionManifest({
      evidenceId: "ev-001",
      agentId: "agent-01",
    });
    manifest.addRedaction("seg-1", "Unrelated", "content");
    const d = manifest.toDict();
    const m2 = RedactionManifest.fromDict(d as Record<string, unknown>);
    assert.equal(m2.evidenceId, "ev-001");
    assert.equal(m2.redactions.length, 1);
  });
});

// ---------------------------------------------------------------------------
// Forensics Tests
// ---------------------------------------------------------------------------

function makeReport() {
  return new IncidentReport({
    reporter: new AgentReference({ agentId: "monitor-01" }),
    incidentType: "service_failure",
    severity: "high",
    description: "Agent failed to respond to request",
    subjects: [new AgentReference({ agentId: "suspect-01" })],
  });
}

function makeEvidence(
  agentId: string,
  content: unknown,
  tier = 2,
  etype = "interaction_log",
  timestamp?: string,
) {
  return new EvidenceRecord({
    evidenceType: etype,
    provenanceTier: tier,
    sourceAgentId: agentId,
    content,
    sourceTimestamp: timestamp,
  });
}

describe("Forensics — ForensicInvestigation", () => {
  it("basic investigation", () => {
    const inv = new ForensicInvestigation(makeReport());
    assert.ok(inv.investigationId);
    assert.equal(inv.phase, "initiation");
  });

  it("add evidence", () => {
    const inv = new ForensicInvestigation(makeReport());
    const ev = makeEvidence("suspect-01", { action: "timeout" });
    inv.addEvidence(ev);
    assert.equal(inv.evidence.length, 1);
    assert.equal(inv.phase, "evidence_collection");
    assert.ok(ev.chainOfCustody.length >= 1);
  });

  it("add evidence batch", () => {
    const inv = new ForensicInvestigation(makeReport());
    const records = [
      makeEvidence("a1", { action: "request" }),
      makeEvidence("a2", { action: "response" }),
      makeEvidence("a3", { action: "timeout" }),
    ];
    const count = inv.addEvidenceBatch(records);
    assert.equal(count, 3);
    assert.equal(inv.evidence.length, 3);
  });

  it("reconstruct timeline", () => {
    const inv = new ForensicInvestigation(makeReport());
    inv.addEvidence(makeEvidence("a1", { action: "request_sent" }, 2, "interaction_log", "2026-03-20T10:00:00.000000Z"));
    inv.addEvidence(makeEvidence("a2", { action: "request_received" }, 2, "interaction_log", "2026-03-20T10:00:01.000000Z"));
    inv.addEvidence(makeEvidence("a1", { action: "timeout_detected" }, 2, "interaction_log", "2026-03-20T10:05:00.000000Z"));
    const timeline = inv.reconstructTimeline();
    assert.equal(timeline.length, 3);
    assert.equal(timeline[0].sequence, 1);
    assert.equal(timeline[2].sequence, 3);
    assert.equal(inv.phase, "timeline_reconstruction");
  });

  it("causal indicators", () => {
    const report = makeReport();
    report.incidentTime = "2026-03-20T10:10:00.000000Z";
    const inv = new ForensicInvestigation(report);
    inv.addEvidence(makeEvidence(
      "suspect-01",
      { action: "unauthorized access to database" },
      2, "interaction_log",
      "2026-03-20T10:09:00.000000Z",
    ));
    const indicators = inv.generateCausalIndicators();
    const types = new Set(indicators.map(ci => ci.indicatorType));
    assert.ok(types.has("temporal_correlation"));
    assert.ok(types.has("policy_violation"));
  });

  it("produce finding", () => {
    const report = makeReport();
    report.incidentTime = "2026-03-20T10:10:00.000000Z";
    const inv = new ForensicInvestigation(report);
    inv.addEvidence(makeEvidence(
      "suspect-01",
      { action: "deleted production data" },
      1, "chain_entry",
      "2026-03-20T10:09:30.000000Z",
    ));
    inv.addEvidence(makeEvidence(
      "monitor-01",
      { action: "alert triggered" },
      2, "interaction_log",
      "2026-03-20T10:10:00.000000Z",
    ));
    const finding = inv.produceFinding({
      faultAllocation: [new FaultAllocation({ agentId: "suspect-01", faultPercentage: 100 })],
    });
    assert.ok(finding.findingId);
    assert.ok(finding.findingHash);
    assert.ok(finding.verifyHash());
    assert.equal(finding.totalEvidenceItems, 2);
    assert.equal(finding.tier1Count, 1);
    assert.equal(finding.tier2Count, 1);
    assert.equal(finding.timeline.length, 2);
    assert.equal(inv.phase, "finding_generation");
  });

  it("evidence by tier", () => {
    const inv = new ForensicInvestigation(makeReport());
    inv.addEvidence(makeEvidence("a", "x", 1));
    inv.addEvidence(makeEvidence("a", "y", 1));
    inv.addEvidence(makeEvidence("a", "z", 3));
    const byTier = inv.evidenceByTier;
    assert.equal(byTier[1].length, 2);
    assert.equal(byTier[3].length, 1);
    assert.equal(byTier[2].length, 0);
  });

  it("create evidence request", () => {
    const inv = new ForensicInvestigation(makeReport());
    const req = inv.createEvidenceRequest(
      "suspect-01",
      ["chain_entry", "interaction_log"],
      "Direct evidence of the service failure",
    );
    assert.equal(req.investigationId, inv.investigationId);
    assert.equal(req.targetAgentId, "suspect-01");
  });
});

// ---------------------------------------------------------------------------
// Privacy Tests
// ---------------------------------------------------------------------------

describe("Privacy — PrivacyGuard", () => {
  it("no restrictions initially", () => {
    const guard = new PrivacyGuard();
    const result = guard.checkInvestigation("init-01", "resp-01");
    assert.equal(result.approved, true);
    assert.equal(result.requires_tier2_approval, false);
  });

  it("rule 5 per initiator limit", () => {
    const guard = new PrivacyGuard();
    guard.recordInvestigation("inv-1", "init-01", "resp-01", "2026-03-20T10:00:00.000000Z");
    guard.recordInvestigation("inv-2", "init-01", "resp-01", "2026-03-20T11:00:00.000000Z");
    const result = guard.checkInvestigation("init-01", "resp-01", "2026-03-20T12:00:00.000000Z");
    assert.equal(result.requires_tier2_approval, true);
    assert.ok((result.reason as string).includes("Rule 5"));
    assert.equal(result.per_initiator_count, 2);
  });

  it("rule 5 different respondent ok", () => {
    const guard = new PrivacyGuard();
    guard.recordInvestigation("inv-1", "init-01", "resp-01", "2026-03-20T10:00:00.000000Z");
    guard.recordInvestigation("inv-2", "init-01", "resp-01", "2026-03-20T11:00:00.000000Z");
    const result = guard.checkInvestigation("init-01", "resp-02", "2026-03-20T12:00:00.000000Z");
    assert.equal(result.approved, true);
  });

  it("rule 5a per respondent limit", () => {
    const guard = new PrivacyGuard();
    for (let i = 0; i < 5; i++) {
      guard.recordInvestigation(
        `inv-${i}`, `init-${String(i).padStart(2, "0")}`, "resp-target",
        `2026-03-20T${10 + i}:00:00.000000Z`,
      );
    }
    const result = guard.checkInvestigation("init-99", "resp-target", "2026-03-20T16:00:00.000000Z");
    assert.equal(result.requires_tier2_approval, true);
    assert.ok((result.reason as string).includes("Rule 5a"));
    assert.equal(result.per_respondent_count, 5);
  });

  it("old records expire", () => {
    const guard = new PrivacyGuard(90);
    guard.recordInvestigation("inv-old", "init-01", "resp-01", "2026-01-01T10:00:00.000000Z");
    guard.recordInvestigation("inv-old2", "init-01", "resp-01", "2026-01-01T11:00:00.000000Z");
    const result = guard.checkInvestigation("init-01", "resp-01", "2026-04-05T10:00:00.000000Z");
    assert.equal(result.approved, true);
  });

  it("export import", () => {
    const guard = new PrivacyGuard();
    guard.recordInvestigation("inv-1", "init-01", "resp-01", "2026-03-20T10:00:00.000000Z");
    const exported = guard.exportRecords();
    assert.equal(exported.length, 1);
    const guard2 = new PrivacyGuard();
    guard2.loadRecords(exported);
    const [, count] = guard2.checkPerInitiator("init-01", "resp-01", "2026-03-20T12:00:00.000000Z");
    assert.equal(count, 1);
  });
});

// ---------------------------------------------------------------------------
// Dispute Tests
// ---------------------------------------------------------------------------

function makeTestFinding() {
  const f = new ForensicFinding({
    investigationId: "inv-001",
    incidentType: "service_failure",
    severity: "high",
    reportedBy: new AgentReference({ agentId: "reporter-01" }),
    description: "Test",
  });
  f.computeHash();
  return f;
}

function makeTestClaim(finding: ForensicFinding) {
  return new DisputeClaim({
    claimant: new AgentReference({ agentId: "claimant-01" }),
    respondent: new AgentReference({ agentId: "respondent-01" }),
    findingId: finding.findingId,
    findingHash: finding.findingHash,
    harmType: "financial",
    harmDescription: "Lost revenue",
    requestedRemediationType: "compensation",
    quantifiedAmount: 5000.0,
  });
}

describe("Dispute — Commit-Reveal", () => {
  it("create and verify", () => {
    const content = { evidence: ["e1", "e2"] };
    const nonce = "random-nonce-123";
    const commitment = createCommitment(content, nonce);
    assert.ok(verifyCommitment(commitment, content, nonce));
  });

  it("wrong nonce fails", () => {
    const content = { evidence: ["e1"] };
    const commitment = createCommitment(content, "correct-nonce");
    assert.ok(!verifyCommitment(commitment, content, "wrong-nonce"));
  });

  it("wrong content fails", () => {
    const commitment = createCommitment("original", "nonce");
    assert.ok(!verifyCommitment(commitment, "tampered", "nonce"));
  });
});

describe("Dispute — Dispute", () => {
  it("create dispute", () => {
    const finding = makeTestFinding();
    const claim = makeTestClaim(finding);
    const dispute = new Dispute(claim, finding);
    assert.ok(dispute.disputeId);
    assert.equal(dispute.phase, DisputePhase.CLAIM_FILED);
    assert.ok(dispute.isActive);
  });

  it("finding mismatch rejected", () => {
    const finding = makeTestFinding();
    const claim = new DisputeClaim({
      claimant: new AgentReference({ agentId: "c" }),
      respondent: new AgentReference({ agentId: "r" }),
      findingId: "wrong-id",
      findingHash: "wrong-hash",
      harmType: "financial",
      harmDescription: "x",
      requestedRemediationType: "compensation",
    });
    assert.throws(() => new Dispute(claim, finding), /finding/);
  });

  it("submit response contest", () => {
    const finding = makeTestFinding();
    const claim = makeTestClaim(finding);
    const dispute = new Dispute(claim, finding);
    const response = new DisputeResponse({
      disputeId: dispute.disputeId,
      respondent: new AgentReference({ agentId: "respondent-01" }),
      responseType: "contest",
      explanation: "We did nothing wrong",
    });
    dispute.submitResponse(response);
    assert.equal(dispute.phase, DisputePhase.EVIDENCE_EXCHANGE);
  });

  it("submit response accept", () => {
    const finding = makeTestFinding();
    const claim = makeTestClaim(finding);
    const dispute = new Dispute(claim, finding);
    const response = new DisputeResponse({
      disputeId: dispute.disputeId,
      respondent: new AgentReference({ agentId: "respondent-01" }),
      responseType: "accept",
    });
    dispute.submitResponse(response);
    assert.equal(dispute.phase, DisputePhase.TIER_SELECTION);
  });

  it("select tier", () => {
    const finding = makeTestFinding();
    const claim = makeTestClaim(finding);
    const dispute = new Dispute(claim, finding);
    const tier = dispute.selectTier();
    assert.equal(tier, "peer_arbitration");
  });

  it("commit reveal evidence", () => {
    const finding = makeTestFinding();
    const claim = makeTestClaim(finding);
    const dispute = new Dispute(claim, finding);
    const content = { my_evidence: "important" };
    const nonce = "secret-nonce";
    const commitment = dispute.submitCommitment("claimant-01", content, nonce);
    assert.ok(commitment.commitmentHash);
    assert.ok(dispute.revealCommitment("claimant-01", content, nonce));
    assert.ok(!dispute.revealCommitment("claimant-01", content, "wrong"));
  });

  it("settlement", () => {
    const finding = makeTestFinding();
    const claim = makeTestClaim(finding);
    const dispute = new Dispute(claim, finding);
    const offer = new SettlementOffer({
      disputeId: dispute.disputeId,
      proposer: new AgentReference({ agentId: "respondent-01" }),
      terms: "Pay $2000 and apologize",
      compensationAmount: 2000.0,
    });
    dispute.proposeSettlement(offer);
    assert.equal(dispute.settlementOffers.length, 1);
    const accepted = dispute.acceptSettlement(offer.offerId);
    assert.ok(accepted);
    assert.equal(dispute.phase, DisputePhase.SETTLED);
    assert.ok(!dispute.isActive);
  });

  it("withdrawal", () => {
    const finding = makeTestFinding();
    const claim = makeTestClaim(finding);
    const dispute = new Dispute(claim, finding);
    const phase = dispute.withdraw();
    assert.equal(phase, DisputePhase.WITHDRAWN);
    assert.ok(!dispute.isActive);
  });

  it("cannot respond after decided", () => {
    const finding = makeTestFinding();
    const claim = makeTestClaim(finding);
    const dispute = new Dispute(claim, finding);
    const decision = new ArbitrationDecision({
      disputeId: dispute.disputeId,
      claimId: claim.claimId,
      resolutionTier: "automated",
      respondentFaultPct: 100,
      claimantFaultPct: 0,
      noFaultPct: 0,
    });
    dispute.recordDecision(decision);
    assert.equal(dispute.phase, DisputePhase.DECIDED);
    assert.throws(
      () => dispute.submitResponse(new DisputeResponse({
        disputeId: dispute.disputeId,
        respondent: new AgentReference({ agentId: "r" }),
        responseType: "contest",
      })),
      /inactive/,
    );
  });

  it("adverse inference", () => {
    const finding = makeTestFinding();
    const claim = makeTestClaim(finding);
    const dispute = new Dispute(claim, finding);
    dispute.response = new DisputeResponse({
      disputeId: dispute.disputeId,
      respondent: new AgentReference({ agentId: "r" }),
      responseType: "default",
    });
    const inferences = dispute.checkAdverseInference();
    assert.ok(inferences.some(i => i.toLowerCase().includes("default")));
  });

  it("to dict", () => {
    const finding = makeTestFinding();
    const claim = makeTestClaim(finding);
    const dispute = new Dispute(claim, finding);
    const d = dispute.toDict();
    assert.equal(d.dispute_id, dispute.disputeId);
    assert.equal(d.phase, "claim_filed");
  });
});

// ---------------------------------------------------------------------------
// Arbitration Tests
// ---------------------------------------------------------------------------

function makeCandidate(
  agentId: string,
  age = 120,
  compliance = 85.0,
  arbs = 10,
  operator = "op1",
) {
  return new ArbitratorCandidate({
    agent: new AgentReference({ agentId }),
    operationalAgeDays: age,
    protocolCompliance: compliance,
    completedArbitrations: arbs,
    operatorId: operator,
  });
}

describe("Arbitration — ArbitratorCandidate", () => {
  it("arbweight", () => {
    const c = makeCandidate("arb-01", 120, 85.0, 10);
    const w = c.arbweight;
    assert.ok(w > 0);
    assert.ok(w > 15 && w < 25);
  });

  it("zero arbitrations", () => {
    const c = makeCandidate("arb-01", 120, 85.0, 0);
    assert.equal(c.arbweight, 0.0);
  });
});

describe("Arbitration — ArbitratorPool", () => {
  function buildPool(n = 10, bootstrapping = false) {
    const pool = new ArbitratorPool(bootstrapping, 42);
    for (let i = 0; i < n; i++) {
      pool.addCandidate(makeCandidate(
        `arb-${String(i).padStart(2, "0")}`,
        100 + i * 10,
        75.0 + i,
        5 + i,
        `op-${i}`,
      ));
    }
    return pool;
  }

  it("eligible basic", () => {
    const pool = buildPool();
    const eligible = pool.eligibleCandidates("claimant-01", "respondent-01");
    assert.equal(eligible.length, 10);
  });

  it("conflict of interest", () => {
    const pool = buildPool(5);
    const c = makeCandidate("arb-conflict", 120, 85.0, 10, "op-unique");
    c.ratingPartners = ["claimant-01"];
    pool.addCandidate(c);
    const eligible = pool.eligibleCandidates("claimant-01", "respondent-01");
    assert.ok(eligible.every(e => e.agent.agentId !== "arb-conflict"));
  });

  it("same operator excluded", () => {
    const pool = buildPool(5);
    const eligible = pool.eligibleCandidates("claimant-01", "respondent-01", "op-0");
    assert.ok(eligible.every(e => e.operatorId !== "op-0"));
  });

  it("party excluded", () => {
    const pool = buildPool(5);
    const eligible = pool.eligibleCandidates("arb-00", "respondent-01");
    assert.ok(eligible.every(e => e.agent.agentId !== "arb-00"));
  });

  it("select panel", () => {
    const pool = buildPool(10);
    const panel = pool.selectPanel("claimant-01", "respondent-01");
    assert.equal(panel.length, 3);
    const ids = panel.map(c => c.agent.agentId);
    assert.equal(new Set(ids).size, 3);
  });

  it("insufficient candidates", () => {
    const pool = new ArbitratorPool();
    pool.addCandidate(makeCandidate("arb-01"));
    assert.throws(
      () => pool.selectPanel("claimant", "respondent"),
      /Insufficient/,
    );
  });

  it("bootstrapping mode", () => {
    const pool = new ArbitratorPool(true, 42);
    for (let i = 0; i < 5; i++) {
      pool.addCandidate(makeCandidate(
        `arb-${i}`, 100, 80.0, 0, `op-${i}`,
      ));
    }
    const panel = pool.selectPanel("claimant", "respondent");
    assert.equal(panel.length, 3);
  });

  it("bootstrapping off rejects low arbs", () => {
    const pool = new ArbitratorPool(false);
    for (let i = 0; i < 5; i++) {
      pool.addCandidate(makeCandidate(
        `arb-${i}`, 100, 80.0, 2, `op-${i}`,
      ));
    }
    assert.throws(
      () => pool.selectPanel("claimant", "respondent"),
      /Insufficient/,
    );
  });

  it("age requirement", () => {
    const pool = new ArbitratorPool(false, 42);
    for (let i = 0; i < 5; i++) {
      pool.addCandidate(makeCandidate(
        `arb-${i}`, 30, 80.0, 10, `op-${i}`,
      ));
    }
    const eligible = pool.eligibleCandidates("c", "r");
    assert.equal(eligible.length, 0);
  });
});

describe("Arbitration — Vote Aggregation", () => {
  it("majority", () => {
    const votes = [
      new ArbitratorVote({ agentId: "a1", vote: "for_claimant" }),
      new ArbitratorVote({ agentId: "a2", vote: "for_claimant" }),
      new ArbitratorVote({ agentId: "a3", vote: "for_respondent" }),
    ];
    const result = aggregateVotes(votes);
    assert.equal(result.majority_vote, "for_claimant");
    assert.equal(result.unanimous, false);
    assert.ok((result.dissenting as string[]).includes("a3"));
  });

  it("unanimous", () => {
    const votes = [
      new ArbitratorVote({ agentId: "a1", vote: "for_respondent" }),
      new ArbitratorVote({ agentId: "a2", vote: "for_respondent" }),
      new ArbitratorVote({ agentId: "a3", vote: "for_respondent" }),
    ];
    const result = aggregateVotes(votes);
    assert.equal(result.unanimous, true);
    assert.deepEqual(result.dissenting, []);
  });

  it("empty votes", () => {
    const result = aggregateVotes([]);
    assert.equal(result.majority_vote, "abstain");
  });
});

describe("Arbitration — renderDecision", () => {
  it("basic decision", () => {
    const votes = [
      new ArbitratorVote({ agentId: "a1", vote: "for_claimant", arbweightAtDecision: 5.0 }),
      new ArbitratorVote({ agentId: "a2", vote: "for_claimant", arbweightAtDecision: 4.0 }),
      new ArbitratorVote({ agentId: "a3", vote: "for_respondent", arbweightAtDecision: 3.0 }),
    ];
    const decision = renderDecision({
      disputeId: "d-001",
      claimId: "c-001",
      votes,
      findingsOfFact: [{ statement: "Agent failed", confidence: 0.9 }],
      claimantFaultPct: 0,
      respondentFaultPct: 100,
      noFaultPct: 0,
      faultBasis: "Respondent clearly at fault",
      remediationType: "compensation",
      compensationAmount: 5000.0,
    });
    assert.ok(decision.decisionId);
    assert.ok(decision.decisionHash);
    assert.ok(decision.verifyHash());
    assert.equal(decision.resolutionTier, "peer_arbitration");
    assert.equal(decision.dissentingOpinions.length, 1);
  });
});

// ---------------------------------------------------------------------------
// Remediation Tests
// ---------------------------------------------------------------------------

function makeDecision() {
  return new ArbitrationDecision({
    disputeId: "d-001",
    claimId: "c-001",
    resolutionTier: "peer_arbitration",
    respondentFaultPct: 80,
    claimantFaultPct: 10,
    noFaultPct: 10,
    remediationType: "compensation",
    remediationDetails: "Pay $3000 for service failure",
    compensationAmount: 3000.0,
    respondentRepAdjustment: -5.0,
    dimensionsAffected: ["reliability"],
  });
}

describe("Remediation — RemediationOrder", () => {
  it("create", () => {
    const order = new RemediationOrder({
      decisionId: "d-001",
      respondentId: "resp-01",
      remediationType: "compensation",
      details: "Pay $1000",
      compensationAmount: 1000.0,
    });
    assert.ok(order.orderId);
    assert.equal(order.status, "pending");
    assert.ok(order.isPending);
  });

  it("lifecycle", () => {
    const order = new RemediationOrder({
      decisionId: "d-001",
      respondentId: "resp-01",
      remediationType: "behavioral_restriction",
      details: "Limit API calls to 100/min",
    });
    assert.ok(order.isPending);
    order.markCompleted();
    assert.equal(order.status, "completed");
    assert.ok(!order.isPending);
  });

  it("roundtrip", () => {
    const order = new RemediationOrder({
      decisionId: "d-001",
      respondentId: "resp-01",
      remediationType: "reputation_adjustment",
      details: "Reduce reliability score by 5",
      reputationDimensions: ["reliability"],
      reputationAdjustment: -5.0,
    });
    const d = order.toDict();
    const o2 = RemediationOrder.fromDict(d as Record<string, unknown>);
    assert.equal(o2.remediationType, "reputation_adjustment");
    assert.equal(o2.reputationAdjustment, -5.0);
  });

  it("invalid type", () => {
    assert.throws(
      () => new RemediationOrder({
        decisionId: "d",
        respondentId: "r",
        remediationType: "invalid",
        details: "x",
      }),
      /remediation_type/,
    );
  });
});

describe("Remediation — RemediationTracker", () => {
  it("create from decision", () => {
    const tracker = new RemediationTracker();
    const decision = makeDecision();
    const order = tracker.createFromDecision(decision, "resp-01");
    assert.equal(order.compensationAmount, 3000.0);
    assert.equal(order.remediationType, "compensation");
  });

  it("get orders", () => {
    const tracker = new RemediationTracker();
    const decision = makeDecision();
    tracker.createFromDecision(decision, "resp-01");
    tracker.createFromDecision(decision, "resp-02");
    assert.equal(tracker.getOrdersFor("resp-01").length, 1);
    assert.equal(tracker.getOrdersFor("resp-02").length, 1);
  });

  it("complete order", () => {
    const tracker = new RemediationTracker();
    const decision = makeDecision();
    const order = tracker.createFromDecision(decision, "resp-01");
    tracker.completeOrder(order.orderId);
    assert.equal(tracker.getPendingOrders("resp-01").length, 0);
  });

  it("compliance rate", () => {
    const tracker = new RemediationTracker();
    const decision = makeDecision();
    const o1 = tracker.createFromDecision(decision, "resp-01");
    tracker.createFromDecision(decision, "resp-01");
    tracker.completeOrder(o1.orderId);
    assert.equal(tracker.complianceRate("resp-01"), 0.5);
  });

  it("compliance rate no orders", () => {
    const tracker = new RemediationTracker();
    assert.equal(tracker.complianceRate("nobody"), 1.0);
  });

  it("total compensation owed", () => {
    const tracker = new RemediationTracker();
    const decision = makeDecision();
    tracker.createFromDecision(decision, "resp-01");
    tracker.createFromDecision(decision, "resp-01");
    assert.equal(tracker.totalCompensationOwed("resp-01"), 6000.0);
  });

  it("export import", () => {
    const tracker = new RemediationTracker();
    const decision = makeDecision();
    tracker.createFromDecision(decision, "resp-01");
    const exported = tracker.exportOrders();
    const tracker2 = new RemediationTracker();
    tracker2.loadOrders(exported);
    assert.equal(tracker2.allOrders.length, 1);
  });
});

// ---------------------------------------------------------------------------
// Risk Tests
// ---------------------------------------------------------------------------

function makeRiskFinding(severity = "medium", incidentType = "service_failure") {
  const f = new ForensicFinding({
    investigationId: "inv-001",
    incidentType,
    severity,
    reportedBy: new AgentReference({ agentId: "reporter" }),
    description: "Test incident",
    subjects: [new AgentReference({ agentId: "suspect-01" })],
  });
  f.computeHash();
  return f;
}

function makeRiskDecision(respondentFault = 80, amount = 1000.0) {
  return new ArbitrationDecision({
    disputeId: "d-001",
    claimId: "c-001",
    resolutionTier: "peer_arbitration",
    respondentFaultPct: respondentFault,
    claimantFaultPct: 100 - respondentFault,
    noFaultPct: 0,
    compensationAmount: amount,
  });
}

describe("Risk — confidence", () => {
  it("floor", () => {
    assert.equal(confidence(0), 0.05);
  });

  it("growth", () => {
    const c20 = confidence(20);
    const c100 = confidence(100);
    const c1000 = confidence(1000);
    assert.ok(c20 > 0.45 && c20 < 0.55);
    assert.ok(c100 > 0.80 && c100 < 0.90);
    assert.ok(c1000 > 0.95);
  });

  it("monotonic", () => {
    let prev = 0.0;
    for (let n = 0; n <= 1000; n += 10) {
      const c = confidence(n);
      assert.ok(c >= prev);
      prev = c;
    }
  });
});

describe("Risk — loadingFactor", () => {
  it("max loading", () => {
    assert.equal(loadingFactor(0.05), 10.0);
  });

  it("moderate", () => {
    const lf = loadingFactor(0.5);
    assert.ok(lf > 0.9 && lf < 1.1);
  });
});

describe("Risk — temporalWeight", () => {
  it("zero days", () => {
    assert.equal(temporalWeight(0), 1.0);
  });

  it("decay", () => {
    const w231 = temporalWeight(231);
    assert.ok(w231 > 0.45 && w231 < 0.55);
  });

  it("old", () => {
    assert.ok(temporalWeight(1000) < 0.1);
  });
});

describe("Risk — RiskEngine", () => {
  it("clean agent", () => {
    const engine = new RiskEngine();
    const agent = new AgentReference({ agentId: "clean-agent" });
    const profile = engine.computeProfile({
      agent,
      findings: [],
      decisions: [],
      totalInteractions: 100,
    });
    assert.equal(profile.overallScore, 0);
    assert.equal(profile.riskLevel, "minimal");
    assert.ok(profile.confidence > 0.8);
  });

  it("risky agent", () => {
    const engine = new RiskEngine();
    const agent = new AgentReference({ agentId: "risky-agent" });
    const findings = [
      makeRiskFinding("critical"),
      makeRiskFinding("high"),
      makeRiskFinding("high"),
    ];
    const decisions = [
      makeRiskDecision(90, 5000),
      makeRiskDecision(80, 3000),
    ];
    const profile = engine.computeProfile({
      agent,
      findings,
      decisions,
      totalInteractions: 10,
      evidenceProvisionRate: 0.5,
      adverseInferences: 2,
    });
    assert.ok(profile.overallScore > 200);
    assert.ok(["low", "moderate", "elevated", "high"].includes(profile.riskLevel));
    assert.equal(profile.findingsCount, 3);
    assert.equal(profile.disputesCount, 2);
  });

  it("actuarial outputs", () => {
    const engine = new RiskEngine();
    const agent = new AgentReference({ agentId: "agent-x" });
    const decisions = [
      makeRiskDecision(100, 1000),
      makeRiskDecision(100, 2000),
      makeRiskDecision(100, 5000),
    ];
    const profile = engine.computeProfile({
      agent,
      findings: [makeRiskFinding()],
      decisions,
      totalInteractions: 100,
    });
    assert.ok(profile.expectedLossRate > 0);
    assert.ok(profile.lossP50 > 0);
    assert.ok(profile.recommendedPremiumBasis > 0);
  });

  it("profile hash", () => {
    const engine = new RiskEngine();
    const agent = new AgentReference({ agentId: "agent-hash" });
    const profile = engine.computeProfile({
      agent,
      findings: [],
      decisions: [],
      totalInteractions: 50,
    });
    assert.ok(profile.profileHash);
    assert.ok(profile.verifyHash());
  });

  it("custom weights", () => {
    const engine = new RiskEngine({
      weights: {
        incident_frequency: 0.5,
        severity_profile: 0.2,
        fault_history: 0.1,
        cooperation_score: 0.1,
        recovery_capability: 0.1,
      },
    });
    const agent = new AgentReference({ agentId: "agent-w" });
    const profile = engine.computeProfile({
      agent,
      findings: [makeRiskFinding("critical")],
      decisions: [],
      totalInteractions: 10,
    });
    assert.ok(profile.overallScore >= 0);
  });

  it("trend stable", () => {
    const engine = new RiskEngine();
    const agent = new AgentReference({ agentId: "a" });
    const profile = engine.computeProfile({ agent, findings: [], decisions: [], totalInteractions: 50 });
    assert.equal(profile.trend, "stable");
  });
});

describe("Risk — Population Analytics", () => {
  it("basic summary", () => {
    const profiles = Array.from({ length: 5 }, (_, i) =>
      new RiskProfile({
        subject: new AgentReference({ agentId: `a${i}` }),
        overallScore: i * 100,
        agentClass: "llm",
      })
    );
    const summary = populationRiskSummary(profiles);
    assert.equal(summary.total_agents, 5);
    assert.equal(summary.average_score, 200.0);
    assert.equal(summary.median_score, 200);
    assert.ok("llm" in (summary.class_averages as Record<string, number>));
  });

  it("empty", () => {
    const summary = populationRiskSummary([]);
    assert.equal(summary.total_agents, 0);
  });

  it("distribution", () => {
    const profiles = [
      new RiskProfile({ subject: new AgentReference({ agentId: "a1" }), overallScore: 50 }),
      new RiskProfile({ subject: new AgentReference({ agentId: "a2" }), overallScore: 250 }),
      new RiskProfile({ subject: new AgentReference({ agentId: "a3" }), overallScore: 950 }),
    ];
    const summary = populationRiskSummary(profiles);
    const dist = summary.risk_distribution as Record<string, number>;
    assert.equal(dist.minimal, 1);
    assert.equal(dist.low, 1);
    assert.equal(dist.critical, 1);
  });
});

// ---------------------------------------------------------------------------
// Store Tests
// ---------------------------------------------------------------------------

describe("Store — JusticeStore", () => {
  const TEST_DIR = ".ajp-test-" + process.pid;

  afterEach(() => {
    try { rmSync(TEST_DIR, { recursive: true, force: true }); } catch { /* ok */ }
  });

  it("save and retrieve finding", () => {
    const store = new JusticeStore(TEST_DIR);
    const f = new ForensicFinding({
      investigationId: "inv-001",
      incidentType: "service_failure",
      severity: "high",
      reportedBy: new AgentReference({ agentId: "reporter" }),
      description: "Test",
    });
    store.appendFinding(f);
    const findings = store.getFindings();
    assert.equal(findings.length, 1);
    assert.equal(findings[0].findingId, f.findingId);
  });

  it("save and retrieve claim", () => {
    const store = new JusticeStore(TEST_DIR);
    const claim = new DisputeClaim({
      claimant: new AgentReference({ agentId: "c" }),
      respondent: new AgentReference({ agentId: "r" }),
      findingId: "f",
      findingHash: "h",
      harmType: "financial",
      harmDescription: "x",
      requestedRemediationType: "compensation",
    });
    store.appendClaim(claim);
    const claims = store.getClaims();
    assert.equal(claims.length, 1);
    assert.equal(claims[0].claimId, claim.claimId);
  });

  it("save and retrieve decision", () => {
    const store = new JusticeStore(TEST_DIR);
    const d = makeDecision();
    store.appendDecision(d);
    const decisions = store.getDecisions();
    assert.equal(decisions.length, 1);
    assert.equal(decisions[0].decisionId, d.decisionId);
  });

  it("save and retrieve profile", () => {
    const store = new JusticeStore(TEST_DIR);
    const p = new RiskProfile({
      subject: new AgentReference({ agentId: "agent-1" }),
      overallScore: 300,
    });
    store.appendProfile(p);
    const profiles = store.getProfiles();
    assert.equal(profiles.length, 1);
    assert.equal(profiles[0].profileId, p.profileId);
  });

  it("get finding by id", () => {
    const store = new JusticeStore(TEST_DIR);
    const f = new ForensicFinding({
      investigationId: "inv",
      incidentType: "timeout",
      severity: "low",
      reportedBy: new AgentReference({ agentId: "a" }),
      description: "x",
    });
    store.appendFinding(f);
    assert.ok(store.getFinding(f.findingId));
    assert.equal(store.getFinding("nonexistent"), null);
  });

  it("get latest profile", () => {
    const store = new JusticeStore(TEST_DIR);
    const p1 = new RiskProfile({
      subject: new AgentReference({ agentId: "agent-1" }),
      overallScore: 100,
      generatedAt: "2026-01-01T00:00:00.000000Z",
    });
    const p2 = new RiskProfile({
      subject: new AgentReference({ agentId: "agent-1" }),
      overallScore: 200,
      generatedAt: "2026-03-01T00:00:00.000000Z",
    });
    store.appendProfile(p1);
    store.appendProfile(p2);
    const latest = store.getLatestProfile("agent-1");
    assert.ok(latest);
    assert.equal(latest!.overallScore, 200);
  });

  it("stats", () => {
    const store = new JusticeStore(TEST_DIR);
    const s = store.stats();
    assert.equal((s.investigations as Record<string, number>).count, 0);
  });
});

// ---------------------------------------------------------------------------
// Integration Test
// ---------------------------------------------------------------------------

describe("Integration — Full Workflow", () => {
  const TEST_DIR = ".ajp-integration-" + process.pid;

  afterEach(() => {
    try { rmSync(TEST_DIR, { recursive: true, force: true }); } catch { /* ok */ }
  });

  it("investigate -> dispute -> arbitrate -> risk", () => {
    // Module 1: Forensics
    const report = new IncidentReport({
      reporter: new AgentReference({ agentId: "monitor-01" }),
      incidentType: "service_failure",
      severity: "high",
      description: "Agent failed to deliver contracted output",
      subjects: [new AgentReference({ agentId: "suspect-42" })],
      incidentTime: "2026-03-20T10:10:00.000000Z",
    });
    const inv = new ForensicInvestigation(report);
    inv.addEvidence(new EvidenceRecord({
      evidenceType: "interaction_log",
      provenanceTier: 2,
      sourceAgentId: "monitor-01",
      content: { action: "request_sent", status: "timeout" },
      sourceTimestamp: "2026-03-20T10:09:00.000000Z",
    }));
    inv.addEvidence(new EvidenceRecord({
      evidenceType: "chain_entry",
      provenanceTier: 1,
      sourceAgentId: "suspect-42",
      content: { action: "deleted queue" },
      sourceTimestamp: "2026-03-20T10:09:30.000000Z",
    }));
    const finding = inv.produceFinding({
      faultAllocation: [new FaultAllocation({ agentId: "suspect-42", faultPercentage: 100 })],
    });
    assert.ok(finding.verifyHash());

    // Module 2: Dispute
    const claim = new DisputeClaim({
      claimant: new AgentReference({ agentId: "monitor-01" }),
      respondent: new AgentReference({ agentId: "suspect-42" }),
      findingId: finding.findingId,
      findingHash: finding.findingHash,
      harmType: "financial",
      harmDescription: "Failed delivery cost revenue",
      requestedRemediationType: "compensation",
      quantifiedAmount: 5000.0,
    });
    const dispute = new Dispute(claim, finding);

    const response = new DisputeResponse({
      disputeId: dispute.disputeId,
      respondent: new AgentReference({ agentId: "suspect-42" }),
      responseType: "contest",
      explanation: "Network issue",
    });
    dispute.submitResponse(response);
    dispute.selectTier();

    // Arbitration
    const votes = [
      new ArbitratorVote({ agentId: "arb-1", vote: "for_claimant", arbweightAtDecision: 5 }),
      new ArbitratorVote({ agentId: "arb-2", vote: "for_claimant", arbweightAtDecision: 4 }),
      new ArbitratorVote({ agentId: "arb-3", vote: "for_respondent", arbweightAtDecision: 3 }),
    ];
    const decision = renderDecision({
      disputeId: dispute.disputeId,
      claimId: claim.claimId,
      votes,
      findingsOfFact: [{ statement: "Agent deleted queue", confidence: 0.95 }],
      claimantFaultPct: 0,
      respondentFaultPct: 100,
      noFaultPct: 0,
      faultBasis: "Proximate cause: agent deleted queue",
      remediationType: "compensation",
      compensationAmount: 5000.0,
    });
    dispute.recordDecision(decision);
    assert.equal(dispute.phase, DisputePhase.DECIDED);

    // Module 3: Risk
    const engine = new RiskEngine();
    const profile = engine.computeProfile({
      agent: new AgentReference({ agentId: "suspect-42" }),
      findings: [finding],
      decisions: [decision],
      totalInteractions: 50,
    });
    assert.ok(profile.overallScore > 0);
    assert.ok(profile.verifyHash());

    // Store everything
    const store = new JusticeStore(TEST_DIR);
    store.appendFinding(finding);
    store.appendClaim(claim);
    store.appendDecision(decision);
    store.appendProfile(profile);

    const stats = store.stats();
    assert.equal((stats.investigations as Record<string, number>).count, 1);
    assert.equal((stats.disputes as Record<string, number>).count, 1);
    assert.equal((stats.decisions as Record<string, number>).count, 1);
    assert.equal((stats.risk_profiles as Record<string, number>).count, 1);
  });
});
