// Phone numbers for a form with a country-code picker (bookings, rentals, reservations, forms): the picker's options and flags, the default
// country, the typed number → the international form Wix stores ("+972546798034"), and the check
// before submit. Pure, no dependencies; the country list is phone-countries.ts. Wix rejects a
// number without its country code (FORMAT_ERROR, INVALID_PHONE_COUNTRY_CODE_ERROR).
import { PHONE_COUNTRIES, type PhoneCountry } from "./phone-countries";

export { PHONE_COUNTRIES };
export type { PhoneCountry };

/** Wix Forms' wording for a phone number it can't accept. */
export const PHONE_ERROR_MESSAGE = "Enter a valid phone number.";

/** The country used when nothing else names one. */
export const FALLBACK_PHONE_COUNTRY = "US";

/** One option of the picker. */
export interface PhoneCountryOption extends PhoneCountry {
  /** The emoji flag ("🇮🇱"). */
  flag: string;
  /** "+972". */
  dialLabel: string;
  /** The option's text, "Israel +972". The name comes first so typing a name jumps to it. */
  label: string;
}

const BY_ISO = new Map(PHONE_COUNTRIES.map((c) => [c.iso2, c]));
const DIALS = new Set(PHONE_COUNTRIES.map((c) => c.dial));
// Countries whose numbers keep the leading 0 after the country code (Italian landlines: +39 06…).
const KEEPS_TRUNK_ZERO = new Set(["IT", "SM", "VA"]);

