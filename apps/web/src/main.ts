import "./style.css";
import { Orchestrator } from "../../../packages/harness/src/orchestrator.ts";
import { ToolBox } from "../../../packages/harness/src/tools.ts";
import { memoryCorpus } from "../../../packages/harness/src/corpus-source.ts";
import { ScriptedModel, canonicalAnswer, faultLogAction } from "../../../packages/harness/src/scripted.ts";
import type { ModelAdapter, ModelTurn } from "../../../packages/harness/src/types.ts";
import { corpusData } from "./corpus-data.ts";

// Demo driver: the same harness that will sit behind the Gemini Live API,
// driven here by a model that answers from the opened evidence. The voice
// in and out use the browser's speech interfaces; the guardrails, the
// confirmation gate, the audit trail and the cost meter are the real ones.
class DemoModel implements ModelAdapter {
  private turns = 0;
  async respond(input: Parameters<ModelAdapter["respond"]>[0]): Promise<ModelTurn> {
    this.turns += 1;
    const openedIds = input.evidenceOpened.map((e) => e.id);
    const wantsAction = /log kar|fault|ticket|dikha|bata/.test(input.utterance) && /log kar|fault/.test(input.utterance);
    if (wantsAction) return faultLogAction();
    const wantsVideo = /record|video|frame|dikha|footage/.test(input.utterance);
    if (wantsVideo) {
      const kfs = openedIds.filter((id) => id.startsWith("keyframe:"));
      if (kfs.length) {
        return {
          answer: {
            text: "Failure recording ke keyframes nikale ffmpeg scene detection se. 02:14 pe gateway unreachable dikh raha hai aur batch abort hua, 02:31 pe health check green. Ye frames abhi evidence ke taur pe khule hain.",
            citations: kfs.slice(0, 3),
          },
        };
      }
    }
    const cites = ["INC-2291", "log:settlement-service.log", "wiki:gateway-runbook.md"]
      .filter((id) => openedIds.includes(id));
    return canonicalAnswer(cites.length ? cites : openedIds.slice(0, 2));
  }
}

const tools = new ToolBox(memoryCorpus(corpusData));
const orch = new Orchestrator(new DemoModel() as ModelAdapter, tools);

const app = document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML = `
  <div class="phone">
    <header>
      <h1>miku</h1>
      <div class="sub">fintech ops voice agent · Gemini Live harness demo</div>
      <div class="state" id="state">LISTEN</div>
    </header>
    <div class="feed" id="feed"></div>
    <div class="controls">
      <button id="mic" title="speak">🎙</button>
      <input id="typed" placeholder="ya type karo: kal raat wala recon batch kyun fail hua?" />
    </div>
    <div class="hint">Hinglish mein poochho. Actions need your spoken "haan".</div>
    <footer>
      <span>latency <b id="lat">-</b></span>
      <span>cost this query <b id="cost">-</b></span>
      <span>audit calls <b id="aud">0</b></span>
    </footer>
  </div>`;

const feed = document.querySelector<HTMLDivElement>("#feed")!;
const stateEl = document.querySelector<HTMLDivElement>("#state")!;
const latEl = feed.parentElement!.querySelector("#lat")!;
const costEl = feed.parentElement!.querySelector("#cost")!;
const audEl = feed.parentElement!.querySelector("#aud")!;
const typed = document.querySelector<HTMLInputElement>("#typed")!;
const mic = document.querySelector<HTMLButtonElement>("#mic")!;

function addMsg(cls: string, who: string, text: string): HTMLDivElement {
  const d = document.createElement("div");
  d.className = `msg ${cls}`;
  d.innerHTML = who ? `<div class="who">${who}</div>` : "";
  d.appendChild(document.createTextNode(text));
  feed.appendChild(d);
  feed.scrollTop = feed.scrollHeight;
  return d;
}

function speak(text: string): void {
  const u = new SpeechSynthesisUtterance(text);
  u.lang = /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
  speechSynthesis.speak(u);
}

let awaitingConfirm: string | null = null;

