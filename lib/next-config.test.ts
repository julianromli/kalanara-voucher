import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { VOUCHER_PDF_SERVER_ROUTES } from "@/lib/voucher-pdf-assets";

describe("next.config", () => {
  test("keeps Turbopack's persistent build cache off so globals.css cannot ship one deploy late", () => {
    const src = readFileSync(resolve(process.cwd(), "next.config.ts"), "utf8");
    expect(src).toMatch(/turbopackFileSystemCacheForBuild:\s*false/);
  });

  test("traces voucher PDF assets into the admin purchases page, where manual completion delivers vouchers", () => {
    expect(VOUCHER_PDF_SERVER_ROUTES).toContain("/admin/**/purchases");
  });
});
