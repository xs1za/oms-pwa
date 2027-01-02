import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { isApiError } from "../../../api/http";
import {
  confirmPasswordReset,
  startPasswordReset,
  type PasswordResetResponse,
} from "../../../api/auth";
import { useToast } from "../../../ui/toast/ToastProvider";
import { describeAuthError } from "../session/authErrors";
import { clearLocalAuthState } from "../session/clearClientState";
import { isValidPassword, isValidPhoneInput } from "../session/formUtils";
import {
  clearRetryTimer,
  readRetryTimer,
  retryTimerKeys,
  retryTimerMatchesPhone,
  saveRetryTimerSeconds,
  type RetryTimerState,
} from "../session/retryTimers";
import { formatCountdown, useCountdown } from "../session/useCountdown";

type ResetStep = "request" | "confirm";

type ResetRequestInfo = {
  requestId: string;
  expiresAt: string;
  deliveryChannel: string;
  phone: string;
};

type ResetFieldErrors = {
  phone?: string;
  code?: string;
  newPassword?: string;
};

export function PasswordResetPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const [step, setStep] = useState<ResetStep>("request");
  const [requestInfo, setRequestInfo] = useState<ResetRequestInfo | null>(null);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<ResetFieldErrors>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mustRequestNew, setMustRequestNew] = useState(false);
  const [busyAction, setBusyAction] = useState<"request" | "confirm" | null>(null);
  const busyRef = useRef(false);

  const [retryTimer, setRetryTimer] = useState<RetryTimerState | null>(() =>
    readRetryTimer(retryTimerKeys.passwordReset),
  );
  const remainingSeconds = useCountdown(retryTimer?.until ?? null);

  useEffect(() => {
    if (retryTimer !== null && Date.now() >= retryTimer.until) {
      clearRetryTimer(retryTimerKeys.passwordReset);
      setRetryTimer(null);
    }
  }, [remainingSeconds, retryTimer]);

  const timerActive =
    retryTimer !== null &&
    Date.now() < retryTimer.until &&
    remainingSeconds > 0 &&
    retryTimerMatchesPhone(retryTimer, phone);

  const beginAction = (action: NonNullable<typeof busyAction>): boolean => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusyAction(action);
    return true;
  };

  const finishAction = () => {
    busyRef.current = false;
    setBusyAction(null);
  };

  const applyRetryTimer = (seconds: number | null, forPhone?: string) => {
    if (seconds === null) return;
    const normalizedPhone = forPhone?.trim() || undefined;
    const until = saveRetryTimerSeconds(retryTimerKeys.passwordReset, seconds, normalizedPhone);
    if (until === null) {
      clearRetryTimer(retryTimerKeys.passwordReset);
      setRetryTimer(null);
      return;
    }
    setRetryTimer({ until, ...(normalizedPhone ? { phone: normalizedPhone } : {}) });
  };

  const handleRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyRef.current || timerActive) return;
    const trimmedPhone = phone.trim();
    if (!isValidPhoneInput(trimmedPhone)) {
      setFieldErrors({ phone: "Укажите корректный номер телефона, например +79991234567." });
      return;
    }
    if (!beginAction("request")) return;
    setFieldErrors({});
    setGeneralError(null);
    setNotice(null);
    try {
      const response: PasswordResetResponse = await startPasswordReset(trimmedPhone);
      const info: ResetRequestInfo = {
        requestId: response.request_id,
        expiresAt: response.expires_at,
        deliveryChannel: response.delivery_channel,
        phone: trimmedPhone,
      };
      setRequestInfo(info);
      setCode("");
      setNewPassword("");
      setMustRequestNew(false);
      setStep("confirm");
      setNotice("Код подтверждения отправлен по SMS.");
    } catch (error) {
      if (isApiError(error) && (error.httpStatus === 429 || error.code === "sms_limit_exceeded")) {
        applyRetryTimer(error.retryAfterSeconds, trimmedPhone);
      }
      if (isApiError(error) && error.code === "unknown_error" && error.httpStatus === 0) {
        setGeneralError("Не удалось связаться с сервером. Проверьте подключение и повторите попытку.");
        return;
      }
      setGeneralError(describeAuthError(error, "password-reset"));
    } finally {
      finishAction();
    }
  };

  const handleConfirm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyRef.current || mustRequestNew) return;
    const activeRequest = requestInfo;
    if (!activeRequest) {
      setStep("request");
      return;
    }
    const trimmedCode = code.trim();
    const errors: ResetFieldErrors = {};
    if (!/^\d{6}$/.test(trimmedCode)) errors.code = "Введите 6 цифр из SMS.";
    if (!isValidPassword(newPassword)) errors.newPassword = "Пароль должен содержать от 8 до 128 символов.";
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    if (!beginAction("confirm")) return;
    setFieldErrors({});
    setGeneralError(null);
    setNotice(null);
    try {
      await confirmPasswordReset({
        request_id: activeRequest.requestId,
        code: trimmedCode,
        new_password: newPassword,
      });
      setCode("");
      setNewPassword("");
      setPhone("");
      await clearLocalAuthState(queryClient);
      showToast("Пароль изменён. Войдите с новым паролем.");
      navigate("/login", { replace: true });
    } catch (error) {
      if (isApiError(error)) {
        if (error.httpStatus === 429) {
          applyRetryTimer(error.retryAfterSeconds, activeRequest.phone);
        }
        if (error.code === "too_many_attempts") {
          setMustRequestNew(true);
          setGeneralError("Превышено число попыток ввода кода. Запросите новый код.");
          return;
        }
        if (error.code === "reset_request_expired") {
          setMustRequestNew(true);
          setGeneralError("Срок восстановления пароля истёк. Запросите код заново.");
          return;
        }
        if (error.code === "invalid_code") {
          setFieldErrors({ code: "Неверный код. Проверьте код из SMS." });
          return;
        }
        if (error.code === "weak_password") {
          setFieldErrors({ newPassword: "Пароль должен содержать от 8 до 128 символов." });
          return;
        }
        if (error.code === "unknown_error" && error.httpStatus === 0) {
          setGeneralError("Не удалось связаться с сервером. Проверьте подключение и повторите попытку.");
          return;
        }
      }
      setGeneralError(describeAuthError(error, "password-reset"));
    } finally {
      finishAction();
    }
  };

  const startNewRequest = () => {
    if (busyRef.current) return;
    setStep("request");
    setRequestInfo(null);
    setCode("");
    setNewPassword("");
    setMustRequestNew(false);
    setFieldErrors({});
    setGeneralError(null);
    setNotice("Запросите новый код подтверждения.");
  };

  return (
    <section className="auth-card" aria-labelledby="password-reset-title">
      <p className="eyebrow">Кабинет исполнителя</p>
      <h1 id="password-reset-title">Восстановление пароля</h1>

      {generalError ? (
        <div className="auth-alert" role="alert">
          <p>{generalError}</p>
        </div>
      ) : notice ? (
        <p className="auth-notice" role="status">
          {notice}
        </p>
      ) : null}

      {step === "request" ? (
        <form className="auth-form" noValidate onSubmit={(event) => void handleRequest(event)}>
          <p className="lead">Укажите телефон, привязанный к аккаунту. Мы отправим код подтверждения по SMS.</p>
          <fieldset className="auth-fieldset" disabled={busyAction !== null}>
            <div className="form-field">
              <label htmlFor="password-reset-phone">Телефон</label>
              <input
                id="password-reset-phone"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="+79991234567"
                value={phone}
                onChange={(event) => {
                  setPhone(event.target.value);
                  if (fieldErrors.phone) setFieldErrors((current) => ({ ...current, phone: undefined }));
                }}
                aria-invalid={Boolean(fieldErrors.phone)}
                aria-describedby={fieldErrors.phone ? "password-reset-phone-error" : undefined}
                required
              />
              {fieldErrors.phone ? (
                <p className="field-error" id="password-reset-phone-error" role="alert">
                  {fieldErrors.phone}
                </p>
              ) : null}
            </div>
            {timerActive ? (
              <p className="auth-timer" role="status">
                Отправка SMS будет доступна через {formatCountdown(remainingSeconds)}.
              </p>
            ) : null}
            <button
              className="button button--secondary"
              type="submit"
              disabled={busyAction !== null || timerActive}
              aria-busy={busyAction === "request"}
            >
              {busyAction === "request" ? "Отправляем код…" : "Получить код"}
            </button>
          </fieldset>
        </form>
      ) : null}

      {step === "confirm" && requestInfo ? (
        <div className="auth-form">
          <dl className="auth-details">
            <div>
              <dt>Идентификатор запроса</dt>
              <dd>{requestInfo.requestId}</dd>
            </div>
            <div>
              <dt>Действует до</dt>
              <dd>
                <time dateTime={requestInfo.expiresAt}>{requestInfo.expiresAt}</time>
              </dd>
            </div>
            <div>
              <dt>Канал доставки</dt>
              <dd>{requestInfo.deliveryChannel}</dd>
            </div>
          </dl>

          {mustRequestNew ? (
            <div className="auth-actions">
              {timerActive ? (
                <p className="auth-timer" role="status">
                  Отправка SMS будет доступна через {formatCountdown(remainingSeconds)}.
                </p>
              ) : null}
              <button className="button button--secondary" type="button" onClick={startNewRequest}>
                Запросить новый код
              </button>
            </div>
          ) : (
            <form className="auth-form" noValidate onSubmit={(event) => void handleConfirm(event)}>
              <fieldset className="auth-fieldset" disabled={busyAction !== null}>
                <div className="form-field">
                  <label htmlFor="password-reset-code">Код из SMS</label>
                  <input
                    id="password-reset-code"
                    name="code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(event) => {
                      setCode(event.target.value);
                      if (fieldErrors.code) setFieldErrors((current) => ({ ...current, code: undefined }));
                    }}
                    aria-invalid={Boolean(fieldErrors.code)}
                    aria-describedby={fieldErrors.code ? "password-reset-code-error" : undefined}
                    required
                  />
                  {fieldErrors.code ? (
                    <p className="field-error" id="password-reset-code-error" role="alert">
                      {fieldErrors.code}
                    </p>
                  ) : null}
                </div>
                <div className="form-field">
                  <label htmlFor="password-reset-password">Новый пароль</label>
                  <input
                    id="password-reset-password"
                    name="newPassword"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(event) => {
                      setNewPassword(event.target.value);
                      if (fieldErrors.newPassword) {
                        setFieldErrors((current) => ({ ...current, newPassword: undefined }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.newPassword)}
                    aria-describedby={
                      fieldErrors.newPassword
                        ? "password-reset-password-hint password-reset-password-error"
                        : "password-reset-password-hint"
                    }
                    required
                  />
                  <p className="field-hint" id="password-reset-password-hint">
                    От 8 до 128 символов.
                  </p>
                  {fieldErrors.newPassword ? (
                    <p className="field-error" id="password-reset-password-error" role="alert">
                      {fieldErrors.newPassword}
                    </p>
                  ) : null}
                </div>
                {timerActive ? (
                  <p className="auth-timer" role="status">
                    Запрос нового кода будет доступен через {formatCountdown(remainingSeconds)}.
                  </p>
                ) : null}
                <div className="auth-actions">
                  <button
                    className="button button--secondary"
                    type="submit"
                    disabled={busyAction !== null}
                    aria-busy={busyAction === "confirm"}
                  >
                    {busyAction === "confirm" ? "Сохраняем пароль…" : "Изменить пароль"}
                  </button>
                  <button
                    className="button button--outline"
                    type="button"
                    onClick={startNewRequest}
                    disabled={busyAction !== null}
                  >
                    Запросить новый код
                  </button>
                </div>
              </fieldset>
            </form>
          )}
        </div>
      ) : null}

      <p className="auth-switch">
        <Link to="/login">Вернуться ко входу</Link>
      </p>
    </section>
  );
}
