import { startService } from "@civitas/service-kit";
import { loadWorkerConfig } from "./config.ts";
import { buildWorkerApp } from "./app.ts";

const config = loadWorkerConfig();
const { app } = await buildWorkerApp({ config });
await startService(app, { port: config.port });
