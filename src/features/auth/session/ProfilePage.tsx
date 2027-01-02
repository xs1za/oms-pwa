import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import type { BookingEligibility, BookingEligibilityReason } from "../../../api/profile";
import { ErrorState } from "../../../ui/states/ErrorState";
import { LoadingState } from "../../../ui/states/LoadingState";
import { describeAuthError } from "./authErrors";
import { getPerformerProfileWithRetry } from "./authFlow";

type EligibilityReason = BookingEligibilityReason | "medical_book_missing";

export const eligibilityReasonMessages: Record<EligibilityReason, string> = {
  profile_incomplete: "Заполните профиль исполнителя.",
  documents_pending: "Документы ожидают проверки.",
  documents_rejected: "Документы отклонены. Загрузите корректные документы.",
  engagement_type_not_verified: "Тип оформления ещё не подтверждён.",
  medical_book_missing: "Не указана медицинская книжка.",
  account_blocked: "Бронирование недоступно: аккаунт заблокирован.",
  rating_blocked: "Бронирование недоступно из-за рейтинга.",
};

type ProfileLocationState = {
  bookingEligibility?: BookingEligibility;
};

function readEligibilityFromState(state: unknown): BookingEligibility | null {
  if (typeof state !== "object" || state === null) return null;
  const candidate = (state as ProfileLocationState).bookingEligibility;
  if (typeof candidate !== "object" || candidate === null) return null;
  if (typeof candidate.can_book !== "boolean" || !Array.isArray(candidate.reasons)) return null;
  return candidate;
}

export function describeEligibilityReason(reason: BookingEligibilityReason): string {
  return eligibilityReasonMessages[reason as EligibilityReason] ?? "Профиль требует проверки.";
}

export function ProfilePage() {
  const location = useLocation();
  const initialEligibility = readEligibilityFromState(location.state);
  const [eligibility, setEligibility] = useState<BookingEligibility | null>(initialEligibility);
  const [loading, setLoading] = useState(initialEligibility === null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const retry = useCallback(() => {
    setLoading(true);
    setError(null);
    setReloadKey((value) => value + 1);
  }, []);

  useEffect(() => {
    if (initialEligibility !== null && reloadKey === 0) return;
    const controller = new AbortController();
    let active = true;
    getPerformerProfileWithRetry({ signal: controller.signal })
      .then((profile) => {
        if (!active) return;
        setEligibility(profile.booking_eligibility);
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (!active || controller.signal.aborted) return;
        setError(describeAuthError(loadError, "profile"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [initialEligibility, reloadKey]);

  return (
    <section className="state-card" aria-labelledby="profile-title">
      <p className="eyebrow">Кабинет исполнителя</p>
      <h1 id="profile-title">Профиль</h1>
      {loading ? <LoadingState label="Загружаем профиль" /> : null}
      {error ? <ErrorState title="Не удалось загрузить профиль" description={error} onRetry={retry} /> : null}
      {eligibility && !loading && !error ? (
        eligibility.can_book ? (
          <p className="lead">Профиль готов к бронированию смен.</p>
        ) : (
          <div className="eligibility-block">
            <p className="lead">Чтобы бронировать смены, устраните причины:</p>
            <ul className="eligibility-reasons">
              {eligibility.reasons.map((reason) => (
                <li key={reason}>
                  {describeEligibilityReason(reason)} <span className="reason-code">({reason})</span>
                </li>
              ))}
            </ul>
          </div>
        )
      ) : null}
    </section>
  );
}
