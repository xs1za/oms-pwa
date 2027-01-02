import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  eligibilityReasonCodes,
  eligibilityReasonDetails,
  EligibilityReasons,
} from "../../src/features/profile/EligibilityReasons";
import { server } from "../mocks/server";
import { apiBase, buildProfile, profileUrl, renderProfile, seedSignedInSession } from "./profileTestUtils";

const allReasons = [
  "profile_incomplete",
  "documents_pending",
  "documents_rejected",
  "engagement_type_not_verified",
  "medical_book_missing",
  "account_blocked",
  "rating_blocked",
];

describe("eligibility reasons", () => {
  beforeEach(async () => {
    window.__PWA_CONFIG__ = { API_BASE_URL: apiBase };
    await seedSignedInSession();
  });

  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.history.replaceState({}, "", "/");
    delete window.__PWA_CONFIG__;
  });

  it("renders all seven reasons with text and an anchor link to the matching profile section", async () => {
    server.use(
      http.get(profileUrl, () =>
        HttpResponse.json(
          buildProfile({
            booking_blocked: true,
            block_reason: "Нарушение правил",
            booking_eligibility: { can_book: false, reasons: allReasons },
          }),
        ),
      ),
    );

    renderProfile();

    const list = await screen.findByRole("list");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(7);

    for (const reason of allReasons) {
      const info = eligibilityReasonDetails[reason as keyof typeof eligibilityReasonDetails];
      expect(info).toBeDefined();
      const link = screen.getByRole("link", { name: info.linkLabel });
      expect(link).toHaveAttribute("href", info.href);
      expect(screen.getByText(new RegExp(info.text.slice(0, 24).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))).toBeInTheDocument();
      const target = document.querySelector(info.href);
      expect(target, `anchor target ${info.href}`).not.toBeNull();
    }
    expect(eligibilityReasonCodes).toHaveLength(7);
  });

  it("shows the server reason text and link for each code from the contract", () => {
    render(<EligibilityReasons reasons={allReasons} />);

    const linkPairs: Array<[string, string]> = [
      ["profile_incomplete", "#profile-details"],
      ["documents_pending", "#documents"],
      ["documents_rejected", "#documents"],
      ["engagement_type_not_verified", "#engagement-type"],
      ["medical_book_missing", "#medical-book"],
      ["account_blocked", "#blocking"],
      ["rating_blocked", "#rating"],
    ];

    for (const [reason, href] of linkPairs) {
      const item = document.querySelector(`li[data-reason="${reason}"]`);
      expect(item).not.toBeNull();
      const info = eligibilityReasonDetails[reason as keyof typeof eligibilityReasonDetails];
      expect(item).toHaveTextContent(info.text);
      expect(within(item as HTMLElement).getByRole("link")).toHaveAttribute("href", href);
    }
  });

  it("does not show hidden raw codes as the only explanation and keeps unknown reasons readable", () => {
    render(<EligibilityReasons reasons={["unexpected_reason"]} />);
    expect(screen.getByText("Профиль требует проверки.")).toBeInTheDocument();
    expect(screen.getByText("(unexpected_reason)")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