async function handle(text: string): Promise<void> {
  if (!text.trim()) return;
  addMsg("user", "", text);
  stateEl.textContent = "RETRIEVE";

  const confirmWords = /^(haan|ha|yes|ok|theek hai|kar do)\b/i;
  if (awaitingConfirm && confirmWords.test(text.trim())) {
    orch.confirmAction(awaitingConfirm);
    awaitingConfirm = null;
    const resultId = await orch.executePending();
    if (resultId) {
      addMsg("miku", "miku", `Done. Fault ${resultId} logged, audit trail updated.`);
      audEl.textContent = String(tools.audit.length);
    }
    return;
  }
  awaitingConfirm = null;
  const res = await orch.handleUtterance(text);
  renderResult(res);
}

interface Renderable {
  state: string; answerText: string | null; citations: string[];
  regenerated: number;
  action: { summary: string; executed: boolean; resultId: string | null } | null;
  handoffSummary: string | null;
  cost: { elapsedMs: number; estimatedUsd: number };
}

function renderResult(res: Renderable): void {
  stateEl.textContent = res.state;
  if (res.answerText) {
    const d = addMsg("miku", "miku", res.answerText + (res.regenerated ? `\n(guardrail rejected ${res.regenerated} draft before this)` : ""));
    if (res.citations.length) {
      const chips = document.createElement("div");
      chips.className = "chips";
      for (const c of res.citations) {
        const chip = document.createElement("span");
        chip.className = "chip verified";
        chip.textContent = c;
        chips.appendChild(chip);
        if (c.startsWith("keyframe:")) {
          const img = document.createElement("img");
          img.src = `/keyframes/${c.slice(9)}`;
          img.alt = c;
          img.style.cssText = "max-width:100%;border-radius:10px;margin-top:8px;border:1px solid #1d4a3f";
          d.appendChild(img);
        }
      }
      d.appendChild(chips);
    }
    speak(res.answerText);
  }
  if (res.action && !res.action.executed) {
    const d = document.createElement("div");
    d.className = "confirm";
    d.innerHTML = `<p></p><div class="row"><button class="yes">Haan</button><button class="no">Nahi</button></div>`;
    d.querySelector("p")!.textContent = res.action.summary;
    feed.appendChild(d);
    feed.scrollTop = feed.scrollHeight;
    speak(res.action.summary);
    const id = `raiseFaultLog:${res.action.summary}`;
    awaitingConfirm = id;
    d.querySelector(".yes")!.addEventListener("click", async () => {
      orch.confirmAction(id);
      awaitingConfirm = null;
      d.remove();
      const resultId = await orch.executePending();
      if (resultId) {
        addMsg("miku", "miku", `Done. Fault ${resultId} logged, audit trail updated.`);
        audEl.textContent = String(tools.audit.length);
      }
    });
    d.querySelector(".no")!.addEventListener("click", () => {
      d.remove();
      addMsg("miku", "miku", "Theek hai, kuch execute nahi kiya.");
    });
  }
  if (res.handoffSummary) {
    const d = document.createElement("div");
    d.className = "handoff";
    d.textContent = res.handoffSummary;
    feed.appendChild(d);
  }
  latEl.textContent = `${(res.cost.elapsedMs / 1000).toFixed(1)}s`;
  costEl.textContent = `$${res.cost.estimatedUsd.toFixed(4)}`;
  audEl.textContent = String(tools.audit.length);
}

typed.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    void handle(typed.value);
    typed.value = "";
  }
});

const SR = (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognition }).webkitSpeechRecognition;
if (SR) {
  const rec = new SR();
  rec.lang = "hi-IN";
  rec.interimResults = false;
  rec.onresult = (e: SpeechRecognitionEvent) => {
    void handle(e.results[0][0].transcript);
  };
  rec.onend = () => mic.classList.remove("listening");
  mic.addEventListener("click", () => {
    mic.classList.add("listening");
    rec.start();
  });
} else {
  mic.disabled = true;
  mic.title = "speech recognition not available in this browser";
}

addMsg("miku", "miku", "Namaste. Main miku hoon. Poochho: kal raat wala recon batch kyun fail hua?");
