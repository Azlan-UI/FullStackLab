// Writes certificates for the public scores, Matinee and its revision, then checks them separately.
const fs = require("node:fs");
const { solve, concession } = require("../dist/planner"),
  { certificate } = require("../dist/policy"),
  { verify } = require("./verify.cjs");
const read = (f) => JSON.parse(fs.readFileSync(f)),
  model = read("data/model.json"),
  out = process.argv[2] || "evidence/certificates";
fs.mkdirSync(out, { recursive: true });
const orbit = read("data/orbit.json"),
  tide = read("data/tide.json"),
  matinee = structuredClone(orbit);
matinee.title = "The Twins Matinee";
matinee.cues[0].tick = 1;
const c = concession(matinee),
  ferryman = structuredClone(tide),
  mask = ferryman.cues[0].masks[0];
const removed = mask.pop();
ferryman.title = "The Ferryman, one pixel changed";
const scores = {
  twins: orbit,
  ferryman: tide,
  matinee,
  "matinee-revised": { ...c.score, title: "The Twins Matinee, revised" },
  "ferryman-pixel": ferryman,
};
for (const [name, score] of Object.entries(scores)) {
  const cert = certificate(score, model, solve(score, model));
  fs.writeFileSync(`${out}/${name}-score.json`, JSON.stringify(score));
  fs.writeFileSync(`${out}/${name}-certificate.json`, JSON.stringify(cert));
  const r = verify(score, model, cert);
  console.log(
    name.padEnd(16),
    r.valid ? "valid" : "REJECTED",
    "|",
    r.verdict,
    r.value ?? "",
    "| nodes",
    r.nodes,
  );
}
console.log(
  "matinee edits   ",
  c.edits.map((e) => `(${e.beat},${e.screen},${e.pixel})`).join(" "),
  "| original unchanged",
  matinee.cues[0].masks[1].join() === orbit.cues[0].masks[1].join(),
);
const f = concession(ferryman);
console.log(
  "ferryman removed ",
  `East pixel ${removed} at beat ${ferryman.cues[0].tick}`,
  "| proposal",
  f.edits.map((e) => `(${e.beat},${e.screen},${e.pixel})`).join(" "),
);
const old = certificate(tide, model, solve(tide, model)),
  x = verify(ferryman, model, old);
console.log(
  "old Ferryman certificate on the changed score:",
  x.valid ? "valid" : "rejected",
  "|",
  x.rejectedClaim,
  "|",
  x.at,
);
const forged = certificate(orbit, model, solve(orbit, model)),
  k = Object.keys(forged.nodes).find(
    (n) => n.startsWith("3:") && forged.nodes[n].value,
  );
forged.nodes[k].value[1] -= 1;
const y = verify(orbit, model, forged);
console.log(
  "altered Twins certificate:",
  y.valid ? "valid" : "rejected",
  "|",
  y.rejectedClaim,
  "|",
  y.at,
);
