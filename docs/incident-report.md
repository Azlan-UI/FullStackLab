# Incident report: loss of the west replica

A planned exercise on the Compose stack, 2027-01-01. The same seeded work ran twice, once undisturbed and once while `west` was stopped.

**Summary.** `west` was stopped after 300 operations and started again. Redundancy was lost for 39.5 seconds. No user request failed and no decision was lost or repeated.

| | Healthy | One replica stopped |
| --- | --- | --- |
| Operations, clients, seed | 1000, 20, 2026 | 1000, 20, 2026 |
| Rate | 494.3 a second | 24.1 a second |
| 100 warm reads p50, p95 | 3.3 ms, 4.1 ms | 3.8 ms, 5 ms |
| All operations p50, p95 | 33.5 ms, 88.7 ms | 6.6 ms, 29.8 ms |
| Reads p50, p95 | 30.7 ms, 65.8 ms | 5.7 ms, 12.4 ms |
| Commands p50, p95 | 57.1 ms, 147.1 ms | 18.6 ms, 90.4 ms |
| HTTP failures | 0 (0.0 %) | 0 (0.0 %) |
| Expected version conflicts | 20 | 20 |
| Requests by replica | east 500, west 500 | east 850, west 150 |
| Without redundancy | 0 s | 39.5 s |
| Accepted decisions, journal entries | 160, 160 | 160, 160 |

The interrupted run is paced so that it lasts longer than the outage. Its rate and latency are therefore not a comparison of speed. p95 is the value at rank ceil(0.95 n).

**Timeline (UTC), from the alert log.** 04:32:38 no alert. 04:32:58 RedundancyLost is pending. 04:33:18 it is firing. The run ended at 04:33:30 with `west` healthy again. See `evidence/alert-redundancy-lost.txt` and the Service health panel in `evidence/screens/grafana.png`.

**Cause.** An operator command, on purpose.

**What worked.** NGINX moved traffic to `east` with no failed request. Commands carry keys, so a retry would have been safe. All journals were replayed afterwards and agree.

**What did not.** The alert needs 20 seconds plus a scrape before it fires, so an outage shorter than about 25 seconds is visible on the board but does not alert. That is accepted, since one replica carries the full load.

**Follow up.** PostgreSQL is still a single point of failure. Recovery is by backup and replay.
