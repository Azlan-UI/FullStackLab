# Work and AI record

## How AI was used

The examination allows AI tools. Claude Code was used for the whole build. It read the paper and the starter, wrote the code, tests, scripts and documents in this repository, ran the drills, and recorded the output in `evidence`. The commits carry its co-author line.

Checks that do not depend on trusting it:

- `scripts/verify.cjs` shares no code with the planner and decides certificates by itself.
- 24 synthetic scores, both public scores and Matinee are compared with a separate exhaustive calculation.
- `scripts/baseline-evidence.cjs` runs the untouched starter beside the new build.

Mistakes found along the way: two scores can share a title, so looking a score up by title chose a disputed one. Scores are now found by their identity. An unformatted test file failed the first workflow run.

## Work in order

1. Baseline imported unchanged (commit "Import supplied Parallax starter unchanged as the baseline").
2. Geometry, planner, lighting experiment, certificates, verifier.
3. API, journal, migrations, sessions. Released and played live.
4. Console. Released and tested in a browser.
5. Tests, Compose stack, load, alert, outage, backup and rollback drills.
6. Workflow, Postman collection, documents.

## Self review

To be completed by the student before submission: what I can explain, what I would change, and which decision I altered myself.

- Roll number: 241820
- Statement:
