import { parseIso } from "./evidence";
import {
  AgentReference,
  ArbitrationDecision,
  DEFAULT_RISK_WEIGHTS,
  ForensicFinding,
  RiskProfile,
  riskLevelForScore,
  nowIso,
} from "./schema";

export const DEFAULT_DECAY_LAMBDA = 0.003;
export const DEFAULT_ROLLING_WINDOW_DAYS = 365;

export function temporalWeight(daysSince: number, decayLambda = DEFAULT_DECAY_LAMBDA): number {
  return Math.exp(-decayLambda * Math.max(0, daysSince));
}

export function confidence(totalInteractions: number): number {
  return Math.max(0.05, 1.0 - 1.0 / (1.0 + 0.05 * totalInteractions));
}

export function loadingFactor(conf: number): number {
  return 0.5 / Math.max(conf, 0.05);
}

function clamp(value: number, lo = 0.0, hi = 1000.0): number {
  return Math.round(Math.max(lo, Math.min(hi, value)));
}

// ---------------------------------------------------------------------------
// RiskEngine
// ---------------------------------------------------------------------------

export class RiskEngine {
  weights: Record<string, number>;
  decayLambda: number;
  rollingWindowDays: number;

  constructor(opts?: {
    weights?: Record<string, number>;
    decayLambda?: number;
    rollingWindowDays?: number;
  }) {
    this.weights = opts?.weights ?? { ...DEFAULT_RISK_WEIGHTS };
    this.decayLambda = opts?.decayLambda ?? DEFAULT_DECAY_LAMBDA;
    this.rollingWindowDays = opts?.rollingWindowDays ?? DEFAULT_ROLLING_WINDOW_DAYS;
  }

  private _filterByWindow(
    findings: ForensicFinding[],
    decisions: ArbitrationDecision[],
    referenceTime?: Date,
  ): [ForensicFinding[], ArbitrationDecision[]] {
    const ref = referenceTime ?? new Date();
    const cutoff = new Date(ref.getTime() - this.rollingWindowDays * 86400000);

    const filteredFindings: ForensicFinding[] = [];
    for (const f of findings) {
      try {
        const ts = parseIso(f.timestamp);
        if (ts >= cutoff) filteredFindings.push(f);
      } catch {
        filteredFindings.push(f);
      }
    }

    const filteredDecisions: ArbitrationDecision[] = [];
    for (const d of decisions) {
      try {
        const ts = parseIso(d.timestamp);
        if (ts >= cutoff) filteredDecisions.push(d);
      } catch {
        filteredDecisions.push(d);
      }
    }

    return [filteredFindings, filteredDecisions];
  }

  private _incidentFrequencyScore(
    findings: ForensicFinding[],
    totalInteractions: number,
  ): [number, number] {
    if (totalInteractions === 0) return [0, 0.0];
    const rate = (findings.length / totalInteractions) * 1000.0;
    const score = clamp(rate * 100);
    return [score, Math.round(rate * 10000) / 10000];
  }

  private _severityScore(
    findings: ForensicFinding[],
  ): [number, Record<string, number>] {
    const severityWeights: Record<string, number> = {
      critical: 4, high: 3, medium: 2, low: 1,
    };
    const distribution: Record<string, number> = {
      critical: 0, high: 0, medium: 0, low: 0,
    };

    let totalWeight = 0.0;
    for (const f of findings) {
      distribution[f.severity] = (distribution[f.severity] ?? 0) + 1;
      totalWeight += severityWeights[f.severity] ?? 1;
    }

    if (!findings.length) return [0, distribution];

    const maxWeight = 4 * findings.length;
    const score = clamp((totalWeight / maxWeight) * 1000);
    return [score, distribution];
  }

  private _faultHistoryScore(
    _agentId: string,
    decisions: ArbitrationDecision[],
  ): [number, number, number, number] {
    let atFault = 0;
    let noFault = 0;
    const faultPcts: number[] = [];

    for (const d of decisions) {
      if (d.respondentFaultPct > 0) {
        atFault++;
        faultPcts.push(d.respondentFaultPct);
      } else {
        noFault++;
      }
    }

    const avgPct = faultPcts.length
      ? faultPcts.reduce((a, b) => a + b, 0) / faultPcts.length
      : 0.0;
    const total = atFault + noFault;
    if (total === 0) return [0, 0, 0.0, 0];

    const faultRate = atFault / total;
    const score = clamp((faultRate * avgPct / 100) * 1000);
    return [score, atFault, Math.round(avgPct * 100) / 100, noFault];
  }

