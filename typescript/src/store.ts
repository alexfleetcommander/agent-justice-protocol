import * as fs from "node:fs";
import * as path from "node:path";
import {
  ArbitrationDecision,
  DisputeClaim,
  ForensicFinding,
  RiskProfile,
} from "./schema";

export class JusticeStore {
  directory: string;

  constructor(directory = ".ajp") {
    this.directory = directory;
    fs.mkdirSync(this.directory, { recursive: true });
  }

  private _filePath(recordType: string): string {
    return path.join(this.directory, `${recordType}.jsonl`);
  }

  private _append(recordType: string, data: Record<string, unknown>): void {
    const line = JSON.stringify(data);
    fs.appendFileSync(this._filePath(recordType), line + "\n", "utf-8");
  }

  private _readAll<T>(
    recordType: string,
    fromDict: (d: Record<string, unknown>) => T,
  ): T[] {
    const fp = this._filePath(recordType);
    if (!fs.existsSync(fp)) return [];
    const records: T[] = [];
    const content = fs.readFileSync(fp, "utf-8");
    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const d = JSON.parse(trimmed);
        records.push(fromDict(d));
      } catch {
        continue;
      }
    }
    return records;
  }

  // -- Investigations (ForensicFinding) --

  appendFinding(finding: ForensicFinding): string {
    if (!finding.findingHash) finding.computeHash();
    this._append("investigations", finding.toDict());
    return finding.findingId;
  }

  getFindings(): ForensicFinding[] {
    return this._readAll("investigations", ForensicFinding.fromDict);
  }

  getFinding(findingId: string): ForensicFinding | null {
    for (const f of this.getFindings()) {
      if (f.findingId === findingId) return f;
    }
    return null;
  }

  getFindingsFor(agentId: string): ForensicFinding[] {
    return this.getFindings().filter(f =>
      f.subjects.some(s => s.agentId === agentId)
    );
  }

  // -- Disputes (DisputeClaim) --

  appendClaim(claim: DisputeClaim): string {
    if (!claim.claimHash) claim.computeHash();
    this._append("disputes", claim.toDict());
    return claim.claimId;
  }

  getClaims(): DisputeClaim[] {
    return this._readAll("disputes", DisputeClaim.fromDict);
  }

  getClaim(claimId: string): DisputeClaim | null {
    for (const c of this.getClaims()) {
      if (c.claimId === claimId) return c;
    }
    return null;
  }

  getClaimsAgainst(agentId: string): DisputeClaim[] {
    return this.getClaims().filter(c => c.respondent.agentId === agentId);
  }

  getClaimsBy(agentId: string): DisputeClaim[] {
    return this.getClaims().filter(c => c.claimant.agentId === agentId);
  }

  // -- Decisions (ArbitrationDecision) --

  appendDecision(decision: ArbitrationDecision): string {
    if (!decision.decisionHash) decision.computeHash();
    this._append("decisions", decision.toDict());
    return decision.decisionId;
  }

  getDecisions(): ArbitrationDecision[] {
    return this._readAll("decisions", ArbitrationDecision.fromDict);
  }

  getDecision(decisionId: string): ArbitrationDecision | null {
    for (const d of this.getDecisions()) {
      if (d.decisionId === decisionId) return d;
    }
    return null;
  }

  getDecisionsForDispute(disputeId: string): ArbitrationDecision[] {
    return this.getDecisions().filter(d => d.disputeId === disputeId);
  }

  // -- Risk Profiles --

  appendProfile(profile: RiskProfile): string {
    if (!profile.profileHash) profile.computeHash();
    this._append("risk_profiles", profile.toDict());
    return profile.profileId;
  }

  getProfiles(): RiskProfile[] {
    return this._readAll("risk_profiles", RiskProfile.fromDict);
  }

  getLatestProfile(agentId: string): RiskProfile | null {
    const profiles = this.getProfiles().filter(
      p => p.subject.agentId === agentId,
    );
    if (!profiles.length) return null;
    return profiles.reduce((latest, p) =>
      p.generatedAt > latest.generatedAt ? p : latest
    );
  }

  // -- Statistics --

  stats(): Record<string, unknown> {
    const findings = this.getFindings();
    const claims = this.getClaims();
    const decisions = this.getDecisions();
    const profiles = this.getProfiles();

    const fileSize = (name: string): number => {
      const fp = this._filePath(name);
      try {
        return fs.statSync(fp).size;
      } catch {
        return 0;
      }
    };

    return {
      directory: this.directory,
      investigations: {
        count: findings.length,
        file_size_bytes: fileSize("investigations"),
      },
      disputes: {
        count: claims.length,
        file_size_bytes: fileSize("disputes"),
      },
      decisions: {
        count: decisions.length,
        file_size_bytes: fileSize("decisions"),
      },
      risk_profiles: {
        count: profiles.length,
        file_size_bytes: fileSize("risk_profiles"),
      },
    };
  }
}
