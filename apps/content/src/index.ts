import { startService } from "@civitas/service-kit";
import { loadContentConfig } from "./config.ts";
import { buildContentApp } from "./app.ts";

const config = loadContentConfig();
const { app } = await buildContentApp({ config });
await startService(app, { port: config.port });
