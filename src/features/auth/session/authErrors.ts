import { isApiError } from "../../../api/http";
import { isAuthFlowError } from "./authFlow";

export type AuthErrorContext = "login" | "register" | "password-reset" | "profile";

const genericMessage = "Не удалось выполнить действие. Повторите попытку позже.";
const serviceUnavailableMessage = "Сервис временно недоступен. Попробуйте позже.";

export function describeAuthError(error: unknown, context: AuthErrorContext): string {
  if (isAuthFlowError(error)) {
    switch (error.code) {
      case "performer_role_required":
        return "Недоступна роль исполнителя. Вход невозможен.";
      case "performer_account_not_linked":
        return "Учётная запись ещё не привязана к профилю исполнителя. Повторите вход позже.";
      case "performer_profile_sync_pending":
        return "Профиль исполнителя ещё синхронизируется. Попробуйте войти позже.";
    }
  }

  if (!isApiError(error)) {
    return genericMessage;
  }

  switch (error.code) {
    case "invalid_token":
      return context === "login"
        ? "Неверный логин или пароль."
        : context === "password-reset"
          ? "Неверный код подтверждения."
          : "Не удалось подтвердить действие. Повторите попытку.";
    case "performer_role_required":
      return "Недоступна роль исполнителя. Вход невозможен.";
    case "performer_account_not_linked":
      return "Учётная запись ещё не привязана к профилю исполнителя. Повторите вход позже.";
    case "registration_ticket_expired":
      return "Срок подтверждения телефона истёк. Запросите код заново.";
    case "registration_challenge_expired":
      return "Срок действия кода подтверждения истёк. Запросите код заново.";
    case "registration_incomplete":
      return "Регистрация не завершена. Повторите попытку.";
    case "registration_already_completed":
      return "Регистрация уже завершена. Войдите в аккаунт.";
    case "performer_profile_sync_pending":
      return "Профиль исполнителя ещё синхронизируется. Попробуйте позже.";
    case "reset_request_expired":
      return "Срок восстановления пароля истёк. Запросите код заново.";
    case "weak_password":
      return "Пароль должен содержать от 8 до 128 символов.";
    case "consent_required":
      return "Примите обязательные согласия.";
    case "invalid_code":
      return "Неверный код. Проверьте код из SMS.";
    case "too_many_attempts":
      return "Превышено число попыток ввода кода. Запросите новый код.";
    case "sms_limit_exceeded":
      return "Лимит отправки SMS исчерпан. Повторите попытку после окончания таймера.";
    case "login_rate_limited":
      return "Слишком много попыток входа. Повторите попытку после окончания таймера.";
    case "people_service_unavailable":
    case "sms_provider_unavailable":
    case "performer_service_unavailable":
    case "rate_limit_unavailable":
    case "telegram_unavailable":
      return serviceUnavailableMessage;
    case "validation_error":
      return "Проверьте корректность введённых данных.";
    case "unknown_error":
      if (error.httpStatus === 429) {
        return "Слишком много попыток. Повторите попытку позже.";
      }
      return genericMessage;
    default:
      return error.httpStatus === 429
        ? "Слишком много попыток. Повторите попытку позже."
        : genericMessage;
  }
}
