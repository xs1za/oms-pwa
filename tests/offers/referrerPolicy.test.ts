import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { applyNoReferrerPolicy } from "../../src/features/offers/referrerPolicy";

describe("applyNoReferrerPolicy", () => {
  afterEach(() => {
    document.head.querySelectorAll('meta[name="referrer"]').forEach((node) => node.remove());
  });

  it("creates a single no-referrer meta tag and removes it on restore", () => {
    expect(document.head.querySelectorAll('meta[name="referrer"]')).toHaveLength(0);

    const restore = applyNoReferrerPolicy();

    const metas = document.head.querySelectorAll('meta[name="referrer"]');
    expect(metas).toHaveLength(1);
    expect(metas[0]).toHaveAttribute("content", "no-referrer");

    restore();
    expect(document.head.querySelectorAll('meta[name="referrer"]')).toHaveLength(0);
  });

  it("reuses an existing meta tag and restores its previous content", () => {
    const existing = document.createElement("meta");
    existing.name = "referrer";
    existing.content = "origin";
    document.head.appendChild(existing);

    const restore = applyNoReferrerPolicy();

    expect(document.head.querySelectorAll('meta[name="referrer"]')).toHaveLength(1);
    expect(existing).toHaveAttribute("content", "no-referrer");

    restore();
    expect(existing).toHaveAttribute("content", "origin");
  });
});
