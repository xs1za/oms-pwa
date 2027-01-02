import type { components } from "./generated/openapi";

export type MePerformerProfile = components["schemas"]["MePerformerProfile"];
export type BookingEligibility = components["schemas"]["BookingEligibility"];
export type GeneratedBookingEligibilityReason = BookingEligibility["reasons"][number];
/**
 * The generated BookingEligibility schema does not list medical_book_missing yet,
 * while the public contract and OMS2 responses include it. Keep the extension
 * local so the generated OpenAPI file is never edited by hand.
 */
export type BookingEligibilityReason = GeneratedBookingEligibilityReason | "medical_book_missing";
export type EligibilityReasonCode = BookingEligibilityReason;

export type DocumentCreate = components["schemas"]["DocumentCreate"];
export type MeDocument = components["schemas"]["MeDocument"];
export type DocumentType = DocumentCreate["document_type"];
export type PassportKind = NonNullable<DocumentCreate["passport_kind"]>;
export type DocumentVerificationStatus = MeDocument["verification_status"];
export type DocumentStatus = MeDocument["status"];

export type MeIdentifierUpsert = components["schemas"]["MeIdentifierUpsert"];
/**
 * The form lets the user type country_code so OMS2 can return 422 for an
 * unsupported country instead of the client silently overwriting input.
 */
export type MeIdentifierUpsertInput = Omit<MeIdentifierUpsert, "country_code"> & { country_code: string };
export type MeIdentifier = components["schemas"]["MeIdentifier"];
export type IdentifierType = MeIdentifier["identifier_type"];
export type IdentifierVerificationStatus = MeIdentifier["verification_status"];
export type IdentifierStatus = MeIdentifier["status"];

export type EngagementType = components["schemas"]["EngagementType"];
export type EngagementTypeValidationStatus = components["schemas"]["EngagementTypeValidationStatus"];
export type MeEngagementTypeUpdate = components["schemas"]["MeEngagementTypeUpdate"];
export type MeEngagementTypeUpdated = components["schemas"]["MeEngagementTypeUpdated"];
export type MedicalBookStatus = components["schemas"]["MedicalBookStatus"];
export type FunnelStage = components["schemas"]["FunnelStage"];
