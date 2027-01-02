import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MedicalBookRequirementNotice, isMedicalBookSufficient } from "../../src/features/profile/MedicalBookRequirement";

function renderNotice(medicalBookStatus: "none" | "non_food" | "food", requiredStatus: "none" | "non_food" | "food" | null) {
  return render(
    <MemoryRouter>
      <MedicalBookRequirementNotice medicalBookStatus={medicalBookStatus} requiredStatus={requiredStatus} />
    </MemoryRouter>,
  );
}

describe("medical book requirement notice", () => {
  afterEach(() => {
    cleanup();
  });

  it.each(["non_food", "food"] as const)(
    "explains why a shift requiring %s is unavailable when medical_book_status is none and links to the profile",
    (requiredStatus) => {
      const fetchSpy = vi.spyOn(globalThis, "fetch");
      renderNotice("none", requiredStatus);

      expect(screen.getByRole("heading", { name: "Смена недоступна для бронирования" })).toBeInTheDocument();
      expect(screen.getByText(new RegExp(requiredStatus))).toBeInTheDocument();
      expect(screen.getByText(/Статус медкнижки меняет оператор/)).toBeInTheDocument();
      const link = screen.getByRole("link", { name: "Перейти в профиль" });
      expect(link).toHaveAttribute("href", "/profile#medical-book");
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
      expect(fetchSpy).not.toHaveBeenCalled();
      fetchSpy.mockRestore();
    },
  );

  it("does not offer to change medical_book_status from the client", () => {
    renderNotice("none", "food");
    expect(screen.queryByText(/изменить статус/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("matches the medical book sufficiency matrix", () => {
    expect(isMedicalBookSufficient("none", "none")).toBe(true);
    expect(isMedicalBookSufficient("none", null)).toBe(true);
    expect(isMedicalBookSufficient("none", "non_food")).toBe(false);
    expect(isMedicalBookSufficient("none", "food")).toBe(false);
    expect(isMedicalBookSufficient("non_food", "non_food")).toBe(true);
    expect(isMedicalBookSufficient("non_food", "food")).toBe(false);
    expect(isMedicalBookSufficient("food", "non_food")).toBe(true);
    expect(isMedicalBookSufficient("food", "food")).toBe(true);
  });

  it("renders nothing when the medical book satisfies the shift requirement", () => {
    const { container } = renderNotice("food", "non_food");
    expect(container).toBeEmptyDOMElement();
  });
});
