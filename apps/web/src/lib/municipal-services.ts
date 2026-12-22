/**
 * The municipal services directory taxonomy, ported from the municipal
 * exploration. One page per secretariat: a service either points at the Civic
 * Record pages that already serve it, or carries an honest informational
 * ficha when no module exists yet.
 *
 * Labels live in the message catalogs; this module holds only slugs, message
 * keys and routes. It never stores contacts, fees or live data, so nothing
 * here can go stale or invent official information.
 */

/** Live-map pulse categories, shared with the map layers. */
export const PULSE_CATEGORIES = [
  "civil_protection",
  "road_closure",
  "event",
  "budget_vote",
  "suggestion",
  "environment",
] as const;

export type PulseCategory = (typeof PULSE_CATEGORIES)[number];

/** Civic Record pages a municipal service page may point at. */
export const SERVICE_RECORD_ROUTES = [
  "/alerts",
  "/roads",
  "/events",
  "/suggest",
  "/support-points",
  "/map",
  "/territorial",
  "/risks",
  "/documents",
  "/settings",
] as const;

export type ServiceRecordRoute = (typeof SERVICE_RECORD_ROUTES)[number];

export interface ServiceRecordLink {
  href: ServiceRecordRoute;
  /** Existing navigation label key: the module keeps its own name. */
  labelKey: string;
}

export const MUNICIPAL_SERVICE_SLUGS = [
  "protecao-civil",
  "estradas-mobilidade",
  "seguranca-fiscalizacao",
  "eventos-cultura",
  "educacao-juventude",
  "saude-bem-estar",
  "acao-social-habitacao",
  "ambiente-residuos",
  "urbanismo-obras",
  "sugestoes-311",
  "inovacao-smart-city",
  "orcamento-assembleia",
  "registo-atendimento",
  "financas-taxas",
] as const;

export type MunicipalServiceSlug = (typeof MUNICIPAL_SERVICE_SLUGS)[number];

interface MunicipalServiceBase {
  slug: MunicipalServiceSlug;
  titleKey: string;
  summaryKey: string;
  pulseCategory: PulseCategory;
}

/** A service with at least one real Civic Record page today. */
export interface ModuleBackedService extends MunicipalServiceBase {
  records: readonly [ServiceRecordLink, ...ServiceRecordLink[]];
  ficha?: never;
}

/** A service with no Civic Record module yet: what it is, how to reach us. */
export interface FichaService extends MunicipalServiceBase {
  records?: never;
  ficha: {
    /** The summary doubles as "what this service is"; this is today's path. */
    todayKey: string;
  };
}

export type MunicipalService = ModuleBackedService | FichaService;

const TODAY_KEY = "services.todayBody";

/**
 * Exhaustive by construction: the record is keyed by the slug union, so a new
 * slug fails typecheck until it gets its page data.
 */
