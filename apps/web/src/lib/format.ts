import { localeMetadata, type LocaleCode } from "@civitas/contracts";

function intlTag(locale: LocaleCode): string {
  return localeMetadata(locale).intlTag;
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>();
const numberFormatters = new Map<string, Intl.NumberFormat>();

function dateFormatter(locale: LocaleCode): Intl.DateTimeFormat {
  let formatter = dateFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(intlTag(locale), {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    dateFormatters.set(locale, formatter);
  }
  return formatter;
}

function dateTimeFormatter(locale: LocaleCode): Intl.DateTimeFormat {
  let formatter = dateTimeFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(intlTag(locale), {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    dateTimeFormatters.set(locale, formatter);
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

export function formatDate(locale: LocaleCode, date: Date): string {
  return dateFormatter(locale).format(date);
}

export function formatDateTime(locale: LocaleCode, date: Date): string {
  return dateTimeFormatter(locale).format(date);
}

export function formatNumber(locale: LocaleCode, value: number): string {
  return numberFormatter(locale).format(value);
}

/** Area in square metres; the unit is appended (Intl has no area unit here). */
export function formatArea(locale: LocaleCode, squareMetres: number): string {
  return `${formatNumber(locale, squareMetres)} m²`;
}
