import { startService } from "@civitas/service-kit";
import { loadOperationsConfig } from "./config.ts";
import { buildOperationsApp } from "./app.ts";

const config = loadOperationsConfig();
const { app } = await buildOperationsApp({ config });
await startService(app, { port: config.port });