const BY_SLUG: Record<MunicipalServiceSlug, MunicipalService> = {
  "protecao-civil": {
    slug: "protecao-civil",
    titleKey: "services.secretariats.protecao-civil.title",
    summaryKey: "services.secretariats.protecao-civil.summary",
    pulseCategory: "civil_protection",
    records: [
      { href: "/alerts", labelKey: "nav.alerts" },
      { href: "/support-points", labelKey: "nav.supportPoints" },
      { href: "/risks", labelKey: "nav.risks" },
    ],
  },
  "estradas-mobilidade": {
    slug: "estradas-mobilidade",
    titleKey: "services.secretariats.estradas-mobilidade.title",
    summaryKey: "services.secretariats.estradas-mobilidade.summary",
    pulseCategory: "road_closure",
    records: [
      { href: "/roads", labelKey: "nav.roads" },
      { href: "/map", labelKey: "nav.map" },
    ],
  },
  "seguranca-fiscalizacao": {
    slug: "seguranca-fiscalizacao",
    titleKey: "services.secretariats.seguranca-fiscalizacao.title",
    summaryKey: "services.secretariats.seguranca-fiscalizacao.summary",
    pulseCategory: "road_closure",
    ficha: { todayKey: TODAY_KEY },
  },
  "eventos-cultura": {
    slug: "eventos-cultura",
    titleKey: "services.secretariats.eventos-cultura.title",
    summaryKey: "services.secretariats.eventos-cultura.summary",
    pulseCategory: "event",
    records: [{ href: "/events", labelKey: "nav.events" }],
  },
  "educacao-juventude": {
    slug: "educacao-juventude",
    titleKey: "services.secretariats.educacao-juventude.title",
    summaryKey: "services.secretariats.educacao-juventude.summary",
    pulseCategory: "event",
    ficha: { todayKey: TODAY_KEY },
  },
  "saude-bem-estar": {
    slug: "saude-bem-estar",
    titleKey: "services.secretariats.saude-bem-estar.title",
    summaryKey: "services.secretariats.saude-bem-estar.summary",
    pulseCategory: "civil_protection",
    ficha: { todayKey: TODAY_KEY },
  },
  "acao-social-habitacao": {
    slug: "acao-social-habitacao",
    titleKey: "services.secretariats.acao-social-habitacao.title",
    summaryKey: "services.secretariats.acao-social-habitacao.summary",
    pulseCategory: "suggestion",
    ficha: { todayKey: TODAY_KEY },
  },
  "ambiente-residuos": {
    slug: "ambiente-residuos",
    titleKey: "services.secretariats.ambiente-residuos.title",
    summaryKey: "services.secretariats.ambiente-residuos.summary",
    pulseCategory: "environment",
    records: [
      { href: "/risks", labelKey: "nav.risks" },
      { href: "/support-points", labelKey: "nav.supportPoints" },
    ],
  },
  "urbanismo-obras": {
    slug: "urbanismo-obras",
    titleKey: "services.secretariats.urbanismo-obras.title",
    summaryKey: "services.secretariats.urbanismo-obras.summary",
    pulseCategory: "road_closure",
    records: [
      { href: "/territorial", labelKey: "nav.territorial" },
      { href: "/map", labelKey: "nav.map" },
    ],
  },
  "sugestoes-311": {
    slug: "sugestoes-311",
    titleKey: "services.secretariats.sugestoes-311.title",
    summaryKey: "services.secretariats.sugestoes-311.summary",
    pulseCategory: "suggestion",
    records: [{ href: "/suggest", labelKey: "nav.suggest" }],
  },
  "inovacao-smart-city": {
    slug: "inovacao-smart-city",
    titleKey: "services.secretariats.inovacao-smart-city.title",
    summaryKey: "services.secretariats.inovacao-smart-city.summary",
    pulseCategory: "environment",
    ficha: { todayKey: TODAY_KEY },
  },
  "orcamento-assembleia": {
    slug: "orcamento-assembleia",
    titleKey: "services.secretariats.orcamento-assembleia.title",
    summaryKey: "services.secretariats.orcamento-assembleia.summary",
    pulseCategory: "budget_vote",
    ficha: { todayKey: TODAY_KEY },
  },
  "registo-atendimento": {
    slug: "registo-atendimento",
    titleKey: "services.secretariats.registo-atendimento.title",
    summaryKey: "services.secretariats.registo-atendimento.summary",
    pulseCategory: "suggestion",
    ficha: { todayKey: TODAY_KEY },
  },
  "financas-taxas": {
    slug: "financas-taxas",
    titleKey: "services.secretariats.financas-taxas.title",
    summaryKey: "services.secretariats.financas-taxas.summary",
    pulseCategory: "budget_vote",
    ficha: { todayKey: TODAY_KEY },
  },
};

/** The directory in reading order: operations first, desks and finance last. */
export const MUNICIPAL_SERVICES: readonly MunicipalService[] =
  MUNICIPAL_SERVICE_SLUGS.map((slug) => BY_SLUG[slug]);

export function getMunicipalService(
  slug: string,
): MunicipalService | undefined {
  return Object.hasOwn(BY_SLUG, slug)
    ? BY_SLUG[slug as MunicipalServiceSlug]
    : undefined;
}

/** The first real page of a service, or its ficha when no module exists. */
export function primaryHref(service: MunicipalService): string {
  return service.records?.[0]?.href ?? `/services/${service.slug}`;
}
