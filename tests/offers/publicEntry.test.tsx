import "@testing-library/jest-dom/vitest";
import { screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prepareSession: vi.fn<() => Promise<void>>(),
}));

vi.mock("../../src/app/bootstrap", () => ({
  prepareSession: () => mocks.prepareSession(),
}));

vi.mock("../../src/app/App", () => ({
  App: () => <div>public-entry-app</div>,
}));

vi.mock("../../src/app/providers", () => ({
  AppProviders: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

describe("public entry bootstrap", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    window.history.replaceState({}, "", "/");
    vi.clearAllMocks();
    vi.resetModules();
  });

  it("skips session restore on /shift-offers", async () => {
    mocks.prepareSession.mockResolvedValue(undefined);
    window.history.replaceState({}, "", "/shift-offers#/v1/shift-offers/token");
    document.body.innerHTML = '<div id="root"></div>';

    await import("../../src/main");

    expect(await screen.findByText("public-entry-app")).toBeInTheDocument();
    expect(mocks.prepareSession).not.toHaveBeenCalled();
  });

  it("restores session on other routes", async () => {
    mocks.prepareSession.mockResolvedValue(undefined);
    window.history.replaceState({}, "", "/");
    document.body.innerHTML = '<div id="root"></div>';

    await import("../../src/main");

    await waitFor(() => expect(screen.getByText("public-entry-app")).toBeInTheDocument());
    expect(mocks.prepareSession).toHaveBeenCalledTimes(1);
  });
});
