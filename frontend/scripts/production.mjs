import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const standalone = path.join(root, ".next", "standalone");
const server = path.join(standalone, "server.js");
if (!fs.existsSync(server)) throw new Error("Production output is missing. Run npm run build first.");

switch (process.argv[2]) {
  case "prepare":
    // Next standalone output does not include public assets or client chunks.
    for (const relative of ["public", path.join(".next", "static")]) {
      fs.cpSync(path.join(root, relative), path.join(standalone, relative), { recursive: true });
    }
    break;
  case "start":
    process.env.PORT = process.env.PORT || "3001";
    await import(pathToFileURL(server).href);
    break;
  default:
    throw new Error("Expected prepare or start.");
}
