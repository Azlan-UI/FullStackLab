// Scores and models shipped with the release.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Model } from "./light";
import { canonical, identity, scoreId } from "./tower";
const dir = process.env.DATA_DIR || join(__dirname, "..", "data");
const read = (name: string) =>
  JSON.parse(readFileSync(join(dir, name), "utf8"));
export const shippedScores = ["orbit", "tide"].map((name) => {
  const body = canonical(read(name + ".json"));
  return { name, id: scoreId(body), body };
});
export const shippedModels: { id: string; body: Model }[] = readdirSync(
  join(dir, "models"),
)
  .filter((f) => f.endsWith(".json"))
  .map((f) => read(join("models", f)))
  .map((body) => ({ id: identity(body), body }));
export const operationalModel: Model = read("model.json");
export const operationalModelId = identity(operationalModel);
if (!shippedModels.some((m) => m.id === operationalModelId))
  shippedModels.push({ id: operationalModelId, body: operationalModel });
export const defaultScore =
  shippedScores.find((s) => s.name === (process.env.SCORE || "orbit")) ??
  shippedScores[0];
export const evaluation = read("evaluation.json");
