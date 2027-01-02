import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { isApiError } from "../../../api/http";
import { loginWithPassword, type TokenResponse } from "../../../api/auth";
import { describeAuthError } from "../session/authErrors";
import { completePerformerSignIn, isAuthFlowError } from "../session/authFlow";
import { readNextPath, resolveSignedInDestination } from "../session/formUtils";
import { clearRegistrationTicket } from "../session/registrationTicket";
import { clearRetryTimer, readRetryTimer, retryTimerKeys, saveRetryTimerSeconds } from "../session/retryTimers";
import { formatCountdown, useCountdown } from "../session/useCountdown";

const e164Pattern = /^\+[1-9]\d{7,14}$/;

export function validateLoginUsername(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Введите логин или телефон.";
  if (trimmed.startsWith("+")) {
    if (!e164Pattern.test(trimmed)) return "Укажите телефон в формате E.164, например +79991234567.";
    return null;
  }
  if (/\s/.test(trimmed)) return "Укажите логин без пробелов или телефон в формате +79991234567.";
  return null;
}

function isAccountNotLinked(error: unknown): boolean {
  if (isAuthFlowError(error)) return error.code === "performer_account_not_linked";
  return isApiError(error) && error.code === "performer_account_not_linked";
}

function isRoleUnavailable(error: unknown): boolean {
  if (isAuthFlowError(error)) return error.code === "performer_role_required";
  return isApiError(error) && error.code === "performer_role_required";
}

function readLocationNotice(state: unknown): string | null {
  if (typeof state !== "object" || state === null) return null;
  const notice = (state as { notice?: unknown }).notice;
  return typeof notice === "string" && notice.length > 0 ? notice : null;
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});
  const [generalError, setGeneralError] = useState<string | null>(() => readLocationNotice(location.state));
  const [accountNotLinked, setAccountNotLinked] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const [timerUntil, setTimerUntil] = useState<number | null>(
    () => readRetryTimer(retryTimerKeys.login)?.until ?? null,
  );
  const remainingSeconds = useCountdown(timerUntil);

  useEffect(() => {
    clearRegistrationTicket();
  }, []);

  useEffect(() => {
    if (timerUntil !== null && Date.now() >= timerUntil) {
      setTimerUntil(null);
    }
  }, [remainingSeconds, timerUntil]);

  const timerActive = timerUntil !== null && Date.now() < timerUntil && remainingSeconds > 0;

  const validate = () => {
    const errors: { username?: string; password?: string } = {};
    const usernameError = validateLoginUsername(username);
    if (usernameError) errors.username = usernameError;
    if (!password) errors.password = "Введите пароль.";
    return errors;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyRef.current || timerActive) return;
    const errors = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setFieldErrors({});
    setGeneralError(null);
    try {
      const tokens: TokenResponse = await loginWithPassword(username.trim(), password);
      clearRetryTimer(retryTimerKeys.login);
      setTimerUntil(null);
      const result = await completePerformerSignIn(tokens);
      const nextPath = readNextPath(location.search);
      const destination = resolveSignedInDestination(result.profile.booking_eligibility.can_book, nextPath);
      setPassword("");
      navigate(destination, {
        replace: true,
        state: destination === "/profile" ? { bookingEligibility: result.profile.booking_eligibility } : undefined,
      });
    } catch (error) {
      if (isAccountNotLinked(error)) {
        setAccountNotLinked(true);
        setPassword("");
        return;
      }
      if (isRoleUnavailable(error)) {
        setGeneralError("Недоступна роль исполнителя. Вход невозможен.");
        return;
      }
      if (isApiError(error)) {
        if (error.httpStatus === 429 || error.code === "login_rate_limited") {
          const until = saveRetryTimerSeconds(retryTimerKeys.login, error.retryAfterSeconds);
          if (until !== null) setTimerUntil(until);
          setGeneralError(
            until !== null
              ? "Слишком много попыток входа. Повторите попытку после окончания таймера."
              : "Слишком много попыток входа. Повторите попытку позже.",
          );
          return;
        }
        if (error.code === "unknown_error" && error.httpStatus === 0) {
          setGeneralError("Не удалось связаться с сервером. Проверьте подключение и повторите попытку.");
          return;
        }
        if (error.code === "invalid_token") {
          setGeneralError("Неверный логин или пароль.");
          return;
        }
      }
      setGeneralError(describeAuthError(error, "login"));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  if (accountNotLinked) {
    return (
      <section className="auth-card" aria-labelledby="login-waiting-title">
        <p className="eyebrow">Кабинет исполнителя</p>
        <h1 id="login-waiting-title">Ожидается привязка аккаунта</h1>
        <div className="state-card auth-waiting" role="status">
          <p>
            Учётная запись ещё не привязана к профилю исполнителя. Повторите вход позже, когда привязка будет
            завершена.
          </p>
          <button
            className="button button--secondary"
            type="button"
            onClick={() => {
              setAccountNotLinked(false);
              setGeneralError(null);
            }}
          >
            Повторить вход
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="auth-card" aria-labelledby="login-title">
      <p className="eyebrow">Кабинет исполнителя</p>
      <h1 id="login-title">Вход</h1>

      {generalError ? (
        <div className="auth-alert" role="alert">
          <p>{generalError}</p>
        </div>
      ) : null}

      <form className="auth-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
        <fieldset className="auth-fieldset" disabled={busy}>
          <div className="form-field">
            <label htmlFor="login-username">Логин или телефон</label>
            <input
              id="login-username"
              name="username"
              type="text"
              autoComplete="username"
              inputMode="text"
              placeholder="ivan.petrov или +79991234567"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                if (fieldErrors.username) setFieldErrors((current) => ({ ...current, username: undefined }));
              }}
              aria-invalid={Boolean(fieldErrors.username)}
              aria-describedby={fieldErrors.username ? "login-username-error" : undefined}
              required
            />
            {fieldErrors.username ? (
              <p className="field-error" id="login-username-error" role="alert">
                {fieldErrors.username}
              </p>
            ) : null}
          </div>
          <div className="form-field">
            <label htmlFor="login-password">Пароль</label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (fieldErrors.password) setFieldErrors((current) => ({ ...current, password: undefined }));
              }}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? "login-password-error" : undefined}
              required
            />
            {fieldErrors.password ? (
              <p className="field-error" id="login-password-error" role="alert">
                {fieldErrors.password}
              </p>
            ) : null}
          </div>
          {timerActive ? (
            <p className="auth-timer" role="status">
              Повторить вход можно через {formatCountdown(remainingSeconds)}.
            </p>
          ) : null}
          <button
            className="button button--secondary"
            type="submit"
            disabled={busy || timerActive}
            aria-busy={busy}
          >
            {busy ? "Входим…" : "Войти"}
          </button>
        </fieldset>
      </form>

      <p className="auth-switch">
        <Link to="/password-reset">Забыли пароль?</Link>
      </p>
      <p className="auth-switch">
        Нет аккаунта? <Link to="/register">Зарегистрироваться</Link>
      </p>
    </section>
  );
}
