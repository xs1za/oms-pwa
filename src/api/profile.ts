import { ApiClient } from "./http";
import type {
  DocumentCreate,
  EngagementType,
  IdentifierType,
  MeDocument,
  MeEngagementTypeUpdate,
  MeEngagementTypeUpdated,
  MeIdentifier,
  MeIdentifierUpsertInput,
  MePerformerProfile,
} from "./profile.types";

export type {
  BookingEligibility,
  BookingEligibilityReason,
  DocumentCreate,
  DocumentStatus,
  DocumentType,
  DocumentVerificationStatus,
  EligibilityReasonCode,
  EngagementType,
  EngagementTypeValidationStatus,
  FunnelStage,
  GeneratedBookingEligibilityReason,
  IdentifierStatus,
  IdentifierType,
  IdentifierVerificationStatus,
  MedicalBookStatus,
  MeDocument,
  MeEngagementTypeUpdate,
  MeEngagementTypeUpdated,
  MeIdentifier,
  MeIdentifierUpsert,
  MeIdentifierUpsertInput,
  MePerformerProfile,
  PassportKind,
} from "./profile.types";

export function getPerformerProfile(client?: ApiClient, signal?: AbortSignal): Promise<MePerformerProfile> {
  return (client ?? new ApiClient()).request<MePerformerProfile>("/v1/me/performer-profile", {
    auth: "required",
    signal,
  });
}

export function createMeDocument(
  payload: DocumentCreate,
  client?: ApiClient,
  signal?: AbortSignal,
): Promise<MeDocument> {
  return (client ?? new ApiClient()).request<MeDocument>("/v1/me/documents", {
    method: "POST",
    auth: "required",
    body: payload,
    signal,
  });
}

export function upsertMeIdentifier(
  identifierType: IdentifierType,
  payload: MeIdentifierUpsertInput,
  client?: ApiClient,
  signal?: AbortSignal,
): Promise<MeIdentifier> {
  return (client ?? new ApiClient()).request<MeIdentifier>(
    `/v1/me/identifiers/${encodeURIComponent(identifierType)}`,
    {
      method: "PUT",
      auth: "required",
      body: payload,
      signal,
    },
  );
}

export function updateMeEngagementType(
  engagementType: EngagementType,
  client?: ApiClient,
  signal?: AbortSignal,
): Promise<MeEngagementTypeUpdated> {
  const payload: MeEngagementTypeUpdate = { engagement_type: engagementType };
  return (client ?? new ApiClient()).request<MeEngagementTypeUpdated>(
    "/v1/me/performer-profile/engagement-type",
    {
      method: "PUT",
      auth: "required",
      body: payload,
      signal,
    },
  );
}
