import { afterEach, describe, expect, it } from "vitest";
import { getApiBaseUrl } from "../../src/api/config";

describe("getApiBaseUrl", () => {
  afterEach(() => {
    delete window.__PWA_CONFIG__;
  });

  it("uses the API base URL injected by the container", () => {
    window.__PWA_CONFIG__ = { API_BASE_URL: "https://api.stg.oms.it-spectr.com/" };

    expect(getApiBaseUrl()).toBe("https://api.stg.oms.it-spectr.com");
  });

  it("rejects an insecure runtime API base URL outside localhost", () => {
    window.__PWA_CONFIG__ = { API_BASE_URL: "http://api.example.test" };

    expect(() => getApiBaseUrl()).toThrow("API_BASE_URL must use HTTPS outside localhost");
  });
});
