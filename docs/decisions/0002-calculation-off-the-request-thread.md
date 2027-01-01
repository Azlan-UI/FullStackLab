# 2. Performance: integer tables in worker threads

**Status:** accepted

**Context.** Four cubes have 73,440 labelled poses a beat. The supplied search kept string keys and objects for every state and ran on the request thread, where it holds up every other read.

**Decision.** Poses are base 18 numbers, masks are bit fields, and values sit in typed arrays. Only poses reachable from home are visited. Calculations run in worker threads, one per score and model at a time, and the finished policy is kept in memory and named by both hashes.

**Measured.** The Twins 4,420 states in about 20 ms. The Ferryman 5,492 states. A four cube stress score 167 ms. Under 20 clients the mixed load kept p95 at 89 ms (`evidence/load-healthy.json`).

**Alternatives.** A queue and a separate worker service would survive larger towers, at the cost of another moving part. A table in PostgreSQL would be slower than solving again.

**Consequences.** Each replica solves a score once after it starts. The API reports states, time and peak memory with each plan.
