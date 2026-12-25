import { copyFile, cp, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(root, "../data/processed/superstore_clean.csv");
const destination = resolve(root, "public/data/superstore_clean.csv");

await mkdir(dirname(destination), { recursive: true });
await copyFile(source, destination);

// The SQL and Data quality pages need the warehouse, which `make all` in warehouse/ builds. The rest of the app runs without it.
const share = resolve(root, "../warehouse/share");
if (existsSync(share)) await cp(share, resolve(root, "public/warehouse"), { recursive: true });
else console.warn("No warehouse/share found, so the SQL and Data quality pages will be empty. Run `make all` in warehouse/ to build it.");
