import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { isApiError } from "../../api/http";
import type {
  DocumentStatus,
  DocumentVerificationStatus,
  EligibilityReasonCode,
  IdentifierStatus,
  IdentifierVerificationStatus,
  MeEngagementTypeUpdated,
  MePerformerProfile,
} from "../../api/profile";
import { isAuthFlowError, getPerformerProfileWithRetry } from "../auth/session/authFlow";
import { describeAuthError } from "../auth/session/authErrors";
import { ErrorState } from "../../ui/states/ErrorState";
import { LoadingState } from "../../ui/states/LoadingState";
import { DocumentForm } from "./DocumentForm";
import { EligibilityReasons } from "./EligibilityReasons";
import { EngagementTypeForm, engagementTypeLabels, engagementValidationStatusLabels } from "./EngagementTypeForm";
import { IdentifierForm } from "./IdentifierForm";
import { medicalBookLabels } from "./MedicalBookRequirement";
import { performerProfileQueryKey } from "./profileQuery";

const documentTypeLabels: Record<string, string> = {
  passport: "Паспорт",
  name_change_certificate: "Свидетельство о смене имени",
};

const passportKindLabels: Record<string, string> = {
  national: "Национальный",
  foreign: "Иностранный",
  other: "Другой",
};

const identifierTypeLabels: Record<string, string> = {
  inn: "ИНН",
  snils: "СНИЛС",
};

const documentVerificationLabels: Record<DocumentVerificationStatus, string> = {
  pending: "На проверке",
  verified: "Проверен",
  rejected: "Отклонён",
};

const documentStatusLabels: Record<DocumentStatus, string> = {
  pending_verification: "Ожидает проверки",
  active: "Действует",
  expired: "Истёк",
  replaced: "Заменён",
  revoked: "Отозван",
  rejected: "Отклонён",
};

const identifierVerificationLabels: Record<IdentifierVerificationStatus, string> = {
  pending: "На проверке",
  verified: "Проверен",
  rejected: "Отклонён",
};

const identifierStatusLabels: Record<IdentifierStatus, string> = {
  active: "Действует",
  merged: "Объединён",
  revoked: "Отозван",
};

function isNotLinkedError(error: unknown): boolean {
  return isApiError(error) && error.code === "performer_account_not_linked";
}

function isSyncPendingError(error: unknown): boolean {
  return (
    (isAuthFlowError(error) && error.code === "performer_profile_sync_pending") ||
    (isApiError(error) && error.code === "performer_profile_sync_pending")
  );
}

function formatOptional(value: string | null | undefined): string {
  return value ? value : "Не указан";
}

