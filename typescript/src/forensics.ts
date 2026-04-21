import { EvidenceRequest, filterRelevantEvidence, parseIso } from "./evidence";
import { PrivacyGuard } from "./privacy";
import {
  AgentReference,
  CausalIndicator,
  CustodyEntry,
  EvidenceRecord,
  FaultAllocation,
  ForensicFinding,
  TimelineEvent,
  genId,
  nowIso,
} from "./schema";

export const PHASES = [
  "initiation", "evidence_collection", "timeline_reconstruction",
  "causal_assessment", "finding_generation",
] as const;

export interface IncidentReportOpts {
  reporter: AgentReference;
  incidentType: string;
  severity: string;
  description: string;
  incidentTime?: string;
  subjects?: AgentReference[];
  incidentId?: string;
}

export class IncidentReport {
  reporter: AgentReference;
  incidentType: string;
  severity: string;
  description: string;
  incidentTime: string;
  subjects: AgentReference[];
  incidentId: string;

  constructor(opts: IncidentReportOpts) {
    this.reporter = opts.reporter;
    this.incidentType = opts.incidentType;
    this.severity = opts.severity;
    this.description = opts.description;
    this.incidentTime = opts.incidentTime || nowIso();
    this.subjects = opts.subjects ?? [];
    this.incidentId = opts.incidentId || genId();
  }
}

export class ForensicInvestigation {
  investigationId: string;
  report: IncidentReport;
  phase: string;
  evidence: EvidenceRecord[];
  timeline: TimelineEvent[];
  causalIndicators: CausalIndicator[];
  privacyGuard: PrivacyGuard | null;
  private _initiatedAt: string;

  constructor(report: IncidentReport, privacyGuard?: PrivacyGuard) {
    this.investigationId = genId();
    this.report = report;
    this.phase = "initiation";
    this.evidence = [];
    this.timeline = [];
    this.causalIndicators = [];
    this.privacyGuard = privacyGuard ?? null;
    this._initiatedAt = nowIso();
  }

  get evidenceByTier(): Record<number, EvidenceRecord[]> {
    const result: Record<number, EvidenceRecord[]> = { 1: [], 2: [], 3: [], 4: [] };
    for (const e of this.evidence) {
      result[e.provenanceTier].push(e);
    }
    return result;
  }

  addEvidence(evidence: EvidenceRecord, collectedBy?: string): EvidenceRecord {
    evidence.chainOfCustody.push(new CustodyEntry({
      custodian: collectedBy || "forensics_engine",
      received: nowIso(),
      action: "collected",
      integrityHash: evidence.contentHash,
    }));
    this.evidence.push(evidence);
    this.phase = "evidence_collection";
    return evidence;
  }

  addEvidenceBatch(records: EvidenceRecord[], collectedBy?: string): number {
    for (const r of records) {
      this.addEvidence(r, collectedBy);
    }
    return records.length;
  }

  createEvidenceRequest(
    targetAgentId: string,
    evidenceTypes: string[],
    relevance: string,
    approvedBy?: string,
    windowHours?: number,
    justification?: string,
  ): EvidenceRequest {
    return new EvidenceRequest({
      investigationId: this.investigationId,
      targetAgentId,
      incidentTime: this.report.incidentTime,
      evidenceTypesRequested: evidenceTypes,
      incidentRelevance: relevance,
      approvedBy: approvedBy ?? "",
      windowHours: windowHours ?? 24,
      justification: justification ?? "",
    });
  }

  filterEvidence(request: EvidenceRequest): EvidenceRecord[] {
    return filterRelevantEvidence(this.evidence, request);
  }

  reconstructTimeline(): TimelineEvent[] {
    const sorted = [...this.evidence].sort(
      (a, b) => a.sourceTimestamp.localeCompare(b.sourceTimestamp)
    );

    this.timeline = [];
    for (let i = 0; i < sorted.length; i++) {
      const ev = sorted[i];
      const action = extractAction(ev);
      this.timeline.push(new TimelineEvent({
        sequence: i + 1,
        timestamp: ev.sourceTimestamp,
        agentId: ev.sourceAgentId,
        action,
        evidenceIds: [ev.evidenceId],
        confidence: ev.weight,
      }));
    }

    this._flagTimelineGaps();
    this.phase = "timeline_reconstruction";
    return this.timeline;
  }

  private _flagTimelineGaps(): void {
    for (let i = 1; i < this.timeline.length; i++) {
      const prev = this.timeline[i - 1];
      const curr = this.timeline[i];
      try {
        const prevDt = parseIso(prev.timestamp);
        const currDt = parseIso(curr.timestamp);
        const gap = (currDt.getTime() - prevDt.getTime()) / 1000;
        if (gap > 3600) {
          const hours = gap / 3600;
          curr.notes = `GAP: ${hours.toFixed(1)}h since previous event`;
        }
      } catch { /* skip */ }
    }
  }

  generateCausalIndicators(): CausalIndicator[] {
    this.causalIndicators = [];
    if (!this.timeline.length) {
      this.reconstructTimeline();
    }

    this._flagTemporalCorrelations(this.report.incidentTime);
    this._flagPolicyViolations();
    this._flagBehavioralAnomalies();

    this.phase = "causal_assessment";
    return this.causalIndicators;
  }

