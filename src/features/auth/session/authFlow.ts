import type { TokenResponse } from "../../../auth/session";
import { clearSession, setSession } from "../../../auth/session";
import { getAuthMe, type AuthMe } from "../../../api/auth";
import { isApiError } from "../../../api/http";
import { getPerformerProfile, type MePerformerProfile } from "../../../api/profile";

export const profileSyncRetryDelayMs = 5_000;
export const profileSyncMaxRetries = 3;

export type AuthDestination = "/profile" | "/shifts";

export type AuthFlowErrorCode =
  | "performer_role_required"
  | "performer_account_not_linked"
  | "performer_profile_sync_pending";

export class AuthFlowError extends Error {
  readonly code: AuthFlowErrorCode;
  readonly httpStatus: number;

  constructor(code: AuthFlowErrorCode, message: string, httpStatus: number) {
    super(message);
    this.name = "AuthFlowError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export function isAuthFlowError(error: unknown): error is AuthFlowError {
  return error instanceof AuthFlowError;
}

function abortError(signal?: AbortSignal): Error {
  if (signal?.reason instanceof Error) return signal.reason;
  return new DOMException("The operation was aborted", "AbortError");
}

export async function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw abortError(signal);
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(abortError(signal));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export type ProfileRetryOptions = {
  loadProfile?: (signal?: AbortSignal) => Promise<MePerformerProfile>;
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>;
  signal?: AbortSignal;
};

export async function getPerformerProfileWithRetry(
  options: ProfileRetryOptions = {},
): Promise<MePerformerProfile> {
  const loadProfile = options.loadProfile ?? ((signal?: AbortSignal) => getPerformerProfile(undefined, signal));
  const wait = options.wait ?? delay;
  let retries = 0;
  for (;;) {
    try {
      return await loadProfile(options.signal);
    } catch (error) {
      if (!isApiError(error) || error.code !== "performer_profile_sync_pending") throw error;
      if (retries >= profileSyncMaxRetries) {
        throw new AuthFlowError(
          "performer_profile_sync_pending",
          "Performer profile synchronization is still pending",
          409,
        );
      }
      retries += 1;
      await wait(profileSyncRetryDelayMs, options.signal);
    }
  }
}

export type CompleteSignInOptions = ProfileRetryOptions & {
  loadMe?: (signal?: AbortSignal) => Promise<AuthMe>;
};

export type CompletedSignIn = {
  me: AuthMe;
  profile: MePerformerProfile;
  destination: AuthDestination;
};

export async function completePerformerSignIn(
  tokens: TokenResponse,
  options: CompleteSignInOptions = {},
): Promise<CompletedSignIn> {
  const loadMe = options.loadMe ?? ((signal?: AbortSignal) => getAuthMe(undefined, signal));
  await setSession(tokens);

  let me: AuthMe;
  try {
    me = await loadMe(options.signal);
  } catch (error) {
    await clearSession().catch(() => undefined);
    throw error;
  }

  if (!Array.isArray(me.roles) || !me.roles.includes("performer")) {
    await clearSession().catch(() => undefined);
    throw new AuthFlowError("performer_role_required", "Performer role is required", 403);
  }

  let profile: MePerformerProfile;
  try {
    profile = await getPerformerProfileWithRetry(options);
  } catch (error) {
    if (isApiError(error) && error.code === "performer_account_not_linked") {
      await clearSession().catch(() => undefined);
      throw new AuthFlowError("performer_account_not_linked", "Performer account is not linked", 403);
    }
    await clearSession().catch(() => undefined);
    throw error;
  }

  if (profile.booking_eligibility?.can_book === true) {
    return { me, profile, destination: "/shifts" };
  }
  return { me, profile, destination: "/profile" };
}
