import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve("src/ui/tokens.css"), "utf8");

describe("profile 320px and layout rules", () => {
  it("keeps the page usable at 320px and avoids fixed 14rem grid tracks inside narrow cards", () => {
    expect(css).toContain("min-width: 320px");
    expect(css).toContain("grid-template-columns: repeat(auto-fit, minmax(min(14rem, 100%), 1fr))");
    expect(css).not.toContain("minmax(14rem, 1fr)");
  });

  it("wraps long identifiers and removes the seam above the first profile section", () => {
    expect(css).toContain(".profile-page code { overflow-wrap: anywhere; }");
    expect(css).toContain(".profile-heading + .profile-section { padding-top: 0; border-top: 0; }");
  });
});
