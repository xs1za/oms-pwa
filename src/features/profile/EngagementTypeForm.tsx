import { useRef, useState, type FormEvent } from "react";
import { isApiError } from "../../api/http";
import {
  updateMeEngagementType,
  type EngagementType,
  type EngagementTypeValidationStatus,
  type MeEngagementTypeUpdated,
} from "../../api/profile";
import { useOptionalToast } from "../../ui/toast/ToastProvider";
import { describeFormError, resolveEngagementTypeErrorField, type EngagementTypeField } from "./formErrors";

export type EngagementTypeFormProps = {
  currentType?: EngagementType | null;
  validationStatus?: EngagementTypeValidationStatus;
  onProfileChanged?: () => Promise<void> | void;
  onUpdated?: (result: MeEngagementTypeUpdated) => void;
  disabled?: boolean;
};

export const engagementTypeLabels: Record<EngagementType, string> = {
  self_employed: "Самозанятость",
  gph: "ГПХ",
};

export const engagementValidationStatusLabels: Record<EngagementTypeValidationStatus, string> = {
  pending: "На проверке",
  verified: "Подтверждён",
  rejected: "Отклонён",
};

export function EngagementTypeForm({
  currentType = null,
  validationStatus,
  onProfileChanged,
  onUpdated,
  disabled = false,
}: EngagementTypeFormProps) {
  const showToast = useOptionalToast();
  const [selected, setSelected] = useState<EngagementType>(currentType ?? "self_employed");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyRef.current || disabled) return;
    busyRef.current = true;
    setBusy(true);
    setFieldError(null);
    setGeneralError(null);
    try {
      const updated = await updateMeEngagementType(selected);
      showToast("Тип занятости сохранён.");
      onUpdated?.(updated);
      await onProfileChanged?.();
    } catch (error) {
      if (isApiError(error)) {
        if (error.code === "invalid_engagement_type" || error.code === "validation_error") {
          const field: EngagementTypeField | null = resolveEngagementTypeErrorField(error);
          if (field) {
            setFieldError(error.message);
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

  return (
    <form className="auth-form profile-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
      {generalError ? (
        <div className="auth-alert" role="alert">
          <p>{generalError}</p>
        </div>
      ) : null}

      <fieldset className="auth-fieldset" disabled={busy || disabled}>
        <div className="form-field">
          <label htmlFor="profile-engagement-type-select">Тип занятости</label>
          <select
            id="profile-engagement-type-select"
            name="engagement_type"
            value={selected}
            onChange={(event) => {
              setSelected(event.target.value as EngagementType);
              setFieldError(null);
            }}
            aria-invalid={Boolean(fieldError)}
            aria-describedby={fieldError ? "engagement-type-error" : "engagement-type-hint"}
          >
            <option value="self_employed">{engagementTypeLabels.self_employed}</option>
            <option value="gph">{engagementTypeLabels.gph}</option>
          </select>
          <p className="field-hint" id="engagement-type-hint">
            После выбора тип занятости получает статус «на проверке» (pending) до подтверждения оператором.
            {currentType && validationStatus ? ` Сейчас указан тип «${engagementTypeLabels[currentType]}», статус проверки: ${engagementValidationStatusLabels[validationStatus]}.` : ""}
          </p>
          {fieldError ? (
            <p className="field-error" id="engagement-type-error" role="alert">
              {fieldError}
            </p>
          ) : null}
        </div>

        <button className="button button--secondary" type="submit" disabled={busy || disabled} aria-busy={busy}>
          {busy ? "Сохраняем тип занятости…" : "Сохранить тип занятости"}
        </button>
      </fieldset>
    </form>
  );
}
