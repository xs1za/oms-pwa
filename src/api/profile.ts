import type { components } from "./generated/openapi";
import { ApiClient } from "./http";

export type MePerformerProfile = components["schemas"]["MePerformerProfile"];
export type BookingEligibility = components["schemas"]["BookingEligibility"];
export type BookingEligibilityReason = BookingEligibility["reasons"][number];

export function getPerformerProfile(client?: ApiClient, signal?: AbortSignal): Promise<MePerformerProfile> {
  return (client ?? new ApiClient()).request<MePerformerProfile>("/v1/me/performer-profile", {
    auth: "required",
    signal,
  });
}
