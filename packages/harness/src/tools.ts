import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { AuditEntry, Evidence } from "./types.ts";

// Mock MCP tool servers over the local corpus. Every call is written to an
// audit trail, mirroring the deck: tools are intent-token validated and
// audited in production; here the audit trail is the verifiable artifact.
//
// Retrieval is cross-language: Hindi and Hinglish terms are normalised to
// the same concept keys as their English counterparts, so a Hinglish
// question matches English sources.
const CONCEPTS: Record<string, string[]> = {
  recon: ["recon", "reconciliation", "रिकन", "रीकन"],
  fail: ["fail", "failed", "failure", "फेल", "रुक", "ruka", "रूक"],
  batch: ["batch", "बैच"],
  gateway: ["gateway", "गेटवे"],
  settlement: ["settlement", "सेटलमेंट"],
  night: ["night", "raat", "रात", "kal", "कल", "overnight", "2:14", "02:14"],
  why: ["why", "kyun", "क्यों", "क्यूं"],
  rerun: ["rerun", "runbook", "restart", "दोबारा"],
};

function conceptKeys(text: string): Set<string> {
  const t = text.toLowerCase();
  const keys = new Set<string>();
  for (const [k, words] of Object.entries(CONCEPTS)) {
    if (words.some((w) => t.includes(w))) keys.add(k);
  }
  return keys;
}

export class ToolBox {
  readonly audit: AuditEntry[] = [];
  private evidence = new Map<string, Evidence>();

  private readonly corpusDir: string;
  constructor(corpusDir: string) {
    this.corpusDir = corpusDir;
    this.indexCorpus();
  }

  private indexCorpus(): void {
    const tickets = JSON.parse(readFileSync(join(this.corpusDir, "tickets.json"), "utf8")) as Array<{
      id: string; title: string; summary: string; status: string;
    }>;
    for (const t of tickets) {
      this.evidence.set(t.id, {
        id: t.id, kind: "ticket", title: `${t.id}: ${t.title}`,
        uri: `ticketing://tickets/${t.id}`, snippet: t.summary, opened: false,
      });
    }
    for (const f of readdirSync(join(this.corpusDir, "logs"))) {
      const body = readFileSync(join(this.corpusDir, "logs", f), "utf8");
      const id = `log:${f}`;
      this.evidence.set(id, {
        id, kind: "log", title: `Service log ${f}`,
        uri: `logs://${f}`, snippet: body.split("\n").slice(0, 3).join(" | "), opened: false,
      });
    }
    for (const f of readdirSync(join(this.corpusDir, "wiki"))) {
      const body = readFileSync(join(this.corpusDir, "wiki", f), "utf8");
      const id = `wiki:${f}`;
      this.evidence.set(id, {
        id, kind: "wiki", title: body.split("\n")[0].replace(/^#\s*/, ""),
        uri: `wiki://${f}`, snippet: body.split("\n").slice(2, 4).join(" "), opened: false,
      });
    }
    try {
      for (const f of readdirSync(join(this.corpusDir, "keyframes"))) {
        const id = `keyframe:${f}`;
        this.evidence.set(id, {
          id, kind: "keyframe", title: `Screen recording frame ${f}`,
          uri: `video://keyframes/${f}`, snippet: `Keyframe ${f} from the recon failure screen recording`, opened: false,
        });
      }
    } catch { /* keyframes are optional until the video is built */ }
  }

  private record(tool: string, args: Record<string, string>, resultIds: string[]): void {
    this.audit.push({ ts: new Date().toISOString(), tool, args, resultIds });
  }

  search(query: string): Evidence[] {
    const q = conceptKeys(query);
    const scored = [...this.evidence.values()].map((e) => {
      const hay = `${e.id} ${e.title} ${e.snippet}`.toLowerCase();
      const eKeys = conceptKeys(hay);
      let score = 0;
      for (const k of q) if (eKeys.has(k) || hay.includes(k)) score += 1;
      for (const tok of query.toLowerCase().split(/[^a-z0-9:.-]+/i)) {
        if (tok.length > 2 && hay.includes(tok)) score += 1;
      }
      return { e, score };
    });
    const out = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).map((s) => s.e);
    this.record("search", { query }, out.map((e) => e.id));
    return out;
  }

  open(id: string): Evidence | null {
    const e = this.evidence.get(id);
    if (e) e.opened = true;
    this.record("open", { id }, e ? [id] : []);
    return e ?? null;
  }

  readFull(id: string): string | null {
    const e = this.evidence.get(id);
    if (!e) return null;
    e.opened = true;
    this.record("readFull", { id }, [id]);
    if (id.startsWith("log:")) return readFileSync(join(this.corpusDir, "logs", id.slice(4)), "utf8");
    if (id.startsWith("wiki:")) return readFileSync(join(this.corpusDir, "wiki", id.slice(5)), "utf8");
    return e.snippet;
  }

  // Consequential action. Only ever called by the orchestrator after the
  // spoken confirmation gate has passed.
  raiseFaultLog(params: Record<string, string>): string {
    const faultId = `FAULT-${Math.floor(1000 + Math.random() * 9000)}`;
    this.record("raiseFaultLog", params, [faultId]);
    return faultId;
  }

  openedEvidence(): Evidence[] {
    return [...this.evidence.values()].filter((e) => e.opened);
  }

  byId(id: string): Evidence | undefined {
    return this.evidence.get(id);
  }
}
