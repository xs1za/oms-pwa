import { afterEach, describe, expect, it } from "vitest";
import { getApiBaseUrl, normalizeApiBaseUrl } from "../../src/api/config";

describe("getApiBaseUrl", () => {
  afterEach(() => {
    delete window.__PWA_CONFIG__;
  });

  it("uses the API base URL injected by the container", () => {
    window.__PWA_CONFIG__ = { API_BASE_URL: "https://api.stg.oms.it-spectr.com/" };

    expect(getApiBaseUrl()).toBe("https://api.stg.oms.it-spectr.com");
  });

  it("allows plain HTTP only for local development hosts", () => {
    window.__PWA_CONFIG__ = { API_BASE_URL: "http://localhost:8090/" };
    expect(getApiBaseUrl()).toBe("http://localhost:8090");
    window.__PWA_CONFIG__ = { API_BASE_URL: "http://127.0.0.1:8000" };
    expect(getApiBaseUrl()).toBe("http://127.0.0.1:8000");
  });

  it("rejects an insecure runtime API base URL outside localhost", () => {
    window.__PWA_CONFIG__ = { API_BASE_URL: "http://api.example.test" };

    expect(() => getApiBaseUrl()).toThrow("API_BASE_URL must use HTTPS outside localhost");
  });

  it.each([
    ["not-a-url", "API_BASE_URL must be a valid absolute URL"],
    ["https://", "API_BASE_URL must be a valid absolute URL"],
    ["https:///api.test", "API_BASE_URL must include a hostname"],
    ["ftp://api.test", "API_BASE_URL must use HTTP or HTTPS"],
    ["https://user:pass@api.test", "API_BASE_URL must not contain credentials"],
    ["https://api.test/base", "API_BASE_URL must not contain a path"],
    ["https://api.test/?x=1", "API_BASE_URL must not contain query or fragment"],
    ["https://api.test/#fragment", "API_BASE_URL must not contain query or fragment"],
    ["https://api.test:99999", "API_BASE_URL must be a valid absolute URL"],
  ])("rejects invalid API base URL %s", (value, message) => {
    expect(() => normalizeApiBaseUrl(value)).toThrow(message);
  });
});
