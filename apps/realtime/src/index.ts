import { startService } from "@civitas/service-kit";
import { loadRealtimeConfig } from "./config.ts";
import { buildRealtimeApp } from "./app.ts";

const config = loadRealtimeConfig();
const { app } = await buildRealtimeApp({ config });
await startService(app, { port: config.port });