/** The flag emoji of an ISO-2 code (two regional indicator letters); "" for anything else. */
export function flagEmoji(iso2: string | null | undefined): string {
  const code = String(iso2 ?? "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return "";
  return String.fromCodePoint(...[...code].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

/** The list entry for an ISO-2 code, any case. */
export function findPhoneCountry(iso2: string | null | undefined): PhoneCountry | undefined {
  return iso2 ? BY_ISO.get(String(iso2).toUpperCase()) : undefined;
}

/**
 * The picker's options, by name. `allowed` (ISO-2 codes, the form's allowed countries) narrows the
 * list; empty or absent means every country.
 */
export function phoneCountryOptions(allowed?: readonly string[] | null): PhoneCountryOption[] {
  const only = allowed?.length ? new Set(allowed.map((c) => String(c).toUpperCase())) : null;
  return PHONE_COUNTRIES.filter((c) => !only || only.has(c.iso2)).map((c) => ({
    ...c,
    flag: flagEmoji(c.iso2),
    dialLabel: `+${c.dial}`,
    label: `${c.name} +${c.dial}`,
  }));
}

/** What the closed picker shows: "🇮🇱 +972" ("" for an unknown code). */
export function phoneCountryLabel(iso2: string | null | undefined): string {
  const c = findPhoneCountry(iso2);
  return c ? `${flagEmoji(c.iso2)} +${c.dial}` : "";
}

/** The region of a BCP 47 locale ("he-IL" → "IL", "fr" → "FR" via likely subtags); undefined when none. */
export function regionOfLocale(locale: string | null | undefined): string | undefined {
  if (!locale) return undefined;
  try {
    const L = (Intl as any).Locale;
    if (L) {
      const loc = new L(locale);
      const region: string | undefined = loc.region ?? loc.maximize?.().region;
      if (region && /^[A-Z]{2}$/.test(region)) return region;
    }
  } catch {
    // an unparsable tag falls through to the plain split
  }
  const part = locale.split(/[-_]/)[1];
  return part && /^[A-Za-z]{2}$/.test(part) ? part.toUpperCase() : undefined;
}

/** The browser's language ("he-IL"), or undefined outside a browser. */
export function browserLocale(): string | undefined {
  return typeof navigator !== "undefined" && typeof navigator.language === "string" ? navigator.language : undefined;
}

/**
 * The country a phone field starts on: the form field's own default, then the site's business
 * country, then the region of the visitor's locale (`navigator.language` when not given), else "US".
 * A candidate outside `allowed` (non-empty) is skipped, and then the first allowed country is the last resort.
 */
export function defaultPhoneCountry({
  fieldDefault,
  businessCountry,
  locale = browserLocale(),
  allowed,
}: { fieldDefault?: string | null; businessCountry?: string | null; locale?: string | null; allowed?: readonly string[] | null } = {}): string {
  const only = allowed?.length ? allowed.map((c) => String(c).toUpperCase()) : null;
  const ok = (c: string | null | undefined): c is string => !!findPhoneCountry(c) && (!only || only.includes(String(c).toUpperCase()));
  for (const candidate of [fieldDefault, businessCountry, regionOfLocale(locale), FALLBACK_PHONE_COUNTRY]) {
    if (ok(candidate)) return String(candidate).toUpperCase();
  }
  return only?.find((c) => findPhoneCountry(c)) ?? FALLBACK_PHONE_COUNTRY;
}

/**
 * The typed number in international form: "+<country code><digits>". Spaces, dashes, dots, slashes
 * and brackets are dropped. A number typed with "+" (or "00") already has its country code and is
 * kept as typed. Otherwise one national trunk 0 is dropped ("0546798034" in IL → "+972546798034";
 * Italy, San Marino and the Vatican keep it), and a NANP number typed with its leading 1 keeps a
 * single 1. "" for an empty value; bare digits (no "+", so not valid) for an unknown country.
 */
export function toInternationalPhone(countryIso2: string | null | undefined, typed: string | null | undefined): string {
  const raw = String(typed ?? "").trim();
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) return `+${digits}`;
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  const country = findPhoneCountry(countryIso2);
  if (!country) return digits;
  let national = digits;
  if (national.startsWith("0") && !KEEPS_TRUNK_ZERO.has(country.iso2)) national = national.slice(1);
  if (country.dial === "1" && national.length === 11 && national.startsWith("1")) national = national.slice(1);
  // Russia and Kazakhstan (+7) dial a national number with the trunk prefix 8: "8 999 123 45 67".
  if (country.dial === "7" && national.length === 11 && national.startsWith("8")) national = national.slice(1);
  return `+${country.dial}${national}`;
}

/**
 * Whether an international number can be sent: "+", a known country code, then digits only, 7 to 15
 * digits in all (E.164 allows 15). A NANP number (+1) is 10 digits after the 1, its area code not
 * starting with 0 or 1.
 */
export function isValidInternationalPhone(value: string | null | undefined): boolean {
  const v = String(value ?? "");
  if (!/^\+[1-9]\d{6,14}$/.test(v)) return false;
  const digits = v.slice(1);
  if (digits.startsWith("1")) return /^1[2-9]\d{9}$/.test(digits);
  for (let n = 1; n <= 3; n++) if (DIALS.has(digits.slice(0, n))) return true;
  return false;
}

/**
 * The check a form runs before submit: the typed text holds only digits, spaces, dashes, dots,
 * slashes, brackets and one leading "+", its international form is valid, and, when the field
 * allows only some countries (`allowed`, ISO-2), its country code is one of theirs.
 */
export function isValidPhone(countryIso2: string | null | undefined, typed: string | null | undefined, allowed?: readonly string[] | null): boolean {
  const raw = String(typed ?? "").trim();
  if (!/^\+?[\d\s\-./()]+$/.test(raw)) return false;
  const international = toInternationalPhone(countryIso2, raw);
  if (!isValidInternationalPhone(international)) return false;
  if (!allowed?.length) return true;
  return allowed.some((c) => {
    const dial = findPhoneCountry(c)?.dial;
    return !!dial && international.startsWith(`+${dial}`);
  });
}

/** PHONE_ERROR_MESSAGE when a filled number fails `isValidPhone`; null when it passes or is empty. */
export function phoneError(countryIso2: string | null | undefined, typed: string | null | undefined, allowed?: readonly string[] | null): string | null {
  if (!String(typed ?? "").trim()) return null;
  return isValidPhone(countryIso2, typed, allowed) ? null : PHONE_ERROR_MESSAGE;
}
