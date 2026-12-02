import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Orchestrator } from "../src/orchestrator.ts";
import { ToolBox } from "../src/tools.ts";
import { nodeCorpus } from "../src/node-corpus.ts";
import { verifyCitations, StrikeCounter } from "../src/guardrails.ts";
import { CostMeter } from "../src/cost.ts";
import { memoryCorpus } from "../src/corpus-source.ts";
import { ScriptedModel, canonicalAnswer, faultLogAction } from "../src/scripted.ts";
import type { Evidence } from "../src/types.ts";

const corpus = fileURLToPath(new URL("../../../corpus", import.meta.url));
const UTTERANCE = "kal raat wala recon batch kyun fail hua?";

test("citation verifier rejects evidence the model never opened", () => {
  const opened: Evidence[] = [
    { id: "INC-2291", kind: "ticket", title: "t", uri: "u", snippet: "s", opened: true },
    { id: "log:settlement-service.log", kind: "log", title: "t", uri: "u", snippet: "s", opened: false },
  ];
  const bad = verifyCitations({ text: "x", citations: ["log:settlement-service.log"] }, opened);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.unopened, ["log:settlement-service.log"]);
  const good = verifyCitations({ text: "x", citations: ["INC-2291"] }, opened);
  assert.equal(good.ok, true);
});

test("cross language retrieval: Hinglish question finds English ticket and logs", () => {
  const tools = new ToolBox(nodeCorpus(corpus));
  const hits = tools.search(UTTERANCE);
  const ids = hits.map((h) => h.id);
  assert.ok(ids.includes("INC-2291"), `expected INC-2291 in ${ids}`);
  assert.ok(ids.some((i) => i.startsWith("log:")), `expected a log in ${ids}`);
});

test("guardrail rejects an unopened citation, model regenerates, answer passes", async () => {
  const tools = new ToolBox(nodeCorpus(corpus));
  const model = new ScriptedModel([
    () => canonicalAnswer(["log:gateway.log"]), // retrieved set never opened it
    () => canonicalAnswer(["INC-2291", "log:settlement-service.log"]),
  ]);
  const orch = new Orchestrator(model, tools);
  const res = await orch.handleUtterance(UTTERANCE);
  assert.equal(res.state, "DONE");
  assert.equal(res.regenerated, 1);
  assert.ok(res.answerText && res.answerText.includes("2:14"));
  assert.deepEqual(res.citations, ["INC-2291", "log:settlement-service.log"]);
});

test("two rejections route to a human with a structured handoff summary", async () => {
  const tools = new ToolBox(nodeCorpus(corpus));
  const model = new ScriptedModel([
    () => canonicalAnswer(["log:gateway.log"]),
    () => canonicalAnswer(["keyframe:never-opened.png"]),
  ]);
  const orch = new Orchestrator(model, tools);
  const res = await orch.handleUtterance(UTTERANCE);
  assert.equal(res.state, "HANDOFF");
  assert.ok(res.handoffSummary?.includes("User asked:"));
  assert.ok(res.handoffSummary?.includes("Evidence opened:"));
  assert.ok(res.handoffSummary?.includes("Rejection reasons:"));
});

test("consequential action never executes without spoken confirmation", async () => {
  const tools = new ToolBox(nodeCorpus(corpus));
  const model = new ScriptedModel([() => faultLogAction()]);
  const orch = new Orchestrator(model, tools);
  const res = await orch.handleUtterance("recon fail ka fault log kar do");
  assert.equal(res.state, "CONFIRM");
  assert.equal(res.action?.executed, false);
  assert.equal(tools.audit.filter((a) => a.tool === "raiseFaultLog").length, 0);
});

test("after confirmation the action executes and is audited", async () => {
  const tools = new ToolBox(nodeCorpus(corpus));
  const model = new ScriptedModel([() => faultLogAction()]);
  const orch = new Orchestrator(model, tools);
  const first = await orch.handleUtterance("recon fail ka fault log kar do");
  assert.equal(first.action?.executed, false);
  orch.confirmAction("raiseFaultLog:Main recon service pe fault log kar raha hoon, INC-2291 ke against. Confirm?");
  const second = await orch.handleUtterance("haan");
  assert.equal(second.action?.executed, true);
  assert.match(second.action?.resultId ?? "", /^FAULT-\d{4}$/);
  assert.ok(tools.audit.some((a) => a.tool === "raiseFaultLog"));
});

test("cost meter reports latency and a positive cost", async () => {
  const meter = new CostMeter();
  meter.addInputTokens(1800);
  meter.addOutputTokens(220);
  meter.addAudioInputSeconds(4.2);
  meter.addAudioOutputSeconds(9.5);
  meter.markFirstByte();
  const s = meter.snapshot();
  assert.ok(s.estimatedUsd > 0);
  assert.ok(s.elapsedMs >= 0);
  assert.notEqual(s.msToFirstByte, null);
});

test("every tool call lands in the audit trail", async () => {
  const tools = new ToolBox(nodeCorpus(corpus));
  const model = new ScriptedModel([() => canonicalAnswer(["INC-2291"])]);
  const orch = new Orchestrator(model, tools);
  await orch.handleUtterance(UTTERANCE);
  assert.ok(tools.audit.length >= 2);
  assert.ok(tools.audit.every((a) => a.ts && a.tool));
});

test("video evidence: keyframes from the failure recording are retrievable", () => {
  const tools = new ToolBox(nodeCorpus(corpus));
  const hits = tools.search("recon failure recording dikhao");
  assert.ok(hits.some((h) => h.id.startsWith("keyframe:")), "expected keyframe hits");
  const kf = tools.open(hits.find((h) => h.id.startsWith("keyframe:"))!.id);
  assert.equal(kf?.opened, true);
});