function DocumentList({ documents }: { documents: MePerformerProfile["documents"] }) {
  if (documents.length === 0) {
    return <p className="profile-empty">Документов пока нет.</p>;
  }
  return (
    <ul className="profile-list" aria-label="Документы исполнителя">
      {documents.map((document) => (
        <li key={document.document_id} className="profile-list-item">
          <dl className="offer-details profile-details">
            <div>
              <dt>ID документа</dt>
              <dd>{document.document_id}</dd>
            </div>
            <div>
              <dt>Тип документа</dt>
              <dd>
                {documentTypeLabels[document.document_type] ?? "Документ"}{" "}
                <code>{document.document_type}</code>
              </dd>
            </div>
            <div>
              <dt>Вид паспорта</dt>
              <dd>
                {document.passport_kind ? (
                  <>
                    {passportKindLabels[document.passport_kind] ?? "Вид паспорта"}{" "}
                    <code>{document.passport_kind}</code>
                  </>
                ) : (
                  "Не указан (null)"
                )}
              </dd>
            </div>
            <div>
              <dt>Страна выдачи</dt>
              <dd>{document.issuing_country_code}</dd>
            </div>
            <div>
              <dt>Проверка</dt>
              <dd>
                <span>{documentVerificationLabels[document.verification_status]}</span>{" "}
                <code>{document.verification_status}</code>
              </dd>
            </div>
            <div>
              <dt>Статус документа</dt>
              <dd>
                <span>{documentStatusLabels[document.status]}</span> <code>{document.status}</code>
              </dd>
            </div>
            <div>
              <dt>Дата выдачи</dt>
              <dd>{document.issued_at}</dd>
            </div>
            <div>
              <dt>Действует с</dt>
              <dd>{formatOptional(document.valid_from)}</dd>
            </div>
            <div>
              <dt>Действует по</dt>
              <dd>{formatOptional(document.valid_to)}</dd>
            </div>
            <div>
              <dt>Основной документ</dt>
              <dd>{document.is_primary ? "Да" : "Нет"}</dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );
}

function IdentifierList({ identifiers }: { identifiers: MePerformerProfile["identifiers"] }) {
  if (identifiers.length === 0) {
    return <p className="profile-empty">Идентификаторы не указаны.</p>;
  }
  return (
    <ul className="profile-list" aria-label="Идентификаторы исполнителя">
      {identifiers.map((identifier) => (
        <li key={identifier.identifier_id} className="profile-list-item">
          <dl className="offer-details profile-details">
            <div>
              <dt>ID идентификатора</dt>
              <dd>{identifier.identifier_id}</dd>
            </div>
            <div>
              <dt>Тип идентификатора</dt>
              <dd>
                {identifierTypeLabels[identifier.identifier_type] ?? "Идентификатор"}{" "}
                <code>{identifier.identifier_type}</code>
              </dd>
            </div>
            <div>
              <dt>Код страны</dt>
              <dd>{identifier.country_code}</dd>
            </div>
            <div>
              <dt>Проверка</dt>
              <dd>
                <span>{identifierVerificationLabels[identifier.verification_status]}</span>{" "}
                <code>{identifier.verification_status}</code>
              </dd>
            </div>
            <div>
              <dt>Статус идентификатора</dt>
              <dd>
                <span>{identifierStatusLabels[identifier.status]}</span> <code>{identifier.status}</code>
              </dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );
}

function WaitingForLinkScreen({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  return (
    <section className="auth-card" aria-labelledby="profile-waiting-title">
      <p className="eyebrow">Кабинет исполнителя</p>
      <h1 id="profile-waiting-title">Ожидается привязка аккаунта</h1>
      <div className="state-card auth-waiting" role="status">
        <p>
          Учётная запись ещё не привязана к профилю исполнителя. Повторите попытку позже, когда привязка будет
          завершена.
        </p>
        <button className="button button--secondary" type="button" onClick={onRetry} disabled={retrying}>
          {retrying ? "Проверяем…" : "Проверить снова"}
        </button>
      </div>
    </section>
  );
}

export function ProfilePage() {
  const queryClient = useQueryClient();
  const { data: profile, error, isPending, isFetching, refetch } = useQuery<MePerformerProfile, unknown>({
    queryKey: performerProfileQueryKey,
    queryFn: ({ signal }) => getPerformerProfileWithRetry({ signal }),
    retry: false,
  });

  const refreshProfile = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: performerProfileQueryKey });
  }, [queryClient]);

  const handleEngagementUpdated = useCallback(
    (updated: MeEngagementTypeUpdated) => {
      queryClient.setQueryData<MePerformerProfile>(performerProfileQueryKey, (current) =>
        current
          ? {
              ...current,
              engagement_type: updated.engagement_type,
              engagement_type_validation_status: updated.engagement_type_validation_status,
            }
          : current,
      );
    },
    [queryClient],
  );

  // 403 wins even when stale profile data is cached: losing the account link
  // must not keep showing a profile that can no longer be trusted.
  if (isNotLinkedError(error)) {
    return <WaitingForLinkScreen onRetry={() => void refetch()} retrying={isFetching} />;
  }

  if (!profile) {
    if (isPending || isFetching) {
      return (
        <section className="state-card" aria-labelledby="profile-title">
          <p className="eyebrow">Кабинет исполнителя</p>
          <h1 id="profile-title">Профиль</h1>
          <LoadingState label="Загружаем профиль" />
        </section>
      );
    }
    if (error) {
      const syncPending = isSyncPendingError(error);
      return (
        <section className="state-card state-card--profile" aria-labelledby="profile-title">
          <p className="eyebrow">Кабинет исполнителя</p>
          <h1 id="profile-title">Профиль</h1>
          <ErrorState
            title={syncPending ? "Профиль ещё синхронизируется" : "Не удалось загрузить профиль"}
            description={
              syncPending
                ? "Профиль исполнителя ещё синхронизируется. Попробуйте позже."
                : describeAuthError(error, "profile")
            }
            onRetry={() => void refetch()}
          />
        </section>
      );
    }
    return null;
  }

  const { booking_eligibility: eligibility } = profile;
  const ratingText = `${profile.rating} / ${profile.rating_max}`;
  const reasons = eligibility.reasons as readonly EligibilityReasonCode[];

  return (
    <section className="profile-page state-card" aria-labelledby="profile-title">
      <div className="profile-heading">
        <div>
          <p className="eyebrow">Кабинет исполнителя</p>
          <h1 id="profile-title">Профиль</h1>
        </div>
        {isFetching ? (
          <p className="field-hint" role="status">
            Обновляем профиль…
          </p>
        ) : null}
      </div>

      <section id="eligibility" className="profile-section" aria-labelledby="profile-eligibility-title">
        <h2 id="profile-eligibility-title">Допуск к бронированию</h2>
        <dl className="offer-details profile-details">
          <div>
            <dt>Бронирование доступно (can_book)</dt>
            <dd>{eligibility.can_book ? "Доступно" : "Недоступно"}</dd>
          </div>
        </dl>
        {eligibility.can_book ? (
          <p className="lead">Профиль готов к бронированию смен.</p>
        ) : (
          <p className="lead">Чтобы бронировать смены, устраните причины недоступности брони:</p>
        )}
        {reasons.length > 0 ? (
          <EligibilityReasons reasons={reasons} />
        ) : eligibility.can_book ? null : (
          <p className="lead">Сервер не указал причины недоступности брони.</p>
        )}
      </section>

      <section
        id="blocking"
        className={profile.booking_blocked ? "profile-section profile-section--blocked" : "profile-section"}
        aria-labelledby="profile-blocking-title"
      >
        <h2 id="profile-blocking-title">Блокировка</h2>
        {profile.booking_blocked ? (
          <div className="auth-alert" role="status">
            <p>
              Аккаунт заблокирован. Бронирование смен недоступно, но каталог смен и история остаются доступными для
              просмотра.
            </p>
          </div>
        ) : null}
        <dl className="offer-details profile-details">
          <div>
            <dt>Блокировка бронирования (booking_blocked)</dt>
            <dd>{profile.booking_blocked ? "Заблокировано" : "Не заблокировано"}</dd>
          </div>
          <div>
            <dt>Причина блокировки (block_reason)</dt>
            <dd>{profile.block_reason ?? "Не указана"}</dd>
          </div>
        </dl>
        {profile.booking_blocked ? (
          <p className="offer-actions">
            <Link className="button button--outline" to="/shifts">
              Каталог смен
            </Link>
            <Link className="button button--outline" to="/history">
              История смен
            </Link>
          </p>
        ) : null}
      </section>

      <section id="profile-details" className="profile-section" aria-labelledby="profile-details-title">
        <h2 id="profile-details-title">Основные данные</h2>
        <dl className="offer-details profile-details">
          <div>
            <dt>ID исполнителя</dt>
            <dd>{profile.person_id}</dd>
          </div>
          <div>
            <dt>Имя</dt>
            <dd>{profile.display_name}</dd>
          </div>
          <div>
            <dt>Телефон</dt>
            <dd>{profile.phone ?? "Не указан"}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{profile.email ?? "Не указан"}</dd>
          </div>
          <div>
            <dt>Стадия воронки (funnel_stage)</dt>
            <dd>
              <code>{profile.funnel_stage}</code>
            </dd>
          </div>
          <div>
            <dt>Недостающие документы (missing_documents)</dt>
            <dd>
              {profile.missing_documents.length > 0
                ? profile.missing_documents.join(", ")
                : "Недостающих документов нет"}
            </dd>
          </div>
          <div>
            <dt>Обновлено (updated_at)</dt>
            <dd>
              <time dateTime={profile.updated_at}>{profile.updated_at}</time>
            </dd>
          </div>
        </dl>
      </section>

      <section id="rating" className="profile-section" aria-labelledby="profile-rating-title">
        <h2 id="profile-rating-title">Рейтинг</h2>
        <dl className="offer-details profile-details">
          <div>
            <dt>Рейтинг (rating / rating_max)</dt>
            <dd>
              <span>{ratingText}</span>
            </dd>
          </div>
        </dl>
        <p className="field-hint">Значение рейтинга приходит из OMS2 и не пересчитывается в приложении.</p>
        <p>
          <Link to="/history">История рейтинга</Link>
        </p>
      </section>

      <section id="medical-book" className="profile-section" aria-labelledby="profile-medical-title">
        <h2 id="profile-medical-title">Медкнижка</h2>
        <dl className="offer-details profile-details">
          <div>
            <dt>Статус медкнижки (medical_book_status)</dt>
            <dd>
              <span>{medicalBookLabels[profile.medical_book_status]}</span>{" "}
              <code>{profile.medical_book_status}</code>
            </dd>
          </div>
        </dl>
        <p className="field-hint">
          Статус медкнижки меняет оператор после проверки. Приложение не отправляет запрос на изменение медкнижки.
        </p>
        {profile.medical_book_status === "none" ? (
          <p className="auth-notice">
            Медкнижка не указана. Смены с требованием медкнижки «непищевая» (non_food) или «пищевая» (food) недоступны
            для бронирования, пока оператор не подтвердит медкнижку.
          </p>
        ) : null}
      </section>

      <section id="documents" className="profile-section" aria-labelledby="profile-documents-title">
        <h2 id="profile-documents-title">Документы</h2>
        <DocumentList documents={profile.documents} />
        <DocumentForm onProfileChanged={refreshProfile} />
      </section>

      <section id="identifiers" className="profile-section" aria-labelledby="profile-identifiers-title">
        <h2 id="profile-identifiers-title">Идентификаторы</h2>
        <IdentifierList identifiers={profile.identifiers} />
        <IdentifierForm onProfileChanged={refreshProfile} />
      </section>

      <section id="engagement-type" className="profile-section">
        <h2 id="profile-engagement-title">Тип занятости</h2>
        <dl className="offer-details profile-details">
          <div>
            <dt>Тип занятости (engagement_type)</dt>
            <dd>
              {profile.engagement_type ? (
                <>
                  <span>{engagementTypeLabels[profile.engagement_type]}</span>{" "}
                  <code>{profile.engagement_type}</code>
                </>
              ) : (
                <>
                  <span>Не выбран</span> <code>null</code>
                </>
              )}
            </dd>
          </div>
          <div>
            <dt>Статус проверки (engagement_type_validation_status)</dt>
            <dd>
              <span>{engagementValidationStatusLabels[profile.engagement_type_validation_status]}</span>{" "}
              <code>{profile.engagement_type_validation_status}</code>
            </dd>
          </div>
        </dl>
        <EngagementTypeForm
          currentType={profile.engagement_type}
          validationStatus={profile.engagement_type_validation_status}
          onUpdated={handleEngagementUpdated}
          onProfileChanged={refreshProfile}
        />
      </section>
    </section>
  );
}
