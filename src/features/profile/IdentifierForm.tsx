import { useRef, useState, type FormEvent } from "react";
import { isApiError } from "../../api/http";
import {
  upsertMeIdentifier,
  type IdentifierType,
} from "../../api/profile";
import { useOptionalToast } from "../../ui/toast/ToastProvider";
import {
  describeFormError,
  resolveIdentifierErrorField,
  type IdentifierField,
} from "./formErrors";

export type IdentifierFormProps = {
  onProfileChanged?: () => Promise<void> | void;
  disabled?: boolean;
};

function clearError(errors: Partial<Record<IdentifierField, string>>, field: IdentifierField) {
  if (!errors[field]) return errors;
  return { ...errors, [field]: undefined };
}

export function IdentifierForm({ onProfileChanged, disabled = false }: IdentifierFormProps) {
  const showToast = useOptionalToast();
  const [identifierType, setIdentifierType] = useState<IdentifierType>("inn");
  const [identifierValue, setIdentifierValue] = useState("");
  const [countryCode, setCountryCode] = useState("RU");
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<IdentifierField, string>>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyRef.current || disabled) return;
    const errors: Partial<Record<IdentifierField, string>> = {};
    if (!identifierValue.trim()) {
      errors.identifier_value = identifierType === "inn" ? "Укажите ИНН." : "Укажите СНИЛС.";
    }
    if (!countryCode.trim()) errors.country_code = "Укажите код страны (RU).";
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setGeneralError(null);
      return;
    }

    const payload = {
      identifier_value: identifierValue.trim(),
      country_code: countryCode.trim().toUpperCase(),
    };

    busyRef.current = true;
    setBusy(true);
    setFieldErrors({});
    setGeneralError(null);
    try {
      await upsertMeIdentifier(identifierType, payload);
      showToast("Идентификатор сохранён.");
      setIdentifierValue("");
      await onProfileChanged?.();
    } catch (error) {
      if (isApiError(error)) {
        if (error.code === "invalid_identifier" || error.code === "validation_error") {
          const field = resolveIdentifierErrorField(error);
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

  const errorId = (field: IdentifierField) => `identifier-${field}-error`;
  const fieldAria = (field: IdentifierField) => ({
    "aria-invalid": Boolean(fieldErrors[field]),
    "aria-describedby": fieldErrors[field] ? errorId(field) : undefined,
  });
  const renderError = (field: IdentifierField) =>
    fieldErrors[field] ? (
      <p className="field-error" id={errorId(field)} role="alert">
        {fieldErrors[field]}
      </p>
    ) : null;

  return (
    <form className="auth-form profile-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
      {generalError ? (
        <div className="auth-alert" role="alert">
          <p>{generalError}</p>
        </div>
      ) : null}

      <fieldset className="auth-fieldset" disabled={busy || disabled}>
        <div className="form-field">
          <label htmlFor="identifier-type">Тип идентификатора</label>
          <select
            id="identifier-type"
            name="identifier_type"
            value={identifierType}
            onChange={(event) => {
              setIdentifierType(event.target.value as IdentifierType);
              setFieldErrors((current) => clearError(current, "identifier_type"));
            }}
            {...fieldAria("identifier_type")}
          >
            <option value="inn">ИНН</option>
            <option value="snils">СНИЛС</option>
          </select>
          {renderError("identifier_type")}
        </div>

        <div className="form-field">
          <label htmlFor="identifier-country-code">Код страны</label>
          <input
            id="identifier-country-code"
            name="country_code"
            type="text"
            autoComplete="off"
            value={countryCode}
            onChange={(event) => {
              setCountryCode(event.target.value);
              setFieldErrors((current) => clearError(current, "country_code"));
            }}
            {...fieldAria("country_code")}
            required
          />
          {renderError("country_code")}
        </div>

        <div className="form-field">
          <label htmlFor="identifier-value">
            {identifierType === "inn" ? "ИНН" : "СНИЛС"}
          </label>
          <input
            id="identifier-value"
            name="identifier_value"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={identifierValue}
            onChange={(event) => {
              setIdentifierValue(event.target.value);
              setFieldErrors((current) => clearError(current, "identifier_value"));
            }}
            {...fieldAria("identifier_value")}
            required
          />
          {renderError("identifier_value")}
        </div>

        <button className="button button--secondary" type="submit" disabled={busy || disabled} aria-busy={busy}>
          {busy ? "Сохраняем идентификатор…" : "Сохранить идентификатор"}
        </button>
      </fieldset>
    </form>
  );
}
