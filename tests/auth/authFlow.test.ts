import { describe, expect, it, vi } from "vitest";
import {
  AuthFlowError,
  completePerformerSignIn,
  getPerformerProfileWithRetry,
  profileSyncMaxRetries,
  profileSyncRetryDelayMs,
} from "../../src/features/auth/session/authFlow";
import { ApiError } from "../../src/api/errors";
import type { AuthMe } from "../../src/api/auth";
import type { MePerformerProfile } from "../../src/api/profile";

function profile(canBook: boolean): MePerformerProfile {
  return {
    person_id: "1234",
    display_name: "Иван Петров",
    phone: "+79991234567",
    email: null,
    engagement_type: "self_employed",
    engagement_type_validation_status: "pending",
    medical_book_status: "none",
    funnel_stage: "PERFORMER_DOCS_PENDING",
    rating: 4,
    rating_max: 5,
    booking_blocked: false,
    block_reason: null,
    booking_eligibility: { can_book: canBook, reasons: canBook ? [] : ["documents_pending"] },
    missing_documents: [],
    documents: [],
    identifiers: [],
    updated_at: "2026-12-24T10:00:00Z",
  } as MePerformerProfile;
}

function syncPendingError() {
  return new ApiError("performer_profile_sync_pending", "Profile sync pending", 409);
}

describe("getPerformerProfileWithRetry", () => {
  it("retries performer_profile_sync_pending every 5 seconds up to 3 times and succeeds", async () => {
    const waits: number[] = [];
    let calls = 0;
    const result = await getPerformerProfileWithRetry({
      loadProfile: async () => {
        calls += 1;
        if (calls <= profileSyncMaxRetries) throw syncPendingError();
        return profile(true);
      },
      wait: async (ms) => {
        waits.push(ms);
      },
    });

    expect(result.booking_eligibility.can_book).toBe(true);
    expect(calls).toBe(4);
    expect(waits).toEqual([5000, 5000, 5000]);
    expect(profileSyncRetryDelayMs).toBe(5000);
  });

  it("throws a performer_profile_sync_pending AuthFlowError after the last retry", async () => {
    const wait = vi.fn(async () => undefined);
    const loadProfile = vi.fn(async () => {
      throw syncPendingError();
    });

    await expect(getPerformerProfileWithRetry({ loadProfile, wait })).rejects.toMatchObject({
      code: "performer_profile_sync_pending",
      httpStatus: 409,
    });
    expect(loadProfile).toHaveBeenCalledTimes(profileSyncMaxRetries + 1);
    expect(wait).toHaveBeenCalledTimes(profileSyncMaxRetries);
  });

  it("does not retry other errors", async () => {
    const wait = vi.fn(async () => undefined);
    const loadProfile = vi.fn(async () => {
      throw new ApiError("performer_account_not_linked", "Not linked", 403);
    });

    await expect(getPerformerProfileWithRetry({ loadProfile, wait })).rejects.toMatchObject({
      code: "performer_account_not_linked",
    });
    expect(loadProfile).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });
});

describe("completePerformerSignIn", () => {
  const tokens = {
    access_token: "access-marker",
    refresh_token: "refresh-marker",
    token_type: "bearer" as const,
    expires_at: "2099-12-24T10:00:00Z",
  };

  it("requires the performer role from /auth/me before loading the profile", async () => {
    const loadProfile = vi.fn(async () => profile(true));
    await expect(
      completePerformerSignIn(tokens, {
        loadMe: async (): Promise<AuthMe> => ({
          user_id: "u",
          person_id: "1",
          roles: ["manager"],
          scopes: [],
          display_name: null,
          organization_id: null,
          is_active: true,
        }),
        loadProfile,
      }),
    ).rejects.toBeInstanceOf(AuthFlowError);
    expect(loadProfile).not.toHaveBeenCalled();
  });

  it("maps booking eligibility to destination", async () => {
    const loadMe = async (): Promise<AuthMe> => ({
      user_id: "u",
      person_id: "1",
      roles: ["performer"],
      scopes: [],
      display_name: null,
      organization_id: null,
      is_active: true,
    });

    await expect(
      completePerformerSignIn(tokens, { loadMe, loadProfile: async () => profile(true) }),
    ).resolves.toMatchObject({ destination: "/shifts" });
    await expect(
      completePerformerSignIn(tokens, { loadMe, loadProfile: async () => profile(false) }),
    ).resolves.toMatchObject({ destination: "/profile" });
  });
});
