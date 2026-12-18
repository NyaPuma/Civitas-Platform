import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";

// MapLibre needs its worker as a real, same-origin module. Bundlers resolve it
// inconsistently (Turbopack/webpack), so the web app serves it from public/.
const root = path.resolve(import.meta.dirname, "..");
const source = path.join(root, "node_modules", "maplibre-gl", "dist", "maplibre-gl-worker.mjs");
const targetDir = path.join(root, "apps", "web", "public");
const target = path.join(targetDir, "maplibre-gl-worker.mjs");
await mkdir(targetDir, { recursive: true });
await copyFile(source, target);
console.log(`Copied MapLibre worker to ${path.relative(root, target)}`);
