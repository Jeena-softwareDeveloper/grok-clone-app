import type { MiddlewareHandler } from "hono";

// Only what an app sends. Headers the servers set among themselves (egress host, desktop stack
// proof, client address) are never taken from a client under their old names.
const FROM_APPS = [
  "client-build",
  "client-surface",
  "file-name",
  "ipad",
  "mobile-app",
  "signup-surface",
  "space-id",
];

/**
 * compat-shim(after v0.30.0): app builds released before the rename send `x-rakazo-*` request
 * headers. Each one fills its `x-jeenora-*` name, so the rest of the server reads only the new names.
 */
export function legacyHeaders(): MiddlewareHandler {
  return async (c, next) => {
    const headers = c.req.raw.headers;
    for (const name of FROM_APPS) {
      const old = headers.get(`x-rakazo-${name}`);
      if (old !== null && !headers.has(`x-jeenora-${name}`)) headers.set(`x-jeenora-${name}`, old);
    }
    await next();
  };
}
