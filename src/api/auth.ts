import type { components } from "./generated/openapi";
import { getRefreshToken } from "../auth/session";
import { ApiClient, type ApiResponse } from "./http";

export type UserLogin = components["schemas"]["UserLogin"];
export type TokenResponse = components["schemas"]["TokenResponse"];
export type RegistrationChallengeRequest = components["schemas"]["RegistrationChallengeRequest"];
export type RegistrationChallengeResponse = components["schemas"]["RegistrationChallengeResponse"];
export type CodeConfirm = components["schemas"]["CodeConfirm"];
export type RegistrationTicketResponse = components["schemas"]["RegistrationTicketResponse"];
export type RegistrationComplete = components["schemas"]["RegistrationComplete"];
export type RegistrationResponse = components["schemas"]["RegistrationResponse"];
export type AuthMe = components["schemas"]["AuthMe"];
export type PasswordResetRequest = components["schemas"]["PasswordResetRequest"];
export type PasswordResetResponse = components["schemas"]["PasswordResetResponse"];
export type PasswordResetConfirm = components["schemas"]["PasswordResetConfirm"];
export type LogoutRequest = components["schemas"]["LogoutRequest"];
export type ConsentInput = components["schemas"]["ConsentInput"];

export type ConsentCode = "personal_data_processing" | "self_employed_terms" | "offer_notifications";

/**
 * Consent versions are taken from the contract example in
 * platform/docs/PERFORMER_PWA_API_CONTRACT.md §4.1 and the public OpenAPI
 * RegistrationComplete example. Do not change them on the client without a
 * contract update.
 */
export const consentVersions: Readonly<Record<ConsentCode, string>> = Object.freeze({
  personal_data_processing: "2026-05-01",
  self_employed_terms: "2026-05-01",
  offer_notifications: "2026-05-01",
});

export type RegistrationConsentChoices = {
  personalDataProcessing: boolean;
  selfEmployedTerms: boolean;
  offerNotifications: boolean;
};

export function buildRegistrationConsents(choices: RegistrationConsentChoices): ConsentInput[] {
  const entries: Array<{ code: ConsentCode; accepted: boolean }> = [
    { code: "personal_data_processing", accepted: choices.personalDataProcessing },
    { code: "self_employed_terms", accepted: choices.selfEmployedTerms },
    { code: "offer_notifications", accepted: choices.offerNotifications },
  ];
  return entries.map(({ code, accepted }) => ({
    code,
    version: consentVersions[code],
    accepted,
  }));
}

const registrationLocale: NonNullable<RegistrationChallengeRequest["locale"]> = "ru-RU";

function resolveClient(client?: ApiClient): ApiClient {
  return client ?? new ApiClient();
}

export function startRegistrationPhoneVerification(
  phone: string,
  client?: ApiClient,
  signal?: AbortSignal,
): Promise<RegistrationChallengeResponse> {
  return resolveClient(client).request<RegistrationChallengeResponse>(
    "/v1/auth/registration/phone-verifications",
    {
      method: "POST",
      auth: "anonymous",
      body: { phone, locale: registrationLocale } satisfies RegistrationChallengeRequest,
      signal,
    },
  );
}

export function confirmRegistrationPhoneVerification(
  challengeId: string,
  code: string,
  client?: ApiClient,
  signal?: AbortSignal,
): Promise<RegistrationTicketResponse> {
  return resolveClient(client).request<RegistrationTicketResponse>(
    `/v1/auth/registration/phone-verifications/${encodeURIComponent(challengeId)}/confirm`,
    {
      method: "POST",
      auth: "anonymous",
      body: { code } satisfies CodeConfirm,
      signal,
    },
  );
}

export function completeRegistration(
  payload: RegistrationComplete,
  idempotencyKey: string,
  client?: ApiClient,
  signal?: AbortSignal,
): Promise<RegistrationResponse> {
  return resolveClient(client).request<RegistrationResponse>("/v1/auth/registration", {
    method: "POST",
    auth: "anonymous",
    body: payload,
    idempotencyKey,
    signal,
  });
}

export function loginWithPassword(
  username: string,
  password: string,
  client?: ApiClient,
  signal?: AbortSignal,
): Promise<TokenResponse> {
  return resolveClient(client).request<TokenResponse>("/v1/auth/token", {
    method: "POST",
    auth: "anonymous",
    body: { username, password } satisfies UserLogin,
    signal,
  });
}

export function getAuthMe(client?: ApiClient, signal?: AbortSignal): Promise<AuthMe> {
  return resolveClient(client).request<AuthMe>("/v1/auth/me", { auth: "required", signal });
}

async function readLogoutBody(): Promise<LogoutRequest | undefined> {
  try {
    const refreshToken = await getRefreshToken();
    return refreshToken ? { refresh_token: refreshToken } : undefined;
  } catch {
    return undefined;
  }
}

export async function logoutSession(client?: ApiClient): Promise<ApiResponse<void>> {
  const body = await readLogoutBody();
  return resolveClient(client).requestWithResponse<void>("/v1/auth/logout", {
    method: "POST",
    auth: "required",
    ...(body ? { body } : {}),
    replayAfterRefresh: true,
    bodyAfterRefresh: readLogoutBody,
  });
}

export function startPasswordReset(
  phone: string,
  client?: ApiClient,
  signal?: AbortSignal,
): Promise<PasswordResetResponse> {
  return resolveClient(client).request<PasswordResetResponse>("/v1/auth/password-reset/requests", {
    method: "POST",
    auth: "anonymous",
    body: { phone } satisfies PasswordResetRequest,
    signal,
  });
}

export function confirmPasswordReset(
  payload: PasswordResetConfirm,
  client?: ApiClient,
  signal?: AbortSignal,
): Promise<void> {
  return resolveClient(client).request<void>("/v1/auth/password-reset/confirm", {
    method: "POST",
    auth: "anonymous",
    body: payload,
    signal,
  });
}
