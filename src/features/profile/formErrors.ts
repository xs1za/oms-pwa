import type { ApiError } from "../../api/errors";
import { isApiError } from "../../api/http";

export const networkErrorMessage = "Не удалось связаться с сервером. Проверьте подключение и повторите попытку.";
export const genericFormErrorMessage = "Не удалось выполнить запрос. Повторите попытку позже.";

export function isNetworkError(error: unknown): boolean {
  return isApiError(error) && error.code === "unknown_error" && error.httpStatus === 0;
}

export function describeFormError(error: unknown): string {
  if (isNetworkError(error)) return networkErrorMessage;
  if (isApiError(error)) {
    if (error.code === "performer_service_unavailable" || error.code === "people_service_unavailable") {
      return "Сервис временно недоступен. Попробуйте позже.";
    }
    if (error.code === "performer_profile_sync_pending") {
      return "Профиль исполнителя ещё синхронизируется. Попробуйте позже.";
    }
    if (error.httpStatus === 429) {
      return "Слишком много попыток. Повторите попытку позже.";
    }
    if (error.code === "unknown_error") return genericFormErrorMessage;
    if (error.code === "performer_account_not_linked") {
      return "Учётная запись ещё не привязана к профилю исполнителя. Повторите попытку позже.";
    }
    return error.message;
  }
  return genericFormErrorMessage;
}

type FieldMatch = {
  field: string;
  pattern: RegExp;
};

function findPatternField(message: string, patterns: readonly FieldMatch[]): string | null {
  const lower = message.toLowerCase();
  for (const { field, pattern } of patterns) {
    if (pattern.test(lower)) return field;
  }
  return null;
}

function resolveField(error: ApiError, fields: readonly string[], patterns: readonly FieldMatch[]): string | null {
  if (error.field && fields.includes(error.field)) return error.field;
  const lowerMessage = error.message.toLowerCase();
  for (const field of fields) {
    if (new RegExp(`^${field.toLowerCase()}\\b`).test(lowerMessage)) return field;
  }
  for (const field of fields) {
    if (lowerMessage.includes(field.toLowerCase())) return field;
  }
  return findPatternField(error.message, patterns);
}

const documentFields = [
  "document_type",
  "passport_kind",
  "issuing_country_code",
  "document_number",
  "issued_at",
  "valid_from",
  "valid_to",
  "is_primary",
] as const;
export type DocumentField = (typeof documentFields)[number];

const documentPatterns: readonly FieldMatch[] = [
  { field: "document_type", pattern: /\bpassport or name_change_certificate\b|\bunsupported document type\b/ },
  { field: "passport_kind", pattern: /\bpassport kind\b|\bnational, foreign or other\b/ },
  { field: "issuing_country_code", pattern: /\biso 3166-1 alpha-2\b/ },
  {
    field: "document_number",
    pattern: /\bpassport number\b|\bcertificate number\b|\bname change certificate number\b|\bdocument number\b/,
  },
  { field: "issued_at", pattern: /\bissued_at\b|\byyyy-mm-dd\b/ },
  { field: "valid_from", pattern: /\bvalid_from\b/ },
  { field: "valid_to", pattern: /\bvalid_to\b/ },
  { field: "is_primary", pattern: /\bis_primary\b/ },
];

export function resolveDocumentErrorField(error: ApiError): DocumentField | null {
  const field = resolveField(error, documentFields, documentPatterns);
  return field !== null && (documentFields as readonly string[]).includes(field) ? (field as DocumentField) : null;
}

const identifierFields = ["identifier_type", "identifier_value", "country_code"] as const;
export type IdentifierField = (typeof identifierFields)[number];

const identifierPatterns: readonly FieldMatch[] = [
  { field: "identifier_type", pattern: /\binn or snils\b|\bidentifier_type\b/ },
  { field: "country_code", pattern: /\bcountry_code\b|\bcountry code\b/ },
  {
    field: "identifier_value",
    pattern: /\binn\b|\bsnils\b|\bchecksum\b|\bdigits\b|\bidentifier_value\b/,
  },
];

export function resolveIdentifierErrorField(error: ApiError): IdentifierField | null {
  if (error.field && (identifierFields as readonly string[]).includes(error.field)) {
    return error.field as IdentifierField;
  }
  const field = resolveField(error, identifierFields, identifierPatterns);
  if (field === null && error.code === "invalid_identifier") {
    // INN/SNILS format and checksum errors never name a field in OMS2; they belong to identifier_value.
    return "identifier_value";
  }
  return field !== null && (identifierFields as readonly string[]).includes(field)
    ? (field as IdentifierField)
    : null;
}

export type EngagementTypeField = "engagement_type";

export function resolveEngagementTypeErrorField(error: ApiError): EngagementTypeField | null {
  if (error.field === "engagement_type") return "engagement_type";
  if (error.message.toLowerCase().includes("engagement_type")) return "engagement_type";
  if (error.code === "invalid_engagement_type" || error.code === "validation_error") return "engagement_type";
  return null;
}
