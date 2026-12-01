import { verifyCitations, StrikeCounter } from "./guardrails.ts";
import { CostMeter } from "./cost.ts";
import type { ToolBox } from "./tools.ts";
import type { CostSnapshot, ModelAdapter, ModelTurn } from "./types.ts";

export type OrchestratorState =
  | "LISTEN" | "RETRIEVE" | "GROUND" | "GUARDRAIL"
  | "CONFIRM" | "ACT" | "HANDOFF" | "DONE";

export interface TurnResult {
  state: OrchestratorState;
  answerText: string | null;
  citations: string[];
  regenerated: number;
  action: { summary: string; executed: boolean; resultId: string | null } | null;
  handoffSummary: string | null;
  cost: CostSnapshot;
}

// The miku state machine: listen -> retrieve -> ground -> guardrail gate ->
// confirm -> act -> report, with two-strike human handoff. The model
// proposes; the harness disposes. Speculative conversation state never
// executes anything: an ActionRequest only reaches ToolBox.raiseFaultLog
// after confirmAction() records a spoken confirmation.
export class Orchestrator {
  private strikes = new StrikeCounter(2);
  private confirmed = new Set<string>();
  private pendingActionId: string | null = null;

  private readonly model: ModelAdapter;
  private readonly tools: ToolBox;
  private readonly meterFactory: () => CostMeter;
  constructor(model: ModelAdapter, tools: ToolBox, meterFactory: () => CostMeter = () => new CostMeter()) {
    this.model = model;
    this.tools = tools;
    this.meterFactory = meterFactory;
  }

  confirmAction(actionId: string): void {
    this.confirmed.add(actionId);
  }

  private actionId(a: { kind: string; summary: string }): string {
    return `${a.kind}:${a.summary}`;
  }

  async handleUtterance(utterance: string): Promise<TurnResult> {
    const meter = this.meterFactory();
    // Rough token accounting until the Live API reports real usage:
    // about 4 characters per token for mixed Hindi and English text.
    meter.addInputTokens(Math.ceil(utterance.length / 4));
    const rejections: string[] = [];
    let regenerated = 0;

    // RETRIEVE: search, then open the top hits so the model can cite them.
    const hits = this.tools.search(utterance).slice(0, 5);
    for (const h of hits) this.tools.open(h.id);

    let turn: ModelTurn = await this.model.respond({
      utterance,
      evidenceOpened: this.tools.openedEvidence(),
      priorRejections: rejections,
      confirmedActionIds: [...this.confirmed],
    });
    meter.markFirstByte();

    // GROUND + GUARDRAIL gate.
    for (;;) {
      if (turn.answer) {
        const check = verifyCitations(turn.answer, this.tools.openedEvidence());
        if (check.ok) break;
        rejections.push(
          `citations not opened: ${[...check.unopened, ...check.unknown].join(", ")}`,
        );
        if (this.strikes.strike()) {
          return this.handoff(utterance, rejections, regenerated);
        }
        regenerated += 1;
        turn = await this.model.respond({
          utterance,
          evidenceOpened: this.tools.openedEvidence(),
          priorRejections: rejections,
          confirmedActionIds: [...this.confirmed],
        });
        continue;
      }
      break;
    }

    // CONFIRM + ACT: an action executes only with a recorded confirmation.
    let action: TurnResult["action"] = null;
    if (turn.action) {
      const id = this.actionId(turn.action);
      this.pendingActionId = id;
      if (this.confirmed.has(id)) {
        const resultId = this.tools.raiseFaultLog(turn.action.params);
        action = { summary: turn.action.summary, executed: true, resultId };
      } else {
        action = { summary: turn.action.summary, executed: false, resultId: null };
      }
    }

    if (turn.answer) meter.addOutputTokens(Math.ceil(turn.answer.text.length / 4));
    return {
      state: action && !action.executed ? "CONFIRM" : "DONE",
      answerText: turn.answer?.text ?? null,
      citations: turn.answer?.citations ?? [],
      regenerated,
      action,
      handoffSummary: null,
      cost: meter.snapshot(),
    };
  }

  // After the user says "haan", the pending action can execute.
  async executePending(): Promise<string | null> {
    if (!this.pendingActionId || !this.confirmed.has(this.pendingActionId)) return null;
    return this.tools.raiseFaultLog({ pending: this.pendingActionId });
  }

  private handoff(utterance: string, rejections: string[], regenerated: number): TurnResult {
    const tried = this.tools.openedEvidence().map((e) => `${e.id} (${e.kind})`).join(", ");
    const summary = [
      `Human handoff after ${this.strikes.count} rejected answers.`,
      `User asked: ${utterance}`,
      `Evidence opened: ${tried || "none"}`,
      `Rejection reasons: ${rejections.join(" | ")}`,
      `Audit calls made: ${this.tools.audit.length}`,
    ].join("\n");
    return {
      state: "HANDOFF",
      answerText: null,
      citations: [],
      regenerated,
      action: null,
      handoffSummary: summary,
      cost: this.meterFactory().snapshot(),
    };
  }
}