  private _cooperationScore(
    evidenceProvisionRate = 1.0,
    responseRate = 1.0,
    adverseInferences = 0,
  ): number {
    const base = (evidenceProvisionRate + responseRate) / 2 * 1000;
    const penalty = adverseInferences * 100;
    return clamp(base - penalty);
  }

  private _recoveryScore(
    meanTimeToResolution = 0,
    remediationComplianceRate = 1.0,
  ): number {
    const complianceComponent = remediationComplianceRate * 600;
    let timeComponent: number;
    if (meanTimeToResolution <= 0) {
      timeComponent = 400.0;
    } else {
      const days = meanTimeToResolution / 86400;
      timeComponent = Math.max(0.0, 400.0 * (1.0 - days / 30.0));
    }
    return clamp(complianceComponent + timeComponent);
  }

  private _actuarialOutputs(
    _findings: ForensicFinding[],
    decisions: ArbitrationDecision[],
    totalInteractions: number,
    conf: number,
  ): Record<string, number> {
    const losses = decisions
      .filter(d => d.compensationAmount !== null && d.compensationAmount! > 0)
      .map(d => d.compensationAmount!);

    if (!losses.length || totalInteractions === 0) {
      return {
        expected_loss_rate: 0.0,
        loss_p50: 0.0,
        loss_p90: 0.0,
        loss_p99: 0.0,
        recommended_premium_basis: 0.0,
      };
    }

    const totalLoss = losses.reduce((a, b) => a + b, 0);
    const elr = totalLoss / totalInteractions;

    const sortedLosses = [...losses].sort((a, b) => a - b);
    const n = sortedLosses.length;

    function percentile(data: number[], p: number): number {
      const k = (n - 1) * p / 100;
      const f = Math.floor(k);
      const c = Math.ceil(k);
      if (f === c) return data[f];
      return data[f] * (c - k) + data[c] * (k - f);
    }

    const p50 = n > 0 ? percentile(sortedLosses, 50) : 0.0;
    const p90 = n > 0 ? percentile(sortedLosses, 90) : 0.0;
    const p99 = n > 0 ? percentile(sortedLosses, 99) : 0.0;

    const loading = loadingFactor(conf);
    const premium = elr * (1 + loading);

    return {
      expected_loss_rate: Math.round(elr * 1000000) / 1000000,
      loss_p50: Math.round(p50 * 100) / 100,
      loss_p90: Math.round(p90 * 100) / 100,
      loss_p99: Math.round(p99 * 100) / 100,
      recommended_premium_basis: Math.round(premium * 1000000) / 1000000,
    };
  }

