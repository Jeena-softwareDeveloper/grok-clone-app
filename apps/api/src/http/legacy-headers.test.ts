import { Hono } from "hono";
import { expect, it } from "vitest";
import { legacyHeaders } from "./legacy-headers.js";

it("lets a build that still sends x-rakazo-* headers reach the code that reads x-jeenora-*", async () => {
  const app = new Hono();
  app.use("*", legacyHeaders());
  app.get("/", (c) => c.text(c.req.header("x-jeenora-space-id") ?? "none"));

  const old = await app.request("/", { headers: { "x-rakazo-space-id": "space-1" } });
  expect(await old.text()).toBe("space-1");

  const both = await app.request("/", {
    headers: { "x-rakazo-space-id": "old", "x-jeenora-space-id": "new" },
  });
  expect(await both.text()).toBe("new");
});
