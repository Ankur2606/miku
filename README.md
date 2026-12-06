# miku

> Idea stage repo. The Build with Gemini prototype lives at https://github.com/Ankur2606/miku-ops-agent

A voice first enterprise knowledge and decision agent for the workers text first tools never reach: India's deskless, vernacular workforce. Built for Build with Google Gemini, problem statement PS 01, by Team Leviathan.

The submitted idea deck is in `docs/`. The prototype is in the repo linked above.

## What is real here

The model proposes, the harness disposes. miku's answer to the trust problem in enterprise AI is not a bigger model, it is an enforced harness:

1. **Citation grounding is enforced, not requested.** Any answer that cites evidence the model never opened in this turn is rejected and regenerated. Two rejections route to a human with a structured summary of everything already tried.
2. **Consequential actions need a spoken confirmation.** The orchestrator holds every action in a confirm gate until the user says yes. Speculative conversation state never executes anything.
3. **Cost and latency are measured, not claimed.** Every query reports its time to first byte, total elapsed time, token and audio usage, and an estimated dollar cost.
4. **Cross language retrieval.** A Hinglish question ("kal raat wala recon batch kyun fail hua?") retrieves English tickets, logs and runbooks through concept normalisation, and the answer comes back in the user's own language.

## Layout

| Path | What it is |
| --- | --- |
| `packages/harness/src/orchestrator.ts` | The state machine: listen, retrieve, ground, guardrail gate, confirm, act, handoff |
| `packages/harness/src/guardrails.ts` | The citation verifier and the strike counter |
| `packages/harness/src/tools.ts` | Mock MCP tool servers over the corpus, with a full audit trail |
| `packages/harness/src/cost.ts` | Per query latency and cost meter |
| `packages/harness/src/scripted.ts` | Scripted model for tests and the offline demo |
| `corpus/` | The fintech ops evidence: tickets, service logs, runbook, plus a screen recording of the failure and its ffmpeg scene change keyframes |
| `apps/web/` | The mobile web experience (in progress) |

## Run the tests

```sh
cd packages/harness
npm test
```

Nine tests cover the guarantees above: unopened citations are rejected, regeneration after rejection, two strikes produce a structured handoff, no action executes before confirmation, confirmed actions execute and are audited, Hinglish retrieval finds English evidence, the cost meter reports, every tool call is audited, and the ffmpeg scene change keyframes from the failure screen recording are retrievable as evidence.

## The demo scenario

An ops engineer asks, in Hinglish, why last night's recon batch failed. The answer: the settlement service's 2:14 AM run aborted because the payment gateway was unreachable during an emergency certificate rotation (INC-2291, service log, gateway runbook). miku then offers to log the fault, reads the action back, and executes only after "haan".

## Voice

The voice layer (Gemini Live API, native audio, Hinglish code switching) connects through the same ModelAdapter interface the scripted model uses, so the harness and its guarantees are identical in both modes. The adapter lands with the API key.

## Licence

Apache 2.0.
