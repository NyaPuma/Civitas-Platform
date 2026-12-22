import { startService } from "@civitas/service-kit";
import { loadParticipationConfig } from "./config.ts";
import { buildParticipationApp } from "./app.ts";

const config = loadParticipationConfig();
const { app } = await buildParticipationApp({ config });
await startService(app, { port: config.port });
