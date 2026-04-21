import {
  EvidenceRecord,
  contentHash,
  hashDict,
  genId,
  nowIso,
} from "./schema";

export const MAX_WINDOW_HOURS = 7 * 24;
export const DEFAULT_WINDOW_HOURS = 24;

export function parseIso(ts: string): Date {
  const normalized = ts.replace("Z", "+00:00");
  const d = new Date(normalized);
  if (isNaN(d.getTime())) {
    throw new Error(`Invalid ISO timestamp: ${ts}`);
  }
  return d;
}

// ---------------------------------------------------------------------------
// EvidenceRequest (Section 5.7)
// ---------------------------------------------------------------------------

export interface EvidenceRequestOpts {
  investigationId: string;
  targetAgentId: string;
  incidentTime: string;
  evidenceTypesRequested: string[];
  incidentRelevance: string;
  approvedBy?: string;
  windowHours?: number;
  justification?: string;
  requestId?: string;
  requestHash?: string;
}

export class EvidenceRequest {
  investigationId: string;
  targetAgentId: string;
  incidentTime: string;
  evidenceTypesRequested: string[];
  incidentRelevance: string;
  approvedBy: string;
  windowHours: number;
  justification: string;
  requestId: string;
  requestHash: string;

  constructor(opts: EvidenceRequestOpts) {
    this.investigationId = opts.investigationId;
    this.targetAgentId = opts.targetAgentId;
    this.incidentTime = opts.incidentTime;
    this.evidenceTypesRequested = opts.evidenceTypesRequested;
    this.incidentRelevance = opts.incidentRelevance;
    this.approvedBy = opts.approvedBy ?? "";
    this.windowHours = opts.windowHours ?? DEFAULT_WINDOW_HOURS;
    this.justification = opts.justification ?? "";
    this.requestId = opts.requestId || genId();
    this.requestHash = opts.requestHash ?? "";

    if (this.windowHours > MAX_WINDOW_HOURS) {
      throw new Error(
        `Evidence request window cannot exceed ${MAX_WINDOW_HOURS} hours (+/- 7 days). Got ${this.windowHours} hours.`
      );
    }
    if (this.windowHours > DEFAULT_WINDOW_HOURS && !this.justification) {
      throw new Error(
        `Extended evidence windows (>${DEFAULT_WINDOW_HOURS} hours) require justification (Section 5.7, Rule 1).`
      );
    }
  }

  get timeWindowStart(): string {
    const incidentDt = parseIso(this.incidentTime);
    const start = new Date(incidentDt.getTime() - this.windowHours * 3600000);
    return start.toISOString().replace(/(\.\d{3})Z$/, "$1000Z");
  }

  get timeWindowEnd(): string {
    const incidentDt = parseIso(this.incidentTime);
    const end = new Date(incidentDt.getTime() + this.windowHours * 3600000);
    return end.toISOString().replace(/(\.\d{3})Z$/, "$1000Z");
  }

  computeHash(): string {
    const d = this.toDict();
    const er = d.evidence_request as Record<string, unknown>;
    delete er.request_hash;
    this.requestHash = hashDict(d as Record<string, unknown>);
    return this.requestHash;
  }

  isWithinScope(evidenceTimestamp: string): boolean {
    const evDt = parseIso(evidenceTimestamp);
    const start = parseIso(this.timeWindowStart);
    const end = parseIso(this.timeWindowEnd);
    return evDt >= start && evDt <= end;
  }

  toDict(): Record<string, unknown> {
    const d: Record<string, unknown> = {
      evidence_request: {
        request_id: this.requestId,
        investigation_id: this.investigationId,
        target_agent: this.targetAgentId,
        time_window: {
          start: this.timeWindowStart,
          end: this.timeWindowEnd,
          justification: this.justification,
        },
        evidence_types_requested: this.evidenceTypesRequested,
        incident_relevance: this.incidentRelevance,
        approved_by: this.approvedBy,
      },
    };
    if (this.requestHash) {
      (d.evidence_request as Record<string, unknown>).request_hash = this.requestHash;
    }
    return d;
  }

  static fromDict(d: Record<string, unknown>): EvidenceRequest {
    const er = ((d.evidence_request ?? d) as Record<string, unknown>);
    const tw = (er.time_window ?? {}) as Record<string, unknown>;
    const startStr = tw.start as string ?? "";
    const endStr = tw.end as string ?? "";
    let windowHours = DEFAULT_WINDOW_HOURS;
    if (startStr && endStr) {
      try {
        const startDt = parseIso(startStr);
        const endDt = parseIso(endStr);
        const totalHours = (endDt.getTime() - startDt.getTime()) / 3600000;
        windowHours = Math.floor(totalHours / 2);
      } catch { /* use default */ }
    }
    let incidentTime = "";
    if (startStr && endStr) {
      try {
        const startDt = parseIso(startStr);
        const endDt = parseIso(endStr);
        const mid = new Date(startDt.getTime() + (endDt.getTime() - startDt.getTime()) / 2);
        incidentTime = mid.toISOString().replace(/(\.\d{3})Z$/, "$1000Z");
      } catch { /* leave empty */ }
    }
    return new EvidenceRequest({
      requestId: (er.request_id as string) ?? "",
      investigationId: (er.investigation_id as string) ?? "",
      targetAgentId: (er.target_agent as string) ?? "",
      incidentTime,
      evidenceTypesRequested: (er.evidence_types_requested as string[]) ?? [],
      incidentRelevance: (er.incident_relevance as string) ?? "",
      approvedBy: (er.approved_by as string) ?? "",
      windowHours,
      justification: (tw.justification as string) ?? "",
      requestHash: (er.request_hash as string) ?? "",
    });
  }
}

// ---------------------------------------------------------------------------
// Relevance filter (Rule 3)
// ---------------------------------------------------------------------------

export function filterRelevantEvidence(
  evidence: EvidenceRecord[],
  request: EvidenceRequest,
): EvidenceRecord[] {
  const filtered: EvidenceRecord[] = [];
  for (const item of evidence) {
    if (!request.isWithinScope(item.sourceTimestamp)) continue;
    if (
      request.evidenceTypesRequested.length > 0 &&
      !request.evidenceTypesRequested.includes(item.evidenceType)
    ) {
      continue;
    }
    filtered.push(item);
  }
  return filtered;
}

// ---------------------------------------------------------------------------
// Redaction (Rule 4)
// ---------------------------------------------------------------------------

export interface RedactionEntryOpts {
  segmentId: string;
  justification: string;
  unredactedHash: string;
}

export class RedactionEntry {
  segmentId: string;
  justification: string;
  unredactedHash: string;

  constructor(opts: RedactionEntryOpts) {
    this.segmentId = opts.segmentId;
    this.justification = opts.justification;
    this.unredactedHash = opts.unredactedHash;
  }

  toDict(): Record<string, unknown> {
    return {
      segment_id: this.segmentId,
      justification: this.justification,
      unredacted_hash: this.unredactedHash,
    };
  }

  static fromDict(d: Record<string, unknown>): RedactionEntry {
    return new RedactionEntry({
      segmentId: d.segment_id as string,
      justification: d.justification as string,
      unredactedHash: d.unredacted_hash as string,
    });
  }
}

export interface RedactionManifestOpts {
  evidenceId: string;
  agentId: string;
  redactions?: RedactionEntry[];
  manifestId?: string;
  timestamp?: string;
}

export class RedactionManifest {
  evidenceId: string;
  agentId: string;
  redactions: RedactionEntry[];
  manifestId: string;
  timestamp: string;

  constructor(opts: RedactionManifestOpts) {
    this.evidenceId = opts.evidenceId;
    this.agentId = opts.agentId;
    this.redactions = opts.redactions ?? [];
    this.manifestId = opts.manifestId || genId();
    this.timestamp = opts.timestamp || nowIso();
  }

  addRedaction(
    segmentId: string,
    justification: string,
    originalContent: unknown,
  ): RedactionEntry {
    const entry = new RedactionEntry({
      segmentId,
      justification,
      unredactedHash: contentHash(originalContent),
    });
    this.redactions.push(entry);
    return entry;
  }

  toDict(): Record<string, unknown> {
    return {
      manifest_id: this.manifestId,
      evidence_id: this.evidenceId,
      agent_id: this.agentId,
      timestamp: this.timestamp,
      redactions: this.redactions.map(r => r.toDict()),
    };
  }

  static fromDict(d: Record<string, unknown>): RedactionManifest {
    return new RedactionManifest({
      manifestId: (d.manifest_id as string) ?? "",
      evidenceId: d.evidence_id as string,
      agentId: d.agent_id as string,
      timestamp: (d.timestamp as string) ?? "",
      redactions: ((d.redactions ?? []) as Record<string, unknown>[]).map(r =>
        RedactionEntry.fromDict(r)
      ),
    });
  }
}
