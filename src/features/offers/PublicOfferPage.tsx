import { useEffect, useRef, useState } from "react";
import { isApiError } from "../../api/http";
import { ErrorState } from "../../ui/states/ErrorState";
import { LoadingState } from "../../ui/states/LoadingState";
import {
  acceptPublicOffer,
  confirmOfferLink,
  declinePublicOffer,
  getPublicOffer,
  markPublicOfferViewed,
  type OfferAcceptResult,
  type PublicOffer,
} from "./publicOfferApi";
import {
  clearStoredPublicOfferToken,
  readInitialPublicOfferLink,
  scrubPublicOfferUrl,
  storePublicOfferToken,
  type PublicOfferLink,
} from "./publicOfferUrl";
import { applyNoReferrerPolicy } from "./referrerPolicy";

type OfferAvailabilityState = {
  available: boolean;
  reason: string | null;
};

type LoadState =
  | { status: "loading" }
  | { status: "invalid" }
  | { status: "error" }
  | { status: "ready"; offer: PublicOffer; availability: OfferAvailabilityState };

type ActionResult =
  | { kind: "accepted"; result: OfferAcceptResult }
  | { kind: "declined"; result: PublicOffer | null };

const unavailableReasonMessages: Record<string, string> = {
  token_expired: "Срок действия ссылки истёк.",
  shift_already_assigned: "Смена уже занята другим исполнителем.",
  shift_already_booked: "Смена уже занята другим исполнителем.",
  shift_not_sourcing: "Смена больше не набирает исполнителей.",
  shift_not_bookable: "Смена уже недоступна для бронирования.",
  shift_closed: "Смена уже закрыта.",
  shift_started: "Смена уже началась.",
  offer_lost: "Оффер проигран: смена уже занята другим исполнителем.",
  offer_expired: "Срок действия оффера истёк.",
  offer_declined: "Вы уже отклонили этот оффер.",
  offer_cancelled: "Оффер отменён.",
  offer_unavailable: "Оффер больше недоступен.",
  offer_not_active: "Оффер больше не активен.",
  booking_overlap: "У вас уже есть пересекающаяся бронь.",
  performer_not_ready: "Профиль исполнителя пока не готов к бронированию.",
  performer_blocked: "Бронирование смен недоступно для вашего профиля.",
  performer_account_not_linked: "Аккаунт исполнителя не привязан к профилю.",
};

const terminalUnavailableReasons = new Set([
  "token_expired",
  "shift_already_assigned",
  "shift_already_booked",
  "shift_not_sourcing",
  "shift_not_bookable",
  "shift_closed",
  "shift_started",
  "offer_lost",
  "offer_expired",
  "offer_declined",
  "offer_cancelled",
  "offer_unavailable",
  "offer_not_active",
]);

const blockingProfileReasons = new Set([
  "performer_not_ready",
  "performer_blocked",
  "performer_account_not_linked",
]);

const retryableActionMessages: Record<string, string> = {
  performer_profile_sync_pending: "Профиль исполнителя ещё синхронизируется. Попробуйте позже.",
};

function shouldClearStoredTokenForAvailability(availability: OfferAvailabilityState): boolean {
  if (availability.available) return false;
  return availability.reason === null || terminalUnavailableReasons.has(availability.reason);
}

export function describeUnavailableReason(reason: string | null | undefined): string {
  if (!reason) return "Оффер больше не действует.";
  return unavailableReasonMessages[reason] ?? "Оффер больше не действует.";
}

function displayValue(value: string | null | undefined): string {
  return value === null || value === undefined ? "Не указано" : value;
}

