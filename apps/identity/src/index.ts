import { startService } from "@civitas/service-kit";
import { loadIdentityConfig } from "./config.ts";
import { buildIdentityApp } from "./app.ts";

const config = loadIdentityConfig();
const { app } = await buildIdentityApp({ config });
await startService(app, { port: config.port });
