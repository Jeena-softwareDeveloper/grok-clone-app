import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { indexPageMiddleware, publicOrigin, withAbsoluteSocialImage } from "./index-page";

describe("index page", () => {
  it("names the preview image in full only for a host crawlers can reach", () => {
    const html = '<meta property="og:image" content="/og-image.png" />';
    expect(publicOrigin("localhost:8080")).toBeUndefined();
    expect(withAbsoluteSocialImage(html, publicOrigin("app.example.test")!)).toBe(
      '<meta property="og:image" content="https://app.example.test/og-image.png" />',
    );
  });

  it("reloads rewritten index.html when a new build updates it on disk", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "rakazo-index-page-"));
    try {
      const indexFile = path.join(dir, "index.html");
      writeFileSync(indexFile, '<script src="/assets/index-old.js"></script>');
      utimesSync(indexFile, 1_700_000_000, 1_700_000_000);
      const middleware = indexPageMiddleware(dir, (html) => html.replace("index-", "rewritten-"));

      const readBody = () => {
        let body = "";
        middleware(
          { url: "/index.html", method: "GET", headers: {} } as IncomingMessage,
          {
            setHeader: () => undefined,
            end: (chunk?: string) => {
              body = chunk ?? "";
            },
          } as unknown as ServerResponse,
          () => undefined,
        );
        return body;
      };

      expect(readBody()).toContain("/assets/rewritten-old.js");

      writeFileSync(indexFile, '<script src="/assets/index-new.js"></script>');
      utimesSync(indexFile, 1_700_000_010, 1_700_000_010);
      expect(readBody()).toContain("/assets/rewritten-new.js");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
