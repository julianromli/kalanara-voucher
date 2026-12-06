import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("next.config", () => {
  test("keeps Turbopack's persistent build cache off so globals.css cannot ship one deploy late", () => {
    const src = readFileSync(resolve(process.cwd(), "next.config.ts"), "utf8");
    expect(src).toMatch(/turbopackFileSystemCacheForBuild:\s*false/);
  });
});
