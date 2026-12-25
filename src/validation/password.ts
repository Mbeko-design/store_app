/** App lock password (no username). */
export const APP_PASSWORD = "1012";

export const UNLOCK_STORAGE_KEY = "basata-tech-unlocked";

const ARABIC_INDIC = /[٠-٩]/g;
const EXT_ARABIC_INDIC = /[۰-۹]/g;

export function normalizePasswordInput(raw: string): string {
  return raw
    .trim()
    .replace(ARABIC_INDIC, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(EXT_ARABIC_INDIC, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[\s-]/g, "");
}

export function isValidAppPassword(raw: string): boolean {
  const normalized = normalizePasswordInput(raw);
  return normalized === APP_PASSWORD;
}

/** POS and returns stay usable without unlocking the rest of the app. */
export function isUnlockedRoute(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  return normalized === "/shop/pos" || normalized === "/shop/returns";
}
