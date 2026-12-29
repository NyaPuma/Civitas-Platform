import { localeMetadata, type LocaleCode } from "@civitas/contracts";

function intlTag(locale: LocaleCode): string {
  return localeMetadata(locale).intlTag;
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>();
const numberFormatters = new Map<string, Intl.NumberFormat>();
const currencyFormatters = new Map<string, Intl.NumberFormat>();
const percentFormatters = new Map<string, Intl.NumberFormat>();

/** Municipal default zone (Fase 1): dates render in Europe/Lisbon unless a
 * tenant configured another IANA zone in its profile. */
export const DEFAULT_TIME_ZONE = "Europe/Lisbon";

function dateCacheKey(locale: LocaleCode, timeZone?: string): string {
  return `${locale}|${timeZone ?? DEFAULT_TIME_ZONE}`;
}

function dateFormatter(
  locale: LocaleCode,
  timeZone?: string,
): Intl.DateTimeFormat {
  const key = dateCacheKey(locale, timeZone);
  const zone = timeZone ?? DEFAULT_TIME_ZONE;
  let formatter = dateFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(intlTag(locale), {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: zone,
    });
    dateFormatters.set(key, formatter);
  }
  return formatter;
}

function dateTimeFormatter(
  locale: LocaleCode,
  timeZone?: string,
): Intl.DateTimeFormat {
  const key = dateCacheKey(locale, timeZone);
  const zone = timeZone ?? DEFAULT_TIME_ZONE;
  let formatter = dateTimeFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(intlTag(locale), {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: zone,
    });
    dateTimeFormatters.set(key, formatter);
  }
  return formatter;
}

function numberFormatter(locale: LocaleCode): Intl.NumberFormat {
  let formatter = numberFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(intlTag(locale));
    numberFormatters.set(locale, formatter);
  }
  return formatter;
}

function currencyFormatter(locale: LocaleCode): Intl.NumberFormat {
  let formatter = currencyFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(intlTag(locale), {
      style: "currency",
      currency: "EUR",
    });
    currencyFormatters.set(locale, formatter);
  }
  return formatter;
}

function percentFormatter(locale: LocaleCode): Intl.NumberFormat {
  let formatter = percentFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(intlTag(locale), {
      style: "percent",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    percentFormatters.set(locale, formatter);
  }
  return formatter;
}

export function formatDate(
  locale: LocaleCode,
  date: Date,
  timeZone?: string,
): string {
  return dateFormatter(locale, timeZone).format(date);
}

export function formatDateTime(
  locale: LocaleCode,
  date: Date,
  timeZone?: string,
): string {
  return dateTimeFormatter(locale, timeZone).format(date);
}

export function formatNumber(locale: LocaleCode, value: number): string {
  return numberFormatter(locale).format(value);
}

/** Euro amounts arrive in cents from the API; the browser only formats them. */
// shortcut: EUR is the only currency, add a tenant currency setting when a
// municipality outside the euro area uses the platform.
export function formatCurrency(locale: LocaleCode, cents: number): string {
  return currencyFormatter(locale).format(cents / 100);
}

/** A share in percent, two decimals: 50 -> "50.00%" (en-GB), "50,00%" (pt-PT). */
export function formatPercent(locale: LocaleCode, value: number): string {
  return percentFormatter(locale).format(value / 100);
}

/** Area in square metres; the unit is appended (Intl has no area unit here). */
export function formatArea(locale: LocaleCode, squareMetres: number): string {
  return `${formatNumber(locale, squareMetres)} m²`;
}
