import type { MemoryCorpusData } from "../../../packages/harness/src/corpus-source.ts";
export const corpusData: MemoryCorpusData = {
  "tickets": [
    {
      "id": "INC-2291",
      "title": "Settlement recon batch failed overnight",
      "status": "open",
      "service": "settlement-recon",
      "opened_at": "2026-12-01T02:17:41+05:30",
      "summary": "Nightly reconciliation run 2026-12-01 02:14 aborted. 14,208 source records processed, 0 matched. Gateway connectivity lost mid run. Needs rerun after gateway health check.",
      "tags": [
        "recon",
        "settlement",
        "batch",
        "fail",
        "gateway"
      ]
    },
    {
      "id": "INC-2285",
      "title": "Duplicate payout to merchant M-7712 reversed",
      "status": "closed",
      "service": "payouts",
      "opened_at": "2026-11-28T15:02:10+05:30",
      "summary": "Duplicate credit of 41,300 INR detected by daily control totals. Reversal posted same day. Root cause: retry without idempotency key.",
      "tags": [
        "payout",
        "duplicate",
        "reversal"
      ]
    },
    {
      "id": "INC-2302",
      "title": "Gateway timeout alerts during cert rotation window",
      "status": "monitoring",
      "service": "payment-gateway",
      "opened_at": "2026-12-01T02:11:03+05:30",
      "summary": "Automated alerts: payment gateway unreachable 02:11 to 02:31 during emergency certificate rotation. Service restored and stable since 02:31.",
      "tags": [
        "gateway",
        "timeout",
        "cert",
        "down"
      ]
    }
  ],
  "logs": {
    "gateway.log": "2026-12-01T02:09:58+05:30 INFO  cert-rotation starting emergency rotation (expiry in 6h)\n2026-12-01T02:11:03+05:30 WARN  listener drained, refusing new connections\n2026-12-01T02:24:10+05:30 INFO  new certificate installed, reloading\n2026-12-01T02:31:02+05:30 INFO  listener accepting connections\n2026-12-01T02:31:44+05:30 INFO  health check green across all zones\n",
    "settlement-service.log": "2026-12-01T02:00:00+05:30 INFO  recon-batch starting run id RB-2026-12-01 source records queued: 14208\n2026-12-01T02:05:12+05:30 INFO  recon-batch stage extract complete, 14208 records\n2026-12-01T02:11:03+05:30 WARN  gateway-client connection timeout after 3000ms (attempt 1 of 5)\n2026-12-01T02:12:31+05:30 WARN  gateway-client connection timeout after 3000ms (attempt 2 of 5)\n2026-12-01T02:14:02+05:30 ERROR gateway-client all retries exhausted: payment gateway unreachable\n2026-12-01T02:14:02+05:30 ERROR recon-batch aborting run RB-2026-12-01: 14208 processed, 0 matched\n2026-12-01T02:14:05+05:30 INFO  alert dispatched to oncall: settlement recon failed, see INC-2291\n2026-12-01T02:31:44+05:30 INFO  gateway-client health check passed, latency 212ms\n2026-12-01T02:31:45+05:30 INFO  recon-batch rerun eligible: gateway healthy, awaiting operator confirmation\n"
  },
  "wikis": {
    "gateway-runbook.md": "# Runbook: payment gateway outages and recon reruns\n\nIf the payment gateway is unreachable, settlement recon cannot match records and\nmust be rerun once the gateway is healthy. Never rerun while the gateway is\ndegraded: a partial match set is worse than a late one.\n\n1. Confirm gateway health: the gateway health check must pass in every zone.\n2. Check INC tickets for an open outage window before blaming the batch.\n3. Rerun the recon batch with the same run date. The run is idempotent by date.\n4. Verify matched count is within 0.5 percent of the source record count.\n5. Close the incident with the rerun id once control totals agree.\n\nEscalate to the gateway team if health checks flap more than twice in an hour.\n"
  },
  "keyframes": [
    "scene-01.png",
    "scene-02.png",
    "scene-03.png"
  ]
};
