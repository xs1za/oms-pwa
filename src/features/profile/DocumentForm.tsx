import { useRef, useState, type FormEvent } from "react";
import { isApiError } from "../../api/http";
import { createMeDocument, type DocumentCreate, type DocumentType, type PassportKind } from "../../api/profile";
import { useOptionalToast } from "../../ui/toast/ToastProvider";
import {
  describeFormError,
  resolveDocumentErrorField,
  type DocumentField,
} from "./formErrors";

export type DocumentFormProps = {
  onProfileChanged?: () => Promise<void> | void;
  disabled?: boolean;
};

const defaultPassportKind: PassportKind = "national";

function clearError(errors: Partial<Record<DocumentField, string>>, field: DocumentField) {
  if (!errors[field]) return errors;
  return { ...errors, [field]: undefined };
}

export function DocumentForm({ onProfileChanged, disabled = false }: DocumentFormProps) {
  const showToast = useOptionalToast();
  const [documentType, setDocumentType] = useState<DocumentType>("passport");
  const [passportKind, setPassportKind] = useState<PassportKind | "">(defaultPassportKind);
  const [issuingCountryCode, setIssuingCountryCode] = useState("RU");
  const [documentNumber, setDocumentNumber] = useState("");
  const [issuedAt, setIssuedAt] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [validTo, setValidTo] = useState("");
  const [isPrimary, setIsPrimary] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<DocumentField, string>>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const isCertificate = documentType === "name_change_certificate";

  const handleDocumentTypeChange = (next: DocumentType) => {
    setDocumentType(next);
    if (next === "name_change_certificate") {
      setPassportKind("");
      setIsPrimary(false);
      setFieldErrors((current) => ({
        ...clearError(current, "passport_kind"),
        ...clearError(current, "is_primary"),
        ...clearError(current, "valid_from"),
      }));
    } else if (!passportKind) {
      setPassportKind(defaultPassportKind);
    }
  };

  const validate = (): Partial<Record<DocumentField, string>> => {
    const errors: Partial<Record<DocumentField, string>> = {};
    if (!issuingCountryCode.trim()) errors.issuing_country_code = "Укажите код страны выдачи (ISO-2).";
    if (!documentNumber.trim()) errors.document_number = "Укажите номер документа.";
    if (!issuedAt) errors.issued_at = "Укажите дату выдачи.";
    if (!isCertificate) {
      if (!passportKind) errors.passport_kind = "Выберите вид паспорта.";
      if (!validFrom) errors.valid_from = "Укажите дату начала действия паспорта.";
    }
    return errors;
  };

  const resetForm = () => {
    setDocumentType("passport");
    setPassportKind(defaultPassportKind);
    setIssuingCountryCode("RU");
    setDocumentNumber("");
    setIssuedAt("");
    setValidFrom("");
    setValidTo("");
    setIsPrimary(false);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyRef.current || disabled) return;
    const errors = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setGeneralError(null);
      return;
    }

    const payload: DocumentCreate = {
      document_type: documentType,
      passport_kind: isCertificate ? null : passportKind || null,
      issuing_country_code: issuingCountryCode.trim().toUpperCase(),
      document_number: documentNumber.trim(),
      issued_at: issuedAt,
      valid_from: validFrom ? validFrom : null,
      valid_to: validTo ? validTo : null,
      is_primary: isCertificate ? false : isPrimary,
    };

    busyRef.current = true;
    setBusy(true);
    setFieldErrors({});
    setGeneralError(null);
    try {
      await createMeDocument(payload);
      showToast("Документ добавлен.");
      resetForm();
      await onProfileChanged?.();
    } catch (error) {
      if (isApiError(error)) {
        if (error.code === "invalid_document" || error.code === "validation_error") {
          const field = resolveDocumentErrorField(error);
          if (field) {
            setFieldErrors({ [field]: error.message });
            return;
          }
        }
      }
      setGeneralError(describeFormError(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const errorId = (field: DocumentField) => `document-${field}-error`;
  const fieldAria = (field: DocumentField, hintId?: string) => {
    const ids: string[] = [];
    if (hintId) ids.push(hintId);
    if (fieldErrors[field]) ids.push(errorId(field));
    return {
      "aria-invalid": Boolean(fieldErrors[field]),
      "aria-describedby": ids.length > 0 ? ids.join(" ") : undefined,
    };
  };
  const renderError = (field: DocumentField) =>
    fieldErrors[field] ? (
      <p className="field-error" id={errorId(field)} role="alert">
        {fieldErrors[field]}
      </p>
    ) : null;

  return (
    <form className="auth-form profile-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
      <p className="field-hint" id="document-scan-hint">
        Сканы не загружаются: OMS2 хранит только метаданные и зашифрованный номер документа. Проверку выполняет
        оператор.
      </p>

      {generalError ? (
        <div className="auth-alert" role="alert">
          <p>{generalError}</p>
        </div>
      ) : null}

      <fieldset className="auth-fieldset" disabled={busy || disabled}>
        <div className="form-field">
          <label htmlFor="document-document-type">Тип документа</label>
          <select
            id="document-document-type"
            name="document_type"
            value={documentType}
            onChange={(event) => handleDocumentTypeChange(event.target.value as DocumentType)}
            {...fieldAria("document_type")}
          >
            <option value="passport">Паспорт</option>
            <option value="name_change_certificate">Свидетельство о смене имени</option>
          </select>
          {renderError("document_type")}
        </div>

        <div className="form-field">
          <label htmlFor="document-passport-kind">Вид паспорта</label>
          <select
            id="document-passport-kind"
            name="passport_kind"
            value={isCertificate ? "" : passportKind}
            disabled={isCertificate}
            aria-disabled={isCertificate}
            onChange={(event) => {
              setPassportKind(event.target.value as PassportKind | "");
              setFieldErrors((current) => clearError(current, "passport_kind"));
            }}
            {...fieldAria("passport_kind", isCertificate ? "document-passport-kind-hint" : undefined)}
          >
            {isCertificate ? <option value="">Не применяется для свидетельства</option> : null}
            {!isCertificate ? (
              <>
                <option value="national">Национальный</option>
                <option value="foreign">Иностранный</option>
                <option value="other">Другой</option>
              </>
            ) : null}
          </select>
          {isCertificate ? (
            <p className="field-hint" id="document-passport-kind-hint">
              Для свидетельства о смене имени поле вида паспорта недоступно; в запрос уходит null.
            </p>
          ) : null}
          {renderError("passport_kind")}
        </div>

        <div className="form-field">
          <label htmlFor="document-issuing-country">Код страны выдачи (ISO-2)</label>
          <input
            id="document-issuing-country"
            name="issuing_country_code"
            type="text"
            autoComplete="off"
            placeholder="RU"
            value={issuingCountryCode}
            onChange={(event) => {
              setIssuingCountryCode(event.target.value);
              setFieldErrors((current) => clearError(current, "issuing_country_code"));
            }}
            {...fieldAria("issuing_country_code")}
            required
          />
          {renderError("issuing_country_code")}
        </div>

        <div className="form-field">
          <label htmlFor="document-number">Номер документа</label>
          <input
            id="document-number"
            name="document_number"
            type="text"
            autoComplete="off"
            value={documentNumber}
            onChange={(event) => {
              setDocumentNumber(event.target.value);
              setFieldErrors((current) => clearError(current, "document_number"));
            }}
            {...fieldAria("document_number")}
            required
          />
          {renderError("document_number")}
        </div>

        <div className="form-field">
          <label htmlFor="document-issued-at">Дата выдачи</label>
          <input
            id="document-issued-at"
            name="issued_at"
            type="date"
            value={issuedAt}
            onChange={(event) => {
              setIssuedAt(event.target.value);
              setFieldErrors((current) => clearError(current, "issued_at"));
            }}
            {...fieldAria("issued_at")}
            required
          />
          {renderError("issued_at")}
        </div>

        <div className="form-field">
          <label htmlFor="document-valid-from">Действует с</label>
          <input
            id="document-valid-from"
            name="valid_from"
            type="date"
            value={validFrom}
            onChange={(event) => {
              setValidFrom(event.target.value);
              setFieldErrors((current) => clearError(current, "valid_from"));
            }}
            {...fieldAria("valid_from", !isCertificate ? "document-valid-from-hint" : undefined)}
            required={!isCertificate}
          />
          {!isCertificate ? (
            <p className="field-hint" id="document-valid-from-hint">
              Обязательно для паспорта, формат ГГГГ-ММ-ДД.
            </p>
          ) : null}
          {renderError("valid_from")}
        </div>

        <div className="form-field">
          <label htmlFor="document-valid-to">Действует по</label>
          <input
            id="document-valid-to"
            name="valid_to"
            type="date"
            value={validTo}
            onChange={(event) => {
              setValidTo(event.target.value);
              setFieldErrors((current) => clearError(current, "valid_to"));
            }}
            {...fieldAria("valid_to")}
          />
          {renderError("valid_to")}
        </div>

        <div className="form-field">
          <label className="consent-option">
            <input
              type="checkbox"
              name="is_primary"
              checked={isCertificate ? false : isPrimary}
              disabled={isCertificate}
              onChange={(event) => {
                setIsPrimary(event.target.checked);
                setFieldErrors((current) => clearError(current, "is_primary"));
              }}
              {...fieldAria("is_primary")}
            />
            <span>Основной документ (is_primary)</span>
          </label>
          {renderError("is_primary")}
        </div>

        <button className="button button--secondary" type="submit" disabled={busy || disabled} aria-busy={busy}>
          {busy ? "Сохраняем документ…" : "Добавить документ"}
        </button>
      </fieldset>
    </form>
  );
}
