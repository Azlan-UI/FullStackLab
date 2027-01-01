// node scripts/field.cjs data/premiere.json premiere ["The Twins"]
const fs = require("node:fs");
const { field } = require("./client.cjs");
const file = process.argv[2] || "data/premiere.json";
const name = process.argv[3] || "premiere-" + Date.now();
const title =
  process.argv[4] || (file.includes("encore") ? "The Ferryman" : "The Twins");
if (!/^[a-z0-9-]{1,40}$/.test(name)) throw Error("Invalid show name");
field(JSON.parse(fs.readFileSync(file)), name, title)
  .then(({ state, journal, report }) => {
    fs.mkdirSync("exports", { recursive: true });
    fs.writeFileSync(`exports/${name}.json`, JSON.stringify(journal, null, 2));
    fs.writeFileSync(
      `exports/${name}-report.json`,
      JSON.stringify(report, null, 2),
    );
    console.log(
      name,
      state.phase,
      "version",
      state.version,
      "total",
      report.total,
      report.classification,
    );
  })
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
