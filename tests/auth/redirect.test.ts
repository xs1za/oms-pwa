import { describe, expect, it, vi } from "vitest";
import type { RedirectLocation } from "../../src/auth/redirect";

type RedirectModule = {
  redirectToLogin: (location?: RedirectLocation) => void;
  loginRedirectTarget: (location: Pick<RedirectLocation, "pathname" | "search" | "hash">) => string | null;
};

describe("redirectToLogin", () => {
  it("assigns /login with the encoded original path, query and hash", async () => {
    const actual = await vi.importActual<RedirectModule>("../../src/auth/redirect");
    const assign = vi.fn();

    actual.redirectToLogin({
      pathname: "/profile",
      search: "?tab=documents",
      hash: "#main",
      assign,
    });

    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith("/login?next=%2Fprofile%3Ftab%3Ddocuments%23main");
  });

  it.each(["/login", "/register", "/password-reset", "/shift-offers"])(
    "does not redirect public path %s",
    async (pathname) => {
      const actual = await vi.importActual<RedirectModule>("../../src/auth/redirect");
      const assign = vi.fn();

      actual.redirectToLogin({ pathname, search: "", hash: "", assign });

      expect(assign).not.toHaveBeenCalled();
    },
  );

  it("returns null for a public path and a target for a protected path", async () => {
    const actual = await vi.importActual<RedirectModule>("../../src/auth/redirect");

    expect(actual.loginRedirectTarget({ pathname: "/login", search: "?next=%2Fshifts", hash: "" })).toBeNull();
    expect(actual.loginRedirectTarget({ pathname: "/shifts", search: "?filter=city", hash: "" })).toBe(
      "/login?next=%2Fshifts%3Ffilter%3Dcity",
    );
  });
});
