import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  buildRegistrationConsents,
  completeRegistration,
  confirmRegistrationPhoneVerification,
  startRegistrationPhoneVerification,
  type RegistrationComplete,
} from "../../../api/auth";
import { isApiError } from "../../../api/http";
import { useToast } from "../../../ui/toast/ToastProvider";
import { createIdempotencyKey } from "../../../shared/idempotency";
import { describeAuthError } from "../session/authErrors";
import { completePerformerSignIn } from "../session/authFlow";
import {
  isValidEmail,
  isValidPassword,
  isValidPhoneInput,
  resolveSignedInDestination,
  readNextPath,
} from "../session/formUtils";
import {
  clearRegistrationTicket,
  readRegistrationIdempotencyKey,
  readRegistrationTicket,
  saveRegistrationIdempotencyKey,
  saveRegistrationTicket,
  type StoredRegistrationTicket,
} from "../session/registrationTicket";
import {
  clearRetryTimer,
  readRetryTimer,
  retryTimerKeys,
  retryTimerMatchesPhone,
  saveRetryTimerSeconds,
  type RetryTimerState,
} from "../session/retryTimers";
import { formatCountdown, useCountdown } from "../session/useCountdown";
import {
  clearRegistrationChallenge,
  readRegistrationChallenge,
  saveRegistrationChallenge,
  type StoredRegistrationChallenge,
} from "./registrationChallenge";

type RegisterStep = "phone" | "otp" | "profile";

type RegisterField =
  | "phone"
  | "code"
  | "password"
  | "lastName"
  | "firstName"
  | "middleName"
  | "email"
  | "consents";

type ConsentChoices = {
  personalDataProcessing: boolean;
  selfEmployedTerms: boolean;
  offerNotifications: boolean;
};

type InitialRegistrationState = {
  step: RegisterStep;
  ticket: StoredRegistrationTicket | null;
  challenge: StoredRegistrationChallenge | null;
  phone: string;
};

function readInitialRegistrationState(): InitialRegistrationState {
  const ticket = readRegistrationTicket();
  if (ticket) {
    return { step: "profile", ticket, challenge: null, phone: ticket.phone };
  }
  const challenge = readRegistrationChallenge();
  if (challenge) {
    return { step: "otp", ticket: null, challenge, phone: challenge.phone };
  }
  return { step: "phone", ticket: null, challenge: null, phone: "" };
}

const emptyFieldErrors: Partial<Record<RegisterField, string>> = {};

