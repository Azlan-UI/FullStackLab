// Authenticated smoke test of a running release: the preferred policy from opening to publication.
const assert = require("node:assert/strict");
const { perform, call } = require("./client.cjs");
(async () => {
  const health = await call("health");
  assert.equal(health.status, 200);
  if (process.env.EXPECT_RELEASE)
    assert.equal(
      health.data.release,
      process.env.EXPECT_RELEASE,
      "Unexpected release",
    );
  const { state, report } = await perform("smoke-" + Date.now(), "The Twins");
  assert.equal(state.phase, "Published");
  assert.equal(report.valid, true);
  assert.equal(report.classification, "Follows the preferred policy");
  console.log(
    "Rehearsal passed on release",
    health.data.release,
    "version",
    state.version,
    "total",
    report.total,
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