  computeProfile(opts: {
    agent: AgentReference;
    findings: ForensicFinding[];
    decisions: ArbitrationDecision[];
    totalInteractions?: number;
    evidenceProvisionRate?: number;
    responseRate?: number;
    adverseInferences?: number;
    meanTimeToResolution?: number;
    remediationComplianceRate?: number;
    agentClass?: string;
  }): RiskProfile {
    const totalInteractions = opts.totalInteractions ?? 0;
    const evidenceProvisionRate = opts.evidenceProvisionRate ?? 1.0;
    const responseRate = opts.responseRate ?? 1.0;
    const adverseInferences = opts.adverseInferences ?? 0;
    const meanTimeToResolution = opts.meanTimeToResolution ?? 0;
    const remediationComplianceRate = opts.remediationComplianceRate ?? 1.0;

    const [filteredFindings, filteredDecisions] = this._filterByWindow(
      opts.findings, opts.decisions,
    );

    const conf = confidence(totalInteractions);

    const [freqScore, freqRate] = this._incidentFrequencyScore(
      filteredFindings, totalInteractions,
    );
    const [sevScore, sevDist] = this._severityScore(filteredFindings);
    const [faultScore, atFault, avgFault, noFault] = this._faultHistoryScore(
      opts.agent.agentId, filteredDecisions,
    );
    const coopScore = this._cooperationScore(
      evidenceProvisionRate, responseRate, adverseInferences,
    );
    const recScore = this._recoveryScore(
      meanTimeToResolution, remediationComplianceRate,
    );

    const w = this.weights;
    const overall =
      w.incident_frequency * freqScore +
      w.severity_profile * sevScore +
      w.fault_history * faultScore +
      w.cooperation_score * (1000 - coopScore) +
      w.recovery_capability * (1000 - recScore);
    const overallScore = clamp(overall);

    const actuarial = this._actuarialOutputs(
      filteredFindings, filteredDecisions, totalInteractions, conf,
    );

    const riskFactors: Record<string, string>[] = [];
    if (freqScore > 500) {
      riskFactors.push({
        factor: "High incident frequency",
        severity: "high",
        evidence: `${filteredFindings.length} incidents in window`,
      });
    }
    if (faultScore > 500) {
      riskFactors.push({
        factor: "Poor fault history",
        severity: "high",
        evidence: `${atFault} disputes at fault, avg ${avgFault}%`,
      });
    }
    if (coopScore < 500) {
      riskFactors.push({
        factor: "Low cooperation in investigations",
        severity: "medium",
        evidence: `${adverseInferences} adverse inferences`,
      });
    }

    const trend = this._computeTrend(filteredFindings);
    const now = nowIso();

    const profile = new RiskProfile({
      subject: opts.agent,
      overallScore,
      confidence: Math.round(conf * 10000) / 10000,
      trend,
      incidentFrequencyScore: freqScore,
      incidentsPer1000: freqRate,
      severityScore: sevScore,
      severityDistribution: sevDist,
      faultHistoryScore: faultScore,
      disputesAtFault: atFault,
      averageFaultPct: avgFault,
      disputesNoFault: noFault,
      cooperationScore: coopScore,
      evidenceProvisionRate,
      responseRate,
      adverseInferences,
      recoveryScore: recScore,
      meanTimeToResolution,
      remediationComplianceRate,
      riskFactors,
      agentClass: opts.agentClass ?? "",
      expectedLossRate: actuarial.expected_loss_rate,
      lossP50: actuarial.loss_p50,
      lossP90: actuarial.loss_p90,
      lossP99: actuarial.loss_p99,
      recommendedPremiumBasis: actuarial.recommended_premium_basis,
      dataWindowStart: new Date(
        Date.now() - this.rollingWindowDays * 86400000
      ).toISOString().replace(/(\.\d{3})Z$/, "$1000Z"),
      dataWindowEnd: now,
      findingsCount: filteredFindings.length,
      disputesCount: filteredDecisions.length,
      generatedAt: now,
    });
    profile.computeHash();
    return profile;
  }

  private _computeTrend(findings: ForensicFinding[]): string {
    if (findings.length < 2) return "stable";
    const mid = Math.floor(findings.length / 2);
    const firstHalf = findings.slice(0, mid);
    const secondHalf = findings.slice(mid);
    if (secondHalf.length > firstHalf.length * 1.5) return "degrading";
    if (secondHalf.length < firstHalf.length * 0.5) return "improving";
    return "stable";
  }
}

// ---------------------------------------------------------------------------
// Population-Level Analytics (Section 7.5)
// ---------------------------------------------------------------------------

export function populationRiskSummary(
  profiles: RiskProfile[],
): Record<string, unknown> {
  if (!profiles.length) {
    return {
      total_agents: 0,
      risk_distribution: {},
      average_score: 0,
      median_score: 0,
    };
  }

  const scores = profiles.map(p => p.overallScore);
  const distribution: Record<string, number> = {};
  for (const p of profiles) {
    const level = p.riskLevel;
    distribution[level] = (distribution[level] ?? 0) + 1;
  }

  const classScores: Record<string, number[]> = {};
  for (const p of profiles) {
    const cls = p.agentClass || "unclassified";
    if (!classScores[cls]) classScores[cls] = [];
    classScores[cls].push(p.overallScore);
  }

  const classAverages: Record<string, number> = {};
  for (const [cls, s] of Object.entries(classScores)) {
    const avg = s.reduce((a, b) => a + b, 0) / s.length;
    classAverages[cls] = Math.round(avg * 10) / 10;
  }

  const sorted = [...scores].sort((a, b) => a - b);
  const mean = Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10;
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 0
    ? Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10
    : sorted[mid];

  return {
    total_agents: profiles.length,
    risk_distribution: distribution,
    average_score: mean,
    median_score: median,
    min_score: Math.min(...scores),
    max_score: Math.max(...scores),
    class_averages: classAverages,
  };
}
