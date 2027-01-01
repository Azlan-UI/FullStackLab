// Long calculations run here so that ordinary reads are never blocked.
import { parentPort, workerData } from "node:worker_threads";
import { runJob } from "./jobs";
const result = runJob(workerData);
parentPort!.postMessage(result);
