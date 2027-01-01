// Vercel entry point: one Nest application per warm function instance.
const { createApp } = require("../dist/app.js");
let ready;
module.exports = async (req, res) => {
  ready ??= createApp()
    .then(async (app) => {
      await app.init();
      return app.getHttpAdapter().getInstance();
    })
    .catch((e) => {
      ready = undefined;
      throw e;
    });
  try {
    (await ready)(req, res);
  } catch (e) {
    console.error("Start-up failed:", e.message);
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        statusCode: 503,
        error: "UNAVAILABLE",
        message: "The service could not start",
      }),
    );
  }
};
