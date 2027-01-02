import { render } from "@testing-library/react";
import { setSession } from "../../src/auth/session";
import { App } from "../../src/app/App";
import { AppProviders } from "../../src/app/providers";

export const apiBase = "https://api.test";
export const profileUrl = `${apiBase}/v1/me/performer-profile`;
export const documentsUrl = `${apiBase}/v1/me/documents`;
export const engagementTypeUrl = `${apiBase}/v1/me/performer-profile/engagement-type`;
export function identifierUrl(identifierType: string) {
  return `${apiBase}/v1/me/identifiers/${identifierType}`;
}

export function buildProfile(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    person_id: "1234",
    display_name: "Иван Петров",
    phone: "+79991234567",
    email: "ivan@example.com",
    engagement_type: "self_employed",
    engagement_type_validation_status: "pending",
    medical_book_status: "none",
    funnel_stage: "PERFORMER_DOCS_PENDING",
    rating: 4.5,
    rating_max: 5,
    booking_blocked: false,
    block_reason: null,
    booking_eligibility: { can_book: false, reasons: [] },
    missing_documents: [],
    documents: [],
    identifiers: [],
    updated_at: "2026-12-24T10:00:00Z",
    ...overrides,
  };
}

export function buildDocument(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    document_id: "doc-1",
    document_type: "passport",
    passport_kind: "national",
    issuing_country_code: "RU",
    verification_status: "pending",
    status: "pending_verification",
    issued_at: "2020-01-01",
    valid_from: "2020-01-01",
    valid_to: "2030-01-01",
    is_primary: true,
    ...overrides,
  };
}

export function buildIdentifier(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    identifier_id: "ident-1",
    identifier_type: "inn",
    country_code: "RU",
    verification_status: "pending",
    status: "active",
    ...overrides,
  };
}

export async function seedSignedInSession() {
  await setSession({
    access_token: "access-marker",
    refresh_token: "refresh-marker",
    token_type: "bearer",
    expires_at: new Date(Date.now() + 60 * 60_000).toISOString(),
    refresh_expires_at: new Date(Date.now() + 600 * 60_000).toISOString(),
  });
}

export function renderProfile() {
  window.history.replaceState({}, "", "/profile");
  return render(
    <AppProviders>
      <App />
    </AppProviders>,
  );
}
