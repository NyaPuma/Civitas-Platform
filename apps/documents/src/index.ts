import { startService } from "@civitas/service-kit";
import { loadDocumentsConfig } from "./config.ts";
import { buildDocumentsApp } from "./app.ts";

const config = loadDocumentsConfig();
const { app } = await buildDocumentsApp({ config });
await startService(app, { port: config.port });
