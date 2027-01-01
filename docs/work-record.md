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

Roll number: 241820. Written by Claude Code at the student's request, from the work it did in this repository.

**Who did what.** The student chose the stack, set up Vercel and the Neon PostgreSQL database, supplied the paper and the starter, set the working rules, and asked for the extra accuracy check and the Postman and Docker evidence. Claude Code wrote the code, tests and documents, and ran the drills.

**How it was built.** The starter was committed unchanged and nine defects in it were shown before being fixed. The planner came first, because everything depends on it: it works backwards from the closing beat and keeps an instruction only if every permitted stall can still finish. The API and journal came next, then the console, then the two replica deployment and its drills.

**What went well.** The planner agrees with a separate exhaustive calculation on every score tried. Certificates are checked by a program that shares no planner code. Repeated, stale and simultaneous commands cannot corrupt a show.

**What went wrong.** Looking scores up by title picked the wrong one when two shared a title. The first workflow runs failed on formatting and then on publishing the image. All three were fixed.

**What is weaker.** Work went straight to `main`, without a pull request reviewed by another person. The live site is a single service, so the replicas, Redis and monitoring were shown only under Docker Compose. No release was made to an examination host.

**What to improve next.** Use reviewed pull requests from the start, host the two replica stack publicly, and confirm with the examiner whether contrast should count only new marks.
