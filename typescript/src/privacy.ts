import { parseIso } from "./evidence";

export const PER_INITIATOR_LIMIT = 2;
export const PER_RESPONDENT_LIMIT = 5;
export const TRACKING_WINDOW_DAYS = 90;

export interface InvestigationRecordOpts {
  investigationId: string;
  initiatorId: string;
  respondentId: string;
  timestamp: string;
}

export class InvestigationRecord {
  investigationId: string;
  initiatorId: string;
  respondentId: string;
  timestamp: string;

  constructor(opts: InvestigationRecordOpts) {
    this.investigationId = opts.investigationId;
    this.initiatorId = opts.initiatorId;
    this.respondentId = opts.respondentId;
    this.timestamp = opts.timestamp;
  }

  toDict(): Record<string, unknown> {
    return {
      investigation_id: this.investigationId,
      initiator_id: this.initiatorId,
      respondent_id: this.respondentId,
      timestamp: this.timestamp,
    };
  }

  static fromDict(d: Record<string, unknown>): InvestigationRecord {
    return new InvestigationRecord({
      investigationId: d.investigation_id as string,
      initiatorId: d.initiator_id as string,
      respondentId: d.respondent_id as string,
      timestamp: d.timestamp as string,
    });
  }
}

export class PrivacyGuard {
  windowDays: number;
  private _records: InvestigationRecord[] = [];

  constructor(windowDays: number = TRACKING_WINDOW_DAYS) {
    this.windowDays = windowDays;
  }

  recordInvestigation(
    investigationId: string,
    initiatorId: string,
    respondentId: string,
    timestamp?: string,
  ): void {
    if (!timestamp) {
      timestamp = new Date().toISOString().replace(/(\.\d{3})Z$/, "$1000Z");
    }
    this._records.push(new InvestigationRecord({
      investigationId,
      initiatorId,
      respondentId,
      timestamp,
    }));
  }

  private _recentRecords(referenceTime?: string): InvestigationRecord[] {
    const refDt = referenceTime ? parseIso(referenceTime) : new Date();
    const cutoff = new Date(refDt.getTime() - this.windowDays * 86400000);
    return this._records.filter(r => parseIso(r.timestamp) >= cutoff);
  }

  checkPerInitiator(
    initiatorId: string,
    respondentId: string,
    referenceTime?: string,
  ): [boolean, number] {
    const recent = this._recentRecords(referenceTime);
    const count = recent.filter(
      r => r.initiatorId === initiatorId && r.respondentId === respondentId
    ).length;
    return [count >= PER_INITIATOR_LIMIT, count];
  }

  checkPerRespondent(
    respondentId: string,
    referenceTime?: string,
  ): [boolean, number] {
    const recent = this._recentRecords(referenceTime);
    const count = recent.filter(r => r.respondentId === respondentId).length;
    return [count >= PER_RESPONDENT_LIMIT, count];
  }

  checkInvestigation(
    initiatorId: string,
    respondentId: string,
    referenceTime?: string,
  ): Record<string, unknown> {
    const [initBlocked, initCount] = this.checkPerInitiator(
      initiatorId, respondentId, referenceTime
    );
    const [respBlocked, respCount] = this.checkPerRespondent(
      respondentId, referenceTime
    );

    const reasons: string[] = [];
    if (initBlocked) {
      reasons.push(
        `Rule 5: Initiator ${initiatorId} has filed ${initCount} investigations ` +
        `against ${respondentId} in the last ${this.windowDays} days ` +
        `(limit: ${PER_INITIATOR_LIMIT})`
      );
    }
    if (respBlocked) {
      reasons.push(
        `Rule 5a: Respondent ${respondentId} has been targeted by ${respCount} ` +
        `investigations in the last ${this.windowDays} days ` +
        `(limit: ${PER_RESPONDENT_LIMIT})`
      );
    }

    const requiresApproval = initBlocked || respBlocked;
    return {
      approved: !requiresApproval,
      requires_tier2_approval: requiresApproval,
      reason: reasons.length > 0 ? reasons.join("; ") : "No restrictions",
      per_initiator_count: initCount,
      per_respondent_count: respCount,
    };
  }

  loadRecords(records: Record<string, unknown>[]): void {
    this._records = records.map(r => InvestigationRecord.fromDict(r));
  }

  exportRecords(): Record<string, unknown>[] {
    return this._records.map(r => r.toDict());
  }
}