export function RegisterPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const showToast = useToast();
  const [initial] = useState(readInitialRegistrationState);
  const [step, setStep] = useState<RegisterStep>(initial.step);
  const [ticket, setTicket] = useState<StoredRegistrationTicket | null>(initial.ticket);
  const [challenge, setChallenge] = useState<StoredRegistrationChallenge | null>(initial.challenge);
  const [phone, setPhone] = useState(initial.phone);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [lastName, setLastName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [middleName, setMiddleName] = useState("");
  const [gender, setGender] = useState("");
  const [email, setEmail] = useState("");
  const [consents, setConsents] = useState<ConsentChoices>({
    personalDataProcessing: false,
    selfEmployedTerms: false,
    offerNotifications: false,
  });
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<RegisterField, string>>>(emptyFieldErrors);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<"start" | "confirm" | "complete" | null>(null);
  const busyRef = useRef(false);

  const [retryTimer, setRetryTimer] = useState<RetryTimerState | null>(() =>
    readRetryTimer(retryTimerKeys.registrationOtp),
  );
  const remainingSeconds = useCountdown(retryTimer?.until ?? null);

  useEffect(() => {
    if (retryTimer !== null && Date.now() >= retryTimer.until) {
      clearRetryTimer(retryTimerKeys.registrationOtp);
      setRetryTimer(null);
    }
  }, [remainingSeconds, retryTimer]);

  useEffect(() => {
    if (step !== "profile") return;
    const current = readRegistrationTicket();
    if (!current) {
      setTicket(null);
      setStep("phone");
      setGeneralError("Срок подтверждения телефона истёк. Запросите код заново.");
    }
  }, [step]);

  const timerActive =
    retryTimer !== null &&
    Date.now() < retryTimer.until &&
    remainingSeconds > 0 &&
    retryTimerMatchesPhone(retryTimer, phone);

  const clearErrors = () => {
    setFieldErrors(emptyFieldErrors);
    setGeneralError(null);
  };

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

  const clearOtpRetryTimer = () => {
    clearRetryTimer(retryTimerKeys.registrationOtp);
    setRetryTimer(null);
  };

  const applyRetryTimer = (seconds: number | null, forPhone: string) => {
    if (seconds === null) return;
    const until = saveRetryTimerSeconds(retryTimerKeys.registrationOtp, seconds, forPhone);
    if (until === null) {
      clearOtpRetryTimer();
      return;
    }
    setRetryTimer({ until, phone: forPhone });
  };

  const requestPhoneCode = async (options: { resend: boolean }) => {
    if (busyRef.current || timerActive) return;
    const trimmedPhone = phone.trim();
    if (!isValidPhoneInput(trimmedPhone)) {
      setFieldErrors({ phone: "Укажите корректный номер телефона, например +79991234567." });
      return;
    }
    if (!beginAction("start")) return;
    clearErrors();
    setNotice(null);
    try {
      const response = await startRegistrationPhoneVerification(trimmedPhone);
      const nextChallenge: StoredRegistrationChallenge = {
        challengeId: response.challenge_id,
        expiresAt: response.expires_at,
        phone: trimmedPhone,
      };
      saveRegistrationChallenge(nextChallenge);
      setChallenge(nextChallenge);
      applyRetryTimer(response.retry_after_seconds ?? null, trimmedPhone);
      setCode("");
      setStep("otp");
      setNotice(options.resend ? "Код отправлен повторно." : "Код подтверждения отправлен по SMS.");
    } catch (error) {
      if (isApiError(error) && (error.httpStatus === 429 || error.code === "sms_limit_exceeded")) {
        applyRetryTimer(error.retryAfterSeconds, trimmedPhone);
      }
      setGeneralError(describeAuthError(error, "register"));
    } finally {
      finishAction();
    }
  };

  const handlePhoneSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void requestPhoneCode({ resend: false });
  };

  const handleConfirmSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyRef.current) return;
    const activeChallenge = challenge ?? readRegistrationChallenge();
    if (!activeChallenge) {
      setChallenge(null);
      setStep("phone");
      setGeneralError("Срок действия кода истёк. Запросите код заново.");
      return;
    }
    const trimmedCode = code.trim();
    if (!/^\d{6}$/.test(trimmedCode)) {
      setFieldErrors({ code: "Введите 6 цифр из SMS." });
      return;
    }
    if (!beginAction("confirm")) return;
    clearErrors();
    setNotice(null);
    try {
      const ticketResponse = await confirmRegistrationPhoneVerification(activeChallenge.challengeId, trimmedCode);
      const storedTicket = saveRegistrationTicket(ticketResponse);
      clearRegistrationChallenge();
      clearOtpRetryTimer();
      setChallenge(null);
      setTicket(storedTicket);
      setPhone(storedTicket.phone);
      setCode("");
      setStep("profile");
    } catch (error) {
      if (isApiError(error)) {
        if (error.httpStatus === 429) {
          applyRetryTimer(error.retryAfterSeconds, activeChallenge.phone);
        }
        if (error.code === "invalid_code") {
          setFieldErrors({ code: "Неверный код. Проверьте код из SMS." });
          return;
        }
        if (error.code === "too_many_attempts") {
          setGeneralError("Превышено число попыток ввода кода. Запросите новый код.");
          return;
        }
        if (error.code === "registration_challenge_expired") {
          clearRegistrationChallenge();
          setChallenge(null);
          setCode("");
          setStep("phone");
          setGeneralError(describeAuthError(error, "register"));
          return;
        }
      }
      setGeneralError(describeAuthError(error, "register"));
    } finally {
      finishAction();
    }
  };

  const handleEditPhone = () => {
    if (busyRef.current) return;
    clearRegistrationChallenge();
    setChallenge(null);
    setCode("");
    clearErrors();
    setNotice(null);
    setStep("phone");
  };

  const validateProfileForm = (): Partial<Record<RegisterField, string>> => {
    const errors: Partial<Record<RegisterField, string>> = {};
    if (!lastName.trim()) errors.lastName = "Укажите фамилию.";
    if (!firstName.trim()) errors.firstName = "Укажите имя.";
    if (!isValidPassword(password)) errors.password = "Пароль должен содержать от 8 до 128 символов.";
    if (email.trim() && !isValidEmail(email)) errors.email = "Укажите корректный email.";
    if (!consents.personalDataProcessing || !consents.selfEmployedTerms) {
      errors.consents = "Примите обязательные согласия.";
    }
    return errors;
  };

  const handleProfileSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyRef.current) return;
    const errors = validateProfileForm();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    const currentTicket = readRegistrationTicket();
    if (!currentTicket) {
      clearRegistrationTicket();
      setTicket(null);
      setStep("phone");
      setGeneralError("Срок подтверждения телефона истёк. Запросите код заново.");
      return;
    }
    if (!beginAction("complete")) return;
    clearErrors();
    setNotice(null);
    try {
      const idempotencyKey = readRegistrationIdempotencyKey() ?? createIdempotencyKey();
      saveRegistrationIdempotencyKey(idempotencyKey);
      const payload: RegistrationComplete = {
        registration_ticket: currentTicket.registrationTicket,
        password,
        last_name: lastName.trim(),
        first_name: firstName.trim(),
        middle_name: middleName.trim() ? middleName.trim() : null,
        gender: gender ? gender : null,
        email: email.trim() ? email.trim() : null,
        consents: buildRegistrationConsents(consents),
      };
      const registration = await completeRegistration(payload, idempotencyKey);
      clearRegistrationTicket();
      clearRegistrationChallenge();
      clearOtpRetryTimer();
      setTicket(null);
      setPassword("");
      try {
        const result = await completePerformerSignIn(registration);
        const nextPath = readNextPath(location.search);
        const destination = resolveSignedInDestination(result.profile.booking_eligibility.can_book, nextPath);
        showToast("Регистрация завершена.");
        navigate(destination, {
          replace: true,
          state: destination === "/profile" ? { bookingEligibility: result.profile.booking_eligibility } : undefined,
        });
      } catch (signInError) {
        navigate("/login", {
          replace: true,
          state: { notice: describeAuthError(signInError, "register") },
        });
      }
    } catch (error) {
      if (isApiError(error)) {
        if (error.code === "registration_ticket_expired") {
          clearRegistrationTicket();
          setTicket(null);
          setStep("phone");
          setGeneralError("Срок подтверждения телефона истёк. Запросите код заново.");
          return;
        }
        if (error.code === "registration_already_completed") {
          clearRegistrationTicket();
          setTicket(null);
          navigate("/login", {
            replace: true,
            state: { notice: "Регистрация уже завершена. Войдите в аккаунт." },
          });
          return;
        }
        if (error.code === "weak_password") {
          setFieldErrors({ password: describeAuthError(error, "register") });
          return;
        }
        if (error.code === "consent_required") {
          setFieldErrors({ consents: describeAuthError(error, "register") });
          return;
        }
        if (error.code === "registration_incomplete") {
          setGeneralError("Регистрация не завершена. Повторите отправку формы.");
          return;
        }
      }
      if (isApiError(error) && error.code === "unknown_error" && error.httpStatus === 0) {
        setGeneralError("Не удалось связаться с сервером. Проверьте подключение и повторите попытку.");
        return;
      }
      setGeneralError(describeAuthError(error, "register"));
    } finally {
      finishAction();
    }
  };

  const errorId = (field: RegisterField) => `register-${field}-error`;
  const describedBy = (field: RegisterField, hasHint = false) => {
    const ids: string[] = [];
    if (hasHint) ids.push(`register-${field}-hint`);
    if (fieldErrors[field]) ids.push(errorId(field));
    return ids.length > 0 ? ids.join(" ") : undefined;
  };

  const renderFieldError = (field: RegisterField) =>
    fieldErrors[field] ? (
      <p className="field-error" id={errorId(field)} role="alert">
        {fieldErrors[field]}
      </p>
    ) : null;

  return (
    <section className="auth-card" aria-labelledby="register-title">
      <p className="eyebrow">Кабинет исполнителя</p>
      <h1 id="register-title">Регистрация</h1>

      {generalError ? (
        <div className="auth-alert" role="alert">
          <p>{generalError}</p>
        </div>
      ) : null}

      {notice && !generalError ? (
        <p className="auth-notice" role="status">
          {notice}
        </p>
      ) : null}

      {step === "phone" ? (
        <form className="auth-form" noValidate onSubmit={handlePhoneSubmit}>
          <fieldset className="auth-fieldset" disabled={busyAction !== null}>
            <div className="form-field">
              <label htmlFor="register-phone">Телефон</label>
              <input
                id="register-phone"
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
                aria-describedby={describedBy("phone", true)}
                required
              />
              <p className="field-hint" id="register-phone-hint">
                На этот номер придёт SMS с кодом подтверждения.
              </p>
              {renderFieldError("phone")}
            </div>
            {timerActive ? (
              <p className="auth-timer" role="status">
                Отправка SMS доступна через {formatCountdown(remainingSeconds)}.
              </p>
            ) : null}
            <button
              className="button button--secondary"
              type="submit"
              disabled={busyAction !== null || timerActive}
              aria-busy={busyAction === "start"}
            >
              {busyAction === "start" ? "Отправляем код…" : "Получить код"}
            </button>
          </fieldset>
        </form>
      ) : null}

      {step === "otp" ? (
        <form className="auth-form" noValidate onSubmit={(event) => void handleConfirmSubmit(event)}>
          <p className="lead">Код отправлен на номер {phone}. Введите код из SMS.</p>
          <fieldset className="auth-fieldset" disabled={busyAction !== null}>
            <div className="form-field">
              <label htmlFor="register-code">Код из SMS</label>
              <input
                id="register-code"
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
                aria-describedby={describedBy("code")}
                required
              />
              {renderFieldError("code")}
            </div>
            {timerActive ? (
              <p className="auth-timer" role="status">
                Отправить код повторно можно через {formatCountdown(remainingSeconds)}.
              </p>
            ) : null}
            <div className="auth-actions">
              <button
                className="button button--secondary"
                type="submit"
                disabled={busyAction !== null}
                aria-busy={busyAction === "confirm"}
              >
                {busyAction === "confirm" ? "Проверяем код…" : "Подтвердить телефон"}
              </button>
              <button
                className="button button--outline"
                type="button"
                onClick={() => void requestPhoneCode({ resend: true })}
                disabled={busyAction !== null || timerActive}
              >
                Отправить код повторно
              </button>
            </div>
          </fieldset>
          <button className="auth-link-button" type="button" onClick={handleEditPhone} disabled={busyAction !== null}>
            Изменить номер
          </button>
        </form>
      ) : null}

      {step === "profile" && ticket ? (
        <form className="auth-form" noValidate onSubmit={(event) => void handleProfileSubmit(event)}>
          <p className="lead">
            Телефон подтверждён. Заполните данные профиля. Срок действия подтверждения истекает в{" "}
            <time dateTime={ticket.expiresAt}>{ticket.expiresAt}</time>.
          </p>
          <fieldset className="auth-fieldset" disabled={busyAction !== null}>
            <div className="form-field">
              <label htmlFor="register-last-name">Фамилия</label>
              <input
                id="register-last-name"
                name="lastName"
                autoComplete="family-name"
                value={lastName}
                onChange={(event) => {
                  setLastName(event.target.value);
                  if (fieldErrors.lastName) setFieldErrors((current) => ({ ...current, lastName: undefined }));
                }}
                aria-invalid={Boolean(fieldErrors.lastName)}
                aria-describedby={describedBy("lastName")}
                required
              />
              {renderFieldError("lastName")}
            </div>
            <div className="form-field">
              <label htmlFor="register-first-name">Имя</label>
              <input
                id="register-first-name"
                name="firstName"
                autoComplete="given-name"
                value={firstName}
                onChange={(event) => {
                  setFirstName(event.target.value);
                  if (fieldErrors.firstName) setFieldErrors((current) => ({ ...current, firstName: undefined }));
                }}
                aria-invalid={Boolean(fieldErrors.firstName)}
                aria-describedby={describedBy("firstName")}
                required
              />
              {renderFieldError("firstName")}
            </div>
            <div className="form-field">
              <label htmlFor="register-middle-name">Отчество</label>
              <input
                id="register-middle-name"
                name="middleName"
                autoComplete="additional-name"
                value={middleName}
                onChange={(event) => setMiddleName(event.target.value)}
              />
            </div>
            <div className="form-field">
              <label htmlFor="register-gender">Пол</label>
              <select id="register-gender" name="gender" value={gender} onChange={(event) => setGender(event.target.value)}>
                <option value="">Не указывать</option>
                <option value="M">Мужской</option>
                <option value="F">Женский</option>
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="register-email">Email</label>
              <input
                id="register-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (fieldErrors.email) setFieldErrors((current) => ({ ...current, email: undefined }));
                }}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={describedBy("email")}
              />
              {renderFieldError("email")}
            </div>
            <div className="form-field">
              <label htmlFor="register-password">Пароль</label>
              <input
                id="register-password"
                name="password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (fieldErrors.password) setFieldErrors((current) => ({ ...current, password: undefined }));
                }}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={describedBy("password", true)}
                required
              />
              <p className="field-hint" id="register-password-hint">
                От 8 до 128 символов.
              </p>
              {renderFieldError("password")}
            </div>
            <fieldset
              className="consent-group"
              aria-describedby={fieldErrors.consents ? errorId("consents") : undefined}
            >
              <legend>Согласия</legend>
              <label className="consent-option">
                <input
                  type="checkbox"
                  name="personalDataProcessing"
                  checked={consents.personalDataProcessing}
                  onChange={(event) => {
                    setConsents((current) => ({ ...current, personalDataProcessing: event.target.checked }));
                    if (fieldErrors.consents) setFieldErrors((current) => ({ ...current, consents: undefined }));
                  }}
                />
                <span>Согласие на обработку персональных данных (обязательно)</span>
              </label>
              <label className="consent-option">
                <input
                  type="checkbox"
                  name="selfEmployedTerms"
                  checked={consents.selfEmployedTerms}
                  onChange={(event) => {
                    setConsents((current) => ({ ...current, selfEmployedTerms: event.target.checked }));
                    if (fieldErrors.consents) setFieldErrors((current) => ({ ...current, consents: undefined }));
                  }}
                />
                <span>Согласие с условиями для самозанятых (обязательно)</span>
              </label>
              <label className="consent-option">
                <input
                  type="checkbox"
                  name="offerNotifications"
                  checked={consents.offerNotifications}
                  onChange={(event) =>
                    setConsents((current) => ({ ...current, offerNotifications: event.target.checked }))
                  }
                />
                <span>Получать уведомления об офферах</span>
              </label>
              {renderFieldError("consents")}
            </fieldset>
            <button
              className="button button--secondary"
              type="submit"
              disabled={busyAction !== null}
              aria-busy={busyAction === "complete"}
            >
              {busyAction === "complete" ? "Завершаем регистрацию…" : "Завершить регистрацию"}
            </button>
          </fieldset>
        </form>
      ) : null}

      <p className="auth-switch">
        Уже есть аккаунт?{" "}
        <Link to="/login" onClick={() => clearRegistrationTicket()}>
          Войти
        </Link>
      </p>
    </section>
  );
}