  private _flagTemporalCorrelations(incidentTime: string): void {
    let incidentDt: Date;
    try {
      incidentDt = parseIso(incidentTime);
    } catch { return; }

    for (const event of this.timeline) {
      try {
        const eventDt = parseIso(event.timestamp);
        const secondsBefore = (incidentDt.getTime() - eventDt.getTime()) / 1000;
        if (secondsBefore > 0 && secondsBefore <= 3600) {
          const confidence = Math.min(1.0, 1.0 - secondsBefore / 3600);
          this.causalIndicators.push(new CausalIndicator({
            indicatorType: "temporal_correlation",
            description:
              `Action '${event.action}' by ${event.agentId} ` +
              `occurred ${Math.round(secondsBefore)}s before incident`,
            agentId: event.agentId,
            evidenceIds: event.evidenceIds,
            ruleMatchConfidence: Math.round(confidence * 1000) / 1000,
          }));
        }
      } catch { continue; }
    }
  }

  private _flagPolicyViolations(): void {
    const violationKeywords = [
      "unauthorized", "violation", "breach", "denied",
      "forbidden", "rejected", "error", "failed",
      "deleted", "destroyed", "corrupted",
    ];
    for (const ev of this.evidence) {
      const contentStr = ev.content != null
        ? (typeof ev.content === "object" ? JSON.stringify(ev.content) : String(ev.content)).toLowerCase()
        : "";
      for (const keyword of violationKeywords) {
        if (contentStr.includes(keyword)) {
          this.causalIndicators.push(new CausalIndicator({
            indicatorType: "policy_violation",
            description:
              `Evidence ${ev.evidenceId} from ${ev.sourceAgentId} ` +
              `contains policy-relevant keyword: '${keyword}'`,
            agentId: ev.sourceAgentId,
            evidenceIds: [ev.evidenceId],
            ruleMatchConfidence: 0.5,
          }));
          break;
        }
      }
    }
  }

  private _flagBehavioralAnomalies(): void {
    const agentCounts: Record<string, number> = {};
    for (const event of this.timeline) {
      agentCounts[event.agentId] = (agentCounts[event.agentId] ?? 0) + 1;
    }

    const counts = Object.values(agentCounts);
    if (!counts.length) return;

    const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
    for (const [agentId, count] of Object.entries(agentCounts)) {
      if (count > avg * 2 && count >= 3) {
        const evidenceIds: string[] = [];
        for (const event of this.timeline) {
          if (event.agentId === agentId) {
            evidenceIds.push(...event.evidenceIds);
          }
        }
        this.causalIndicators.push(new CausalIndicator({
          indicatorType: "behavioral_anomaly",
          description:
            `Agent ${agentId} has ${count} actions in the evidence ` +
            `window (average: ${avg.toFixed(1)}), indicating elevated activity`,
          agentId,
          evidenceIds,
          ruleMatchConfidence: Math.min(1.0, (count / avg - 1) / 2),
        }));
      }
    }
  }

  produceFinding(
    opts?: {
      faultAllocation?: FaultAllocation[];
      noFaultFactors?: string[];
      recommendations?: Record<string, string>[];
    },
  ): ForensicFinding {
    const faultAllocation = opts?.faultAllocation;
    const noFaultFactors = opts?.noFaultFactors;
    const recommendations = opts?.recommendations;
    if (!this.timeline.length) {
      this.reconstructTimeline();
    }
    if (!this.causalIndicators.length) {
      this.generateCausalIndicators();
    }

    const byTier = this.evidenceByTier;
    const indicatorEvidence = new Set<string>();
    for (const ci of this.causalIndicators) {
      for (const eid of ci.evidenceIds) {
        indicatorEvidence.add(eid);
      }
    }
    const keyIds = [
      ...byTier[1].map(e => e.evidenceId),
      ...indicatorEvidence,
    ];
    const uniqueKeyIds = [...new Map(keyIds.map(id => [id, id])).values()];

    const finding = new ForensicFinding({
      investigationId: this.investigationId,
      incidentId: this.report.incidentId,
      incidentType: this.report.incidentType,
      severity: this.report.severity,
      reportedBy: this.report.reporter,
      reportedAt: this.report.incidentTime,
      description: this.report.description,
      subjects: [...this.report.subjects],
      reporters: [this.report.reporter],
      timeline: [...this.timeline],
      causalIndicators: [...this.causalIndicators],
      faultAllocation: faultAllocation ?? [],
      noFaultFactors: noFaultFactors ?? [],
      totalEvidenceItems: this.evidence.length,
      tier1Count: byTier[1].length,
      tier2Count: byTier[2].length,
      tier3Count: byTier[3].length,
      tier4Count: byTier[4].length,
      keyEvidenceIds: uniqueKeyIds,
      recommendations: recommendations ?? [],
    });
    finding.computeHash();
    this.phase = "finding_generation";
    return finding;
  }
}

function extractAction(evidence: EvidenceRecord): string {
  const content = evidence.content;
  if (content !== null && typeof content === "object" && !Array.isArray(content)) {
    const obj = content as Record<string, unknown>;
    for (const key of ["action", "event_type", "type", "description", "message"]) {
      if (key in obj) return String(obj[key]);
    }
    return String(content).slice(0, 100);
  }
  if (typeof content === "string") return content.slice(0, 100);
  return `${evidence.evidenceType} evidence`;
}
