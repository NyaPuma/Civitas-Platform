import type { SessionUser } from "@civitas/contracts";

export interface NavItem {
  href: string;
  labelKey: string;
  requires?: "admin" | "platform";
}

const anonymousNavigation: NavItem[] = [
  { href: "/", labelKey: "nav.home" },
  { href: "/services", labelKey: "nav.services" },
  { href: "/search", labelKey: "nav.search" },
  { href: "/faq", labelKey: "nav.faq" },
  { href: "/service-status", labelKey: "nav.serviceStatus" },
  { href: "/edicts", labelKey: "nav.edicts" },
  { href: "/alerts", labelKey: "nav.alerts" },
  { href: "/roads", labelKey: "nav.roads" },
  { href: "/support-points", labelKey: "nav.supportPoints" },
  { href: "/risks", labelKey: "nav.risks" },
  { href: "/coverage", labelKey: "nav.coverage" },
  { href: "/toponymy", labelKey: "nav.toponymy" },
  { href: "/weather", labelKey: "nav.weather" },
  { href: "/map", labelKey: "nav.map" },
  { href: "/documents", labelKey: "nav.documents" },
  { href: "/open-data", labelKey: "openData.navPublic" },
  { href: "/events", labelKey: "nav.events" },
  { href: "/news", labelKey: "nav.news" },
  { href: "/careers", labelKey: "nav.careers" },
  { href: "/suppliers", labelKey: "nav.suppliers" },
  { href: "/participation", labelKey: "nav.participation" },
  { href: "/assemblies", labelKey: "nav.assemblies" },
  { href: "/suggest", labelKey: "nav.suggest" },
  { href: "/balcao", labelKey: "servico.title" },
  { href: "/appointments", labelKey: "servico.appointmentsTitle" },
  { href: "/complaints", labelKey: "servico.complaintsTitle" },
  { href: "/payments", labelKey: "servico.paymentsTitle" },
  { href: "/transparency", labelKey: "transparency.title" },
  { href: "/licensing", labelKey: "urbanismo.title" },
  { href: "/housing", labelKey: "verticals.housingTitle" },
  { href: "/education", labelKey: "verticals.educationTitle" },
  { href: "/culture", labelKey: "verticals.cultureTitle" },
  { href: "/associations", labelKey: "verticals.associationsTitle" },
  { href: "/health", labelKey: "verticals.healthTitle" },
  { href: "/tourism", labelKey: "verticals.tourismTitle" },
  { href: "/commerce", labelKey: "verticals.commerceTitle" },
  { href: "/cemeteries", labelKey: "verticals.cemeteriesTitle" },
  { href: "/social-support", labelKey: "verticals.socialTitle" },
  { href: "/freguesias", labelKey: "freguesia.title" },
  { href: "/accessibility", labelKey: "accessibility.title" },
  { href: "/mobility", labelKey: "nav.mobility" },
  { href: "/login", labelKey: "common.signIn" },
];

/**
 * Management boards of the participation domain this member may open. The
 * entries only mirror the permissions the routes already enforce, so a hidden
 * link is a convenience and never the gate.
 */
export function participationManagementEntries(
  session: SessionUser | null,
): NavItem[] {
  if (!session) return [];
  const entries: NavItem[] = [];
  if (session.permissions.includes("assembly:manage")) {
    entries.push({ href: "/assemblies/manage", labelKey: "nav.assembliesManage" });
  }
  if (session.permissions.includes("participation:review")) {
    entries.push({ href: "/participation/review", labelKey: "review.title" });
  }
  if (
    session.permissions.includes("participation:manage") ||
    session.permissions.includes("participation:publish")
  ) {
    entries.push({ href: "/participation/results", labelKey: "results.title" });
  }
  return entries;
}

/**
 * The masthead's reading order for the current visitor. This only hides links
 * a page would reject anyway: every page keeps its own authorization guard.
 */
export function navigationFor(session: SessionUser | null): NavItem[] {
  if (!session) return anonymousNavigation;
  const items: NavItem[] = [
    { href: "/workspace", labelKey: "nav.workspace" },
    ...(session.permissions.includes("layers:read")
      ? [{ href: "/workspace/open-data", labelKey: "openData.navStaff" }]
      : []),
    { href: "/open-data", labelKey: "openData.navPublic" },
    { href: "/services", labelKey: "nav.services" },
    { href: "/search", labelKey: "nav.search" },
    { href: "/faq", labelKey: "nav.faq" },
    { href: "/service-status", labelKey: "nav.serviceStatus" },
    { href: "/edicts", labelKey: "nav.edicts" },
    { href: "/territorial", labelKey: "nav.territorial" },
    { href: "/crisis", labelKey: "nav.crisis" },
    { href: "/protection", labelKey: "nav.protection" },
    { href: "/stock", labelKey: "nav.stock" },
    { href: "/work-orders", labelKey: "nav.workOrders" },
    { href: "/vulnerable", labelKey: "nav.vulnerable" },
    { href: "/weather", labelKey: "nav.weather" },
    { href: "/coverage", labelKey: "nav.coverage" },
    { href: "/toponymy", labelKey: "nav.toponymy" },
    { href: "/parcels", labelKey: "nav.parcels" },
    { href: "/workspace/import", labelKey: "nav.import" },
    { href: "/resources", labelKey: "nav.resources" },
    { href: "/risks", labelKey: "nav.risks" },
    { href: "/support-points", labelKey: "nav.supportPoints" },
    { href: "/map", labelKey: "nav.map" },
    { href: "/alerts", labelKey: "nav.alerts" },
    { href: "/roads", labelKey: "nav.roads" },
    { href: "/mobility", labelKey: "nav.mobility" },
    { href: "/notices", labelKey: "nav.notices" },
    { href: "/events", labelKey: "nav.events" },
    { href: "/editorial", labelKey: "nav.editorial" },
    { href: "/news", labelKey: "nav.news" },
    { href: "/jobs", labelKey: "nav.jobs" },
    { href: "/careers", labelKey: "nav.careers" },
    { href: "/directory", labelKey: "nav.directory" },
    { href: "/suppliers", labelKey: "nav.suppliers" },
    ...(session.permissions.includes("participation:read")
      ? [{ href: "/participation", labelKey: "nav.participation" }]
      : []),
    { href: "/assemblies", labelKey: "nav.assemblies" },
    ...(session.permissions.includes("assembly:manage")
      ? [{ href: "/assemblies/manage", labelKey: "nav.assembliesManage" }]
      : []),
    { href: "/suggest", labelKey: "nav.suggest" },
    { href: "/documents", labelKey: "nav.documents" },
    ...(session.permissions.includes("incidents:read")
      ? [
          { href: "/backoffice", labelKey: "backoffice.title" },
          { href: "/balcao/manage", labelKey: "servico.manageTitle" },
          { href: "/verticals/manage", labelKey: "verticals.manageTitle" },
          { href: "/mobility/manage", labelKey: "mobility.manageTitle" },
        ]
      : []),
    ...(session.permissions.includes("participation:manage")
      ? [{ href: "/transparency/manage", labelKey: "transparency.manageTitle" }]
      : []),
    { href: "/settings", labelKey: "nav.settings" },
  ];
  if (session.permissions.includes("admin:manage")) {
    items.push({ href: "/team", labelKey: "nav.team", requires: "admin" });
    items.push({ href: "/audit", labelKey: "nav.audit", requires: "admin" });
  }
  if (session.platformAdmin) {
    items.push({ href: "/platform", labelKey: "nav.platform", requires: "platform" });
  }
  return items;
}
