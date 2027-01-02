import { render } from "@testing-library/react";
import { App } from "../../src/app/App";
import { AppProviders } from "../../src/app/providers";

export const apiBase = "https://api.test";

export function renderAppAt(path: string) {
  window.history.replaceState({}, "", path);
  return render(
    <AppProviders>
      <App />
    </AppProviders>,
  );
}

export function buildTokenResponse(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    access_token: "access-marker",
    token_type: "bearer",
    expires_at: "2099-12-24T10:00:00Z",
    refresh_token: "refresh-marker",
    refresh_expires_at: "2099-12-31T10:00:00Z",
    ...overrides,
  };
}

export function buildMe(roles: string[] = ["performer"]) {
  return {
    user_id: "user-1",
    person_id: "1234",
    roles,
    scopes: [],
    display_name: "Иван Петров",
    organization_id: null,
    is_active: true,
  };
}

export function buildProfile(
  canBook: boolean,
  reasons: string[] = canBook ? [] : ["documents_pending", "engagement_type_not_verified"],
) {
  return {
    person_id: "1234",
    display_name: "Иван Петров",
    phone: "+79991234567",
    email: "ivan@example.com",
    engagement_type: "self_employed",
    engagement_type_validation_status: "pending",
    medical_book_status: "none",
    funnel_stage: "PERFORMER_DOCS_PENDING",
    rating: 4,
    rating_max: 5,
    booking_blocked: false,
    block_reason: null,
    booking_eligibility: { can_book: canBook, reasons },
    missing_documents: [],
    documents: [],
    identifiers: [],
    updated_at: "2026-12-24T10:00:00Z",
  };
}