export function formatOfferDateTime(value: string, timeZone: string | null | undefined): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  if (!timeZone) return value;
  try {
    return new Intl.DateTimeFormat("ru-RU", {
      timeZone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(date);
  } catch {
    return value;
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function ShiftDetails({ offer }: { offer: PublicOffer }) {
  const { shift } = offer;
  return (
    <dl className="offer-details">
      <div>
        <dt>Начало смены</dt>
        <dd>
          <time dateTime={shift.starts_at}>{formatOfferDateTime(shift.starts_at, shift.timezone)}</time>
        </dd>
      </div>
      <div>
        <dt>Окончание смены</dt>
        <dd>
          <time dateTime={shift.ends_at}>{formatOfferDateTime(shift.ends_at, shift.timezone)}</time>
        </dd>
      </div>
      <div>
        <dt>Часовой пояс</dt>
        <dd>{displayValue(shift.timezone)}</dd>
      </div>
      <div>
        <dt>Клиент</dt>
        <dd>{displayValue(shift.client?.name)}</dd>
      </div>
      <div>
        <dt>Объект</dt>
        <dd>{displayValue(shift.client?.object_name)}</dd>
      </div>
      <div>
        <dt>Адрес</dt>
        <dd>{displayValue(shift.location?.address)}</dd>
      </div>
      <div>
        <dt>Город</dt>
        <dd>{displayValue(shift.location?.city)}</dd>
      </div>
      <div>
        <dt>Код страны</dt>
        <dd>{displayValue(shift.location?.country_code)}</dd>
      </div>
      <div>
        <dt>Ставка</dt>
        <dd>{displayValue(shift.pay?.rate)}</dd>
      </div>
      <div>
        <dt>Валюта</dt>
        <dd>{displayValue(shift.pay?.currency)}</dd>
      </div>
      <div>
        <dt>Единица оплаты</dt>
        <dd>{displayValue(shift.pay?.unit)}</dd>
      </div>
      <div>
        <dt>Итого</dt>
        <dd>{displayValue(shift.pay?.total)}</dd>
      </div>
      <div>
        <dt>Оффер действует до</dt>
        <dd>
          <time dateTime={offer.offer?.expires_at}>{displayValue(offer.offer?.expires_at)}</time>
        </dd>
      </div>
    </dl>
  );
}

function AcceptedResultView({ result }: { result: OfferAcceptResult }) {
  return (
    <section className="offer-result" aria-live="polite">
      <h2>Оффер принят</h2>
      <p>Смена назначена. Данные результата OMS5:</p>
      <dl className="offer-details">
        <div>
          <dt>Статус оффера</dt>
          <dd>{displayValue(result.offer?.status)}</dd>
        </div>
        <div>
          <dt>Идентификатор оффера</dt>
          <dd>{displayValue(result.offer?.id)}</dd>
        </div>
        <div>
          <dt>Идентификатор назначения</dt>
          <dd>{displayValue(result.assignment?.id)}</dd>
        </div>
        <div>
          <dt>Статус назначения</dt>
          <dd>{displayValue(result.assignment?.status)}</dd>
        </div>
        <div>
          <dt>Тип оформления</dt>
          <dd>{displayValue(result.assignment?.engagement_type)}</dd>
        </div>
        <div>
          <dt>Назначено</dt>
          <dd>{displayValue(result.assignment?.assigned_at)}</dd>
        </div>
        <div>
          <dt>Идентификатор смены</dt>
          <dd>{displayValue(result.shift?.id)}</dd>
        </div>
        <div>
          <dt>Статус смены</dt>
          <dd>{displayValue(result.shift?.status)}</dd>
        </div>
      </dl>
    </section>
  );
}

function DeclinedResultView({ result }: { result: PublicOffer | null }) {
  return (
    <section className="offer-result" aria-live="polite">
      <h2>Оффер отклонён</h2>
      <p>Ответ сохранён. Оффер больше не действует.</p>
      {result?.offer?.status ? <p>Статус оффера: {result.offer.status}</p> : null}
    </section>
  );
}

export function PublicOfferPage() {
  const [link] = useState<PublicOfferLink>(() => readInitialPublicOfferLink());
  const [loadState, setLoadState] = useState<LoadState>(() =>
    link.kind === "valid" ? { status: "loading" } : { status: "invalid" },
  );
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [actionPending, setActionPending] = useState<"accept" | "decline" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionResult, setActionResult] = useState<ActionResult | null>(null);
  const [forcedUnavailable, setForcedUnavailable] = useState<{ reason: string } | null>(null);
  const viewedRequestedRef = useRef(false);
  const confirmRequestedRef = useRef(false);
  const actionInFlightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    const restoreReferrerPolicy = applyNoReferrerPolicy();
    return restoreReferrerPolicy;
  }, []);

  useEffect(() => {
    const hadExplicitLinkInput = window.location.search !== "" || window.location.hash !== "";
    scrubPublicOfferUrl();
    if (link.kind === "valid") {
      storePublicOfferToken(link.token);
    } else if (hadExplicitLinkInput) {
      clearStoredPublicOfferToken();
    }
  }, [link]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (link.kind !== "valid") return;
    const controller = new AbortController();
    let active = true;

    setLoadState({ status: "loading" });
    setActionError(null);
    setActionPending(null);
    setActionResult(null);
    setForcedUnavailable(null);

    void (async () => {
      try {
        const offer = await getPublicOffer(link.token, undefined, controller.signal);
        if (!active || controller.signal.aborted) return;
        const initialAvailability: OfferAvailabilityState = {
          available: offer.available,
          reason: offer.reason ?? null,
        };
        if (shouldClearStoredTokenForAvailability(initialAvailability)) clearStoredPublicOfferToken();
        setLoadState({
          status: "ready",
          offer,
          availability: initialAvailability,
        });

        if (!viewedRequestedRef.current) {
          viewedRequestedRef.current = true;
          void markPublicOfferViewed(link.token)
            .then((availability) => {
              if (!active || typeof availability?.available !== "boolean") return;
              const nextAvailability: OfferAvailabilityState = {
                available: availability.available,
                reason: availability.reason ?? null,
              };
              if (shouldClearStoredTokenForAvailability(nextAvailability)) clearStoredPublicOfferToken();
              setLoadState((current) => {
                if (current.status !== "ready") return current;
                return {
                  ...current,
                  availability: nextAvailability,
                };
              });
            })
            .catch(() => undefined);
        }

        if (link.trackToken && !confirmRequestedRef.current) {
          confirmRequestedRef.current = true;
          void confirmOfferLink(link.trackToken).catch(() => undefined);
        }
      } catch (error) {
        if (!active || controller.signal.aborted || isAbortError(error)) return;
        if (isApiError(error) && error.httpStatus === 404) {
          clearStoredPublicOfferToken();
          setLoadState({ status: "invalid" });
          return;
        }
        setLoadState({ status: "error" });
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [link, loadAttempt]);

  const offerAvailable = loadState.status === "ready" && loadState.availability.available === true;
  const effectiveAvailable = offerAvailable && forcedUnavailable === null && actionResult === null;
  const effectiveReason =
    forcedUnavailable?.reason ??
    (loadState.status === "ready" ? loadState.availability.reason ?? null : null);

  const handleRespond = async (action: "accept" | "decline") => {
    if (
      link.kind !== "valid" ||
      actionInFlightRef.current ||
      actionPending !== null ||
      actionResult !== null ||
      !effectiveAvailable
    ) {
      return;
    }
    actionInFlightRef.current = true;
    setActionPending(action);
    setActionError(null);
    try {
      if (action === "accept") {
        const result = await acceptPublicOffer(link.token);
        clearStoredPublicOfferToken();
        if (!mountedRef.current) return;
        setActionResult({ kind: "accepted", result });
      } else {
        const result = await declinePublicOffer(link.token);
        clearStoredPublicOfferToken();
        if (!mountedRef.current) return;
        setActionResult({ kind: "declined", result });
      }
    } catch (error) {
      if (!mountedRef.current) return;
      if (isApiError(error) && error.httpStatus === 404) {
        clearStoredPublicOfferToken();
        setLoadState({ status: "invalid" });
      } else if (isApiError(error) && error.httpStatus === 403 && blockingProfileReasons.has(error.code)) {
        setForcedUnavailable({ reason: error.code });
      } else if (isApiError(error) && error.httpStatus === 409) {
        const retryableMessage = retryableActionMessages[error.code];
        if (retryableMessage) {
          setActionError(retryableMessage);
        } else {
          const reason = error.code === "unknown_error" ? "offer_lost" : error.code;
          if (shouldClearStoredTokenForAvailability({ available: false, reason })) clearStoredPublicOfferToken();
          setForcedUnavailable({ reason });
        }
      } else {
        setActionError("Не удалось отправить ответ. Попробуйте ещё раз.");
      }
    } finally {
      actionInFlightRef.current = false;
      if (mountedRef.current) setActionPending(null);
    }
  };

  if (loadState.status === "invalid") {
    return (
      <main className="app-main offer-page">
        <section className="state-card" aria-labelledby="public-offer-title">
          <p className="eyebrow">Предложение смены</p>
          <h1 id="public-offer-title">Ссылка недействительна</h1>
          <p>Откройте ссылку из сообщения ещё раз. Ссылка на предложение недействительна или устарела.</p>
        </section>
      </main>
    );
  }

  if (loadState.status === "loading") {
    return (
      <main className="app-main offer-page">
        <LoadingState label="Загрузка предложения" />
      </main>
    );
  }

  if (loadState.status === "error") {
    return (
      <main className="app-main offer-page">
        <ErrorState
          title="Не удалось загрузить предложение"
          description="Проверьте подключение и попробуйте снова."
          onRetry={() => setLoadAttempt((attempt) => attempt + 1)}
        />
      </main>
    );
  }

  return (
    <main className="app-main offer-page">
      <article className="offer-card" aria-labelledby="public-offer-title">
        <p className="eyebrow">Предложение смены</p>
        <h1 id="public-offer-title">Оффер на смену</h1>
        <p className="offer-notice">
          Оффер не резервирует смену. Решение принимается по правилу FCFS: смену получит первый исполнитель,
          который успешно примет предложение.
        </p>

        <ShiftDetails offer={loadState.offer} />

        {actionResult ? (
          actionResult.kind === "accepted" ? (
            <AcceptedResultView result={actionResult.result} />
          ) : (
            <DeclinedResultView result={actionResult.result} />
          )
        ) : (
          <>
            {effectiveAvailable ? (
              <p className="offer-status" role="status">
                Оффер доступен для ответа
              </p>
            ) : (
              <section className="offer-unavailable" aria-live="polite">
                <h2>Оффер больше не действует</h2>
                <p>{describeUnavailableReason(effectiveReason)}</p>
              </section>
            )}

            {effectiveAvailable ? (
              <div className="offer-actions">
                <button
                  className="button button--secondary"
                  type="button"
                  disabled={actionPending !== null}
                  aria-busy={actionPending === "accept"}
                  onClick={() => void handleRespond("accept")}
                >
                  Принять
                </button>
                <button
                  className="button button--outline"
                  type="button"
                  disabled={actionPending !== null}
                  aria-busy={actionPending === "decline"}
                  onClick={() => void handleRespond("decline")}
                >
                  Отклонить
                </button>
              </div>
            ) : null}

            {actionError ? (
              <p className="offer-error" role="alert">
                {actionError}
              </p>
            ) : null}
          </>
        )}
      </article>
    </main>
  );
}
