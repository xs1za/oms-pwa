import { Link } from "react-router-dom";
import type { MedicalBookStatus } from "../../api/profile.types";

export const medicalBookLabels: Record<MedicalBookStatus, string> = {
  none: "Не указана",
  non_food: "Непищевая",
  food: "Пищевая",
};

export function isMedicalBookSufficient(
  medicalBookStatus: MedicalBookStatus,
  requiredStatus: MedicalBookStatus | null | undefined,
): boolean {
  if (!requiredStatus || requiredStatus === "none") return true;
  if (medicalBookStatus === "food") return true;
  if (medicalBookStatus === "non_food") return requiredStatus === "non_food";
  return false;
}

type MedicalBookRequirementNoticeProps = {
  medicalBookStatus: MedicalBookStatus;
  requiredStatus: MedicalBookStatus | null | undefined;
};

/**
 * Explains why a catalog shift that requires a medical book is unavailable.
 * It only shows the server-side requirement; it never attempts to change
 * medical_book_status because that field is managed by an operator in OMS2.
 * Shift cards and shift detail render this component in PWA-FE-0004.
 */
export function MedicalBookRequirementNotice({
  medicalBookStatus,
  requiredStatus,
}: MedicalBookRequirementNoticeProps) {
  if (isMedicalBookSufficient(medicalBookStatus, requiredStatus)) return null;
  if (!requiredStatus || requiredStatus === "none") return null;

  return (
    <div className="offer-unavailable profile-medical-requirement" role="alert">
      <h2>Смена недоступна для бронирования</h2>
      <p>
        Для смены требуется медицинская книжка: {medicalBookLabels[requiredStatus]}{" "}
        (<code>{requiredStatus}</code>). Ваш статус медкнижки: {medicalBookLabels[medicalBookStatus]}{" "}
        (<code>{medicalBookStatus}</code>).
      </p>
      <p>
        Статус медкнижки меняет оператор после проверки. В приложении его изменить нельзя — бронирование станет
        доступно после обновления статуса.
      </p>
      <Link className="button button--outline" to="/profile#medical-book">
        Перейти в профиль
      </Link>
    </div>
  );
}
