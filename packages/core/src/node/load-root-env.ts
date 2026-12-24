import { existsSync } from "node:fs";
import path from "node:path";
import { config } from "dotenv";

const LEGACY_PREFIX = "RAKAZO_";
const PREFIX = "JEENORA_";
let warned = false;

/**
 * compat-shim(after v1.0.0): settings used to be named `RAKAZO_*`. Every old name still works:
 * it fills the `JEENORA_*` name unless that one is already set, so the rest of the code only
 * reads the new names.
 */
export function applyLegacyEnv(env: NodeJS.ProcessEnv = process.env) {
  const old: string[] = [];
  for (const key of Object.keys(env)) {
    if (!key.startsWith(LEGACY_PREFIX)) continue;
    old.push(key);
    const next = `${PREFIX}${key.slice(LEGACY_PREFIX.length)}`;
    if (env[next] === undefined) env[next] = env[key];
  }
  if (old.length > 0 && !warned) {
    warned = true;
    process.stderr.write(
      `Deprecated settings still in use, rename ${LEGACY_PREFIX}* to ${PREFIX}*: ${old.join(", ")}\n`,
    );
  }
}

export function loadRootEnv(options: { allowInTests?: boolean } = {}) {
  // Once before, so an old `RAKAZO_ENV_FILE=none` is honoured, and once after the file's keys load.
  applyLegacyEnv();
  loadDotenv(options);
  applyLegacyEnv();
}

function loadDotenv(options: { allowInTests?: boolean }) {
  // Test runners and verification CLIs supply their own isolated environment.
  // Loading a developer's credentials here also changes otherwise offline tests.
  if (process.env.NODE_ENV === "test" && !options.allowInTests) return;
  // A host that passes the whole environment itself (the desktop app) must not pick up a stray
  // `.env` from a parent directory such as the person's home.
  if (process.env.JEENORA_ENV_FILE === "none") return;
  let dir = process.cwd();
  for (let i = 0; i < 8; i += 1) {
    const candidate = path.join(dir, ".env");
    if (existsSync(candidate)) {
      config({ path: candidate, override: false });
      if (process.env.DATA_DIR && !path.isAbsolute(process.env.DATA_DIR)) {
        process.env.DATA_DIR = path.resolve(dir, process.env.DATA_DIR);
      }
      return;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  config();
}
