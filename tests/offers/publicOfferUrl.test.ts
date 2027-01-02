import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearStoredPublicOfferToken,
  isPublicOfferPath,
  parseCapabilityFragment,
  parseTrackingToken,
  publicOfferTokenStorageKey,
  readInitialPublicOfferLink,
  readStoredPublicOfferToken,
  resolvePublicOfferLink,
  scrubPublicOfferUrl,
  storePublicOfferToken,
} from "../../src/features/offers/publicOfferUrl";

const capabilityToken = "capability-token_123.abc~";
const trackingToken = "tracking-token_456.xyz~";

describe("public offer URL parsing", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("parses only the capability fragment template", () => {
    expect(parseCapabilityFragment(`#/v1/shift-offers/${capabilityToken}`)).toBe(capabilityToken);
    expect(parseCapabilityFragment("#/v1/shift-offers/abc_123-XYZ")).toBe("abc_123-XYZ");
    expect(parseCapabilityFragment("")).toBeNull();
    expect(parseCapabilityFragment("#")).toBeNull();
    expect(parseCapabilityFragment("#/v1/shift-offers/")).toBeNull();
    expect(parseCapabilityFragment("#/v1/shift-offers/token/extra")).toBeNull();
    expect(parseCapabilityFragment("#/v1/shift-offers/token?track=abc")).toBeNull();
    expect(parseCapabilityFragment("#/v1/shift-offers/token%20x")).toBeNull();
    expect(parseCapabilityFragment("v1/shift-offers/token")).toBeNull();
    expect(parseCapabilityFragment("#v1/shift-offers/token")).toBeNull();
  });

  it("parses a valid track query parameter and ignores missing or malformed values", () => {
    expect(parseTrackingToken(`?track=${trackingToken}`)).toBe(trackingToken);
    expect(parseTrackingToken(`?foo=1&track=${trackingToken}&bar=2`)).toBe(trackingToken);
    expect(parseTrackingToken("?track=")).toBeNull();
    expect(parseTrackingToken("?foo=1")).toBeNull();
    expect(parseTrackingToken("?track=bad%2Ftoken")).toBeNull();
    expect(parseTrackingToken("?track=bad%20token")).toBeNull();
  });

  it("resolves a valid fragment with and without track", () => {
    expect(
      resolvePublicOfferLink({
        hash: `#/v1/shift-offers/${capabilityToken}`,
        search: `?track=${trackingToken}`,
        storedToken: null,
      }),
    ).toEqual({ kind: "valid", token: capabilityToken, trackToken: trackingToken });

    expect(
      resolvePublicOfferLink({
        hash: `#/v1/shift-offers/${capabilityToken}`,
        search: "",
        storedToken: null,
      }),
    ).toEqual({ kind: "valid", token: capabilityToken, trackToken: null });
  });

  it("rejects malformed explicit fragments even when a stored token exists", () => {
    for (const hash of ["#/v1/other/token", "#not-a-route", "#/v1/shift-offers/"]) {
      expect(
        resolvePublicOfferLink({
          hash,
          search: `?track=${trackingToken}`,
          storedToken: capabilityToken,
        }),
      ).toEqual({ kind: "invalid" });
    }
  });

  it("rejects a tracking query without a capability fragment", () => {
    expect(
      resolvePublicOfferLink({
        hash: "",
        search: `?track=${trackingToken}`,
        storedToken: capabilityToken,
      }),
    ).toEqual({ kind: "invalid" });
  });

  it("restores the capability token from storage only for a clean URL", () => {
    expect(resolvePublicOfferLink({ hash: "", search: "", storedToken: capabilityToken })).toEqual({
      kind: "valid",
      token: capabilityToken,
      trackToken: null,
    });
    expect(resolvePublicOfferLink({ hash: "", search: "", storedToken: "bad token" })).toEqual({ kind: "invalid" });
    expect(resolvePublicOfferLink({ hash: "", search: "", storedToken: null })).toEqual({ kind: "invalid" });
  });

  it("recognizes only the /shift-offers route path", () => {
    expect(isPublicOfferPath("/shift-offers")).toBe(true);
    expect(isPublicOfferPath("/shift-offers/")).toBe(true);
    expect(isPublicOfferPath("/shift-offers/extra")).toBe(false);
    expect(isPublicOfferPath("/")).toBe(false);
    expect(isPublicOfferPath("/shifts")).toBe(false);
  });

  it("stores, reads and clears only the capability token", () => {
    storePublicOfferToken(capabilityToken);
    expect(window.sessionStorage.getItem(publicOfferTokenStorageKey)).toBe(capabilityToken);
    expect(readStoredPublicOfferToken()).toBe(capabilityToken);
    expect(window.sessionStorage.length).toBe(1);
    expect(JSON.stringify(Object.keys(window.sessionStorage))).not.toContain(trackingToken);

    clearStoredPublicOfferToken();
    expect(readStoredPublicOfferToken()).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
  });

  it("reads the initial link from the location and removes fragment and query", () => {
    window.history.replaceState({}, "", `/shift-offers?track=${trackingToken}#/v1/shift-offers/${capabilityToken}`);

    expect(readInitialPublicOfferLink()).toEqual({
      kind: "valid",
      token: capabilityToken,
      trackToken: trackingToken,
    });

    scrubPublicOfferUrl();
    expect(window.location.pathname).toBe("/shift-offers");
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("");
  });
});
