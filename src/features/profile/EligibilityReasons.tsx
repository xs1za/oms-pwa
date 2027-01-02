import type { EligibilityReasonCode } from "../../api/profile.types";

export type EligibilityReasonInfo = {
  code: EligibilityReasonCode;
  text: string;
  linkLabel: string;
  href: string;
};

export const eligibilityReasonDetails: Readonly<Record<EligibilityReasonCode, EligibilityReasonInfo>> = {
  profile_incomplete: {
    code: "profile_incomplete",
    text: "Заполнить основные данные профиля у оператора или в разделе профиля.",
    linkLabel: "Основные данные профиля",
    href: "#profile-details",
  },
  documents_pending: {
    code: "documents_pending",
    text: "Документы на проверке. Раздел документов показывает состав и статус.",
    linkLabel: "Раздел документов",
    href: "#documents",
  },
  documents_rejected: {
    code: "documents_rejected",
    text: "Документы отклонены. Раздел документов показывает отклонённые записи и позволяет добавить новый документ.",
    linkLabel: "Добавить документ",
    href: "#documents",
  },
  engagement_type_not_verified: {
    code: "engagement_type_not_verified",
    text: "Тип занятости не подтверждён. Раздел типа занятости.",
    linkLabel: "Раздел типа занятости",
    href: "#engagement-type",
  },
  medical_book_missing: {
    code: "medical_book_missing",
    text: "Медкнижка не указана. Раздел медкнижки объясняет требование и текущий статус.",
    linkLabel: "Раздел медкнижки",
    href: "#medical-book",
  },
  account_blocked: {
    code: "account_blocked",
    text: "Аккаунт заблокирован. Раздел блокировки показывает block_reason.",
    linkLabel: "Раздел блокировки",
    href: "#blocking",
  },
  rating_blocked: {
    code: "rating_blocked",
    text: "Рейтинг ниже порога. Раздел рейтинга показывает значение и ссылку на историю.",
    linkLabel: "Раздел рейтинга",
    href: "#rating",
  },
};

export const eligibilityReasonCodes: readonly EligibilityReasonCode[] = [
  "profile_incomplete",
  "documents_pending",
  "documents_rejected",
  "engagement_type_not_verified",
  "medical_book_missing",
  "account_blocked",
  "rating_blocked",
];

export function describeEligibilityReason(reason: string): string {
  const info = eligibilityReasonDetails[reason as EligibilityReasonCode];
  return info ? info.text : "Профиль требует проверки.";
}

type EligibilityReasonsProps = {
  reasons: readonly string[];
};

export function EligibilityReasons({ reasons }: EligibilityReasonsProps) {
  if (reasons.length === 0) return null;
  return (
    <ul className="eligibility-reasons">
      {reasons.map((reason) => {
        const info = eligibilityReasonDetails[reason as EligibilityReasonCode];
        if (!info) {
          return (
            <li key={reason} data-reason={reason}>
              <span>Профиль требует проверки.</span> <span className="reason-code">({reason})</span>
            </li>
          );
        }
        return (
          <li key={reason} data-reason={reason}>
            <span>{info.text}</span>{" "}
            <a href={info.href}>{info.linkLabel}</a>{" "}
            <span className="reason-code">({info.code})</span>
          </li>
        );
      })}
    </ul>
  );
}
