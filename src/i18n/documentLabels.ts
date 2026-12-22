import type { Translate } from "./language";

export type DocumentCategory =
  | "passport"
  | "visa"
  | "residence"
  | "registration"
  | "identity"
  | "other";

/**
 * Maps stored documentType aliases to a display-only category. The stored
 * value is never normalized or written back.
 */
export function documentCategory(raw: string | null | undefined): DocumentCategory {
  const value = String(raw ?? "").trim().toLocaleLowerCase();
  if (/visa|виз|vízum|vizum/.test(value)) return "visa";
  if (/registration|регистр|пропис|přihláš|prihlas|meld[eu]/.test(value)) return "registration";
  if (/residence|pobyt|permit|внж|пмж|povolení|povoleni|aufenthaltstitel/.test(value)) return "residence";
  if (/passport|паспорт|cestovní pas|cestovni pas|travel.doc/.test(value)) return "passport";
  if (/identity|national.id|id.card|občansk|obcansk|удостовер|idcard/.test(value)) return "identity";
  return "other";
}

export function documentTypeLabel(raw: string | null | undefined, t: Translate): string {
  const value = String(raw ?? "").trim();
  if (!value) return t("Документ");
  switch (documentCategory(value)) {
    case "passport": return t("Паспорт");
    case "visa": return t("Виза");
    case "residence": return t("ВНЖ");
    case "registration": return t("Регистрация");
    case "identity": return t("Удостоверение");
    default:
      return /other|друг|jiný|jiny/.test(value.toLocaleLowerCase())
        ? t("Другой документ")
        : value;
  }
}
