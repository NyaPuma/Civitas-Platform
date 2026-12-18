import { startService } from "@civitas/service-kit";
import { loadGeospatialConfig } from "./config.ts";
import { buildGeospatialApp } from "./app.ts";

const config = loadGeospatialConfig();
const { app } = await buildGeospatialApp({ config });
await startService(app, { port: config.port });
