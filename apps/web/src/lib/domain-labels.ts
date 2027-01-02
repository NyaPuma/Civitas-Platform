import type {
  AssemblyAgendaItemStatus,
  AssemblyMeetingStatus,
  AssemblyMeetingType,
  AssemblyMotionStatus,
  AssessmentDecision,
  AssessmentEligibility,
  AssessmentFeasibility,
  BudgetCycleStatus,
  DocumentCategory,
  EventCategory,
  EventStatus,
  EditorialStatus,
  JobEmploymentType,
  JobStatus,
  BusinessCategory,
  BusinessStatus,
  GeometryType,
  ImportJobStatus,
  IncidentHistoryEntry,
  IncidentSeverity,
  IncidentSource,
  IncidentStatus,
  WorkOrderStatus,
  IncidentType,
  LayerCategory,
  Member,
  NoticeSeverity,
  NoticeStatus,
  NoticeVisibility,
  PlatformTenant,
  ProposalCategory,
  ProposalStatus,
  ReportCategory,
  ResourceKind,
  ResourceStatus,
  RiskCategory,
  RiskLevel,
  RiskStatus,
  Role,
  SupportPointKind,
  TerritorialAnalysisStatus,
  TerritorialAssessmentStatus,
  VoteOutcome,
  PublicWorkUtility,
  SpaceLicenceKind,
  LightingAssetKind,
  BarrierKind,
  ParkingPermit,
  PublicWork,
  SpaceLicence,
  LightingAsset,
  Barrier,
} from "@civitas/contracts";

/**
 * One place that maps finite API values to message keys. Every vocabulary is
 * pinned with `satisfies Record<ContractType, string>`, so adding a value to a
 * contract fails typecheck until it gets a label here.
 *
 * These maps are presentation only: the API and database keep the canonical
 * identifiers (`out_of_service`, `tenant_admin`, ...). Never send a translated
 * label to a service.
 */

export const incidentTypeLabels = {
  fire: "incidents.types.fire",
  flood: "incidents.types.flood",
  road_accident: "incidents.types.roadAccident",
  road_closure: "incidents.types.roadClosure",
  medical: "incidents.types.medical",
  hazmat: "incidents.types.hazmat",
  other: "incidents.types.other",
} as const satisfies Record<IncidentType, string>;

export const incidentSeverityLabels = {
  low: "incidents.severities.low",
  medium: "incidents.severities.medium",
  high: "incidents.severities.high",
  critical: "incidents.severities.critical",
} as const satisfies Record<IncidentSeverity, string>;

export const incidentStatusLabels = {
  reported: "incidents.statuses.reported",
  active: "incidents.statuses.active",
  resolved: "incidents.statuses.resolved",
} as const satisfies Record<IncidentStatus, string>;

export const incidentHistoryActionLabels = {
  created: "incidents.created",
  status_changed: "incidents.statusChanged",
  resource_assigned: "incidents.resourceAssigned",
  resource_removed: "incidents.resourceRemoved",
} as const satisfies Record<IncidentHistoryEntry["action"], string>;

export const incidentSourceLabels = {
  staff: "incidents.sources.staff",
  public_report: "incidents.sources.publicReport",
} as const satisfies Record<IncidentSource, string>;

export const reportCategoryLabels = {
  pothole: "incidents.reportCategories.pothole",
  lighting: "incidents.reportCategories.lighting",
  waste: "incidents.reportCategories.waste",
  signage: "incidents.reportCategories.signage",
  vegetation: "incidents.reportCategories.vegetation",
  obstacle: "incidents.reportCategories.obstacle",
  water_leak: "incidents.reportCategories.water_leak",
  invasive_species: "incidents.reportCategories.invasive_species",
  animal_welfare: "incidents.reportCategories.animal_welfare",
  other: "incidents.reportCategories.other",
} as const satisfies Record<ReportCategory, string>;

export const resourceKindLabels = {
  vehicle: "resources.kinds.vehicle",
  team: "resources.kinds.team",
  equipment: "resources.kinds.equipment",
  facility: "resources.kinds.facility",
} as const satisfies Record<ResourceKind, string>;

export const resourceStatusLabels = {
  available: "resources.statuses.available",
  assigned: "resources.statuses.assigned",
  out_of_service: "resources.statuses.outOfService",
} as const satisfies Record<ResourceStatus, string>;

export const riskCategoryLabels = {
  flood: "risks.categories.flood",
  wildfire: "risks.categories.wildfire",
  earthquake: "risks.categories.earthquake",
  landslide: "risks.categories.landslide",
  industrial: "risks.categories.industrial",
  coastal: "risks.categories.coastal",
  other: "risks.categories.other",
} as const satisfies Record<RiskCategory, string>;

export const riskLevelLabels = {
  low: "risks.levels.low",
  medium: "risks.levels.medium",
  high: "risks.levels.high",
  critical: "risks.levels.critical",
} as const satisfies Record<RiskLevel, string>;

export const riskStatusLabels = {
  draft: "risks.statuses.draft",
  published: "risks.statuses.published",
  archived: "risks.statuses.archived",
} as const satisfies Record<RiskStatus, string>;

export const supportPointKindLabels = {
  shelter: "supportPoints.kindNames.shelter",
  meeting_point: "supportPoints.kindNames.meetingPoint",
  health_facility: "supportPoints.kindNames.healthFacility",
  fire_station: "supportPoints.kindNames.fireStation",
  police_station: "supportPoints.kindNames.policeStation",
  eco_point: "supportPoints.kindNames.ecoPoint",
  parking: "supportPoints.kindNames.parking",
  ev_charging: "supportPoints.kindNames.evCharging",
  bike_station: "supportPoints.kindNames.bikeStation",
  pharmacy: "supportPoints.kindNames.pharmacy",
  school: "supportPoints.kindNames.school",
  hydrant: "supportPoints.kindNames.hydrant",
  climate_refuge: "supportPoints.kindNames.climateRefuge",
  tourist_poi: "supportPoints.kindNames.touristPoi",
  other: "supportPoints.kindNames.other",
} as const satisfies Record<SupportPointKind, string>;

export const roleLabels = {
  tenant_admin: "team.roles.tenantAdmin",
  operator: "team.roles.operator",
  viewer: "team.roles.viewer",
} as const satisfies Record<Role, string>;

export const memberStatusLabels = {
  active: "team.memberStatuses.active",
  disabled: "team.memberStatuses.disabled",
} as const satisfies Record<Member["status"], string>;

export const documentCategoryLabels = {
  notice: "documents.categories.notice",
  plan: "documents.categories.plan",
  report: "documents.categories.report",
  map: "documents.categories.map",
  media: "documents.categories.media",
  other: "documents.categories.other",
} as const satisfies Record<DocumentCategory, string>;

export const noticeSeverityLabels = {
  info: "notices.severities.info",
  warning: "notices.severities.warning",
  danger: "notices.severities.danger",
} as const satisfies Record<NoticeSeverity, string>;

export const noticeVisibilityLabels = {
  public: "notices.visibilities.public",
  internal: "notices.visibilities.internal",
} as const satisfies Record<NoticeVisibility, string>;

export const noticeStatusLabels = {
  draft: "notices.statuses.draft",
  published: "notices.statuses.published",
  archived: "notices.statuses.archived",
} as const satisfies Record<NoticeStatus, string>;

export const eventCategoryLabels = {
  culture: "events.categories.culture",
  sport: "events.categories.sport",
  market: "events.categories.market",
  meeting: "events.categories.meeting",
  festival: "events.categories.festival",
  other: "events.categories.other",
} as const satisfies Record<EventCategory, string>;

export const eventStatusLabels = {
  draft: "events.statuses.draft",
  published: "events.statuses.published",
  archived: "events.statuses.archived",
} as const satisfies Record<EventStatus, string>;

export const editorialStatusLabels = {
  draft: "editorial.statuses.draft",
  in_review: "editorial.statuses.inReview",
  approved: "editorial.statuses.approved",
  archived: "editorial.statuses.archived",
} as const satisfies Record<EditorialStatus, string>;

export const jobStatusLabels = {
  draft: "jobs.statuses.draft",
  published: "jobs.statuses.published",
  closed: "jobs.statuses.closed",
} as const satisfies Record<JobStatus, string>;

export const jobEmploymentTypeLabels = {
  full_time: "jobs.employmentTypes.fullTime",
  part_time: "jobs.employmentTypes.partTime",
  contract: "jobs.employmentTypes.contract",
  internship: "jobs.employmentTypes.internship",
  temporary: "jobs.employmentTypes.temporary",
} as const satisfies Record<JobEmploymentType, string>;

export const businessCategoryLabels = {
  restaurant: "directory.categories.restaurant",
  cafe: "directory.categories.cafe",
  retail: "directory.categories.retail",
  repair: "directory.categories.repair",
  construction: "directory.categories.construction",
  professional: "directory.categories.professional",
  health: "directory.categories.health",
  education: "directory.categories.education",
  transport: "directory.categories.transport",
  other: "directory.categories.other",
} as const satisfies Record<BusinessCategory, string>;

export const businessStatusLabels = {
  draft: "directory.statuses.draft",
  published: "directory.statuses.published",
  archived: "directory.statuses.archived",
} as const satisfies Record<BusinessStatus, string>;

/** Lifecycle of a participatory budget cycle. */
export const cycleStatusLabels = {
  draft: "participation.statuses.draft",
  submission: "participation.statuses.submission",
  review: "participation.statuses.review",
  voting: "participation.statuses.voting",
  closed: "participation.statuses.closed",
  published: "participation.statuses.published",
} as const satisfies Record<BudgetCycleStatus, string>;

/** Subject area of a citizen proposal. */
export const proposalCategoryLabels = {
  mobility: "participation.proposalCategories.mobility",
  environment: "participation.proposalCategories.environment",
  education: "participation.proposalCategories.education",
  culture: "participation.proposalCategories.culture",
  social: "participation.proposalCategories.social",
  urbanism: "participation.proposalCategories.urbanism",
  health: "participation.proposalCategories.health",
  other: "participation.proposalCategories.other",
} as const satisfies Record<ProposalCategory, string>;

/** Triage state of a citizen proposal; only `published` is public. */
export const proposalStatusLabels = {
  submitted: "participation.proposalStatuses.submitted",
  under_review: "participation.proposalStatuses.under_review",
  needs_info: "participation.proposalStatuses.needs_info",
  approved: "participation.proposalStatuses.approved",
  rejected: "participation.proposalStatuses.rejected",
  published: "participation.proposalStatuses.published",
} as const satisfies Record<ProposalStatus, string>;

/** Technical verdict recorded by an assessor. */
export const assessmentFeasibilityLabels = {
  feasible: "participation.assessmentFeasibilities.feasible",
  conditional: "participation.assessmentFeasibilities.conditional",
  infeasible: "participation.assessmentFeasibilities.infeasible",
} as const satisfies Record<AssessmentFeasibility, string>;

export const assessmentEligibilityLabels = {
  eligible: "participation.assessmentEligibilities.eligible",
  ineligible: "participation.assessmentEligibilities.ineligible",
} as const satisfies Record<AssessmentEligibility, string>;

/** The assessor's recommendation, not the official status. */
export const assessmentDecisionLabels = {
  approve: "participation.assessmentDecisions.approve",
  reject: "participation.assessmentDecisions.reject",
  request_info: "participation.assessmentDecisions.request_info",
} as const satisfies Record<AssessmentDecision, string>;

/** Kind of municipal assembly meeting. */
export const meetingTypeLabels = {
  ordinary: "assemblies.types.ordinary",
  extraordinary: "assemblies.types.extraordinary",
  council: "assemblies.types.council",
} as const satisfies Record<AssemblyMeetingType, string>;

/** Lifecycle of an assembly meeting; only the last three are public. */
export const meetingStatusLabels = {
  draft: "assemblies.statuses.draft",
  scheduled: "assemblies.statuses.scheduled",
  published: "assemblies.statuses.published",
  completed: "assemblies.statuses.completed",
  archived: "assemblies.statuses.archived",
} as const satisfies Record<AssemblyMeetingStatus, string>;

/** Lifecycle of a motion inside an agenda item. */
export const motionStatusLabels = {
  draft: "assemblies.motionStatuses.draft",
  submitted: "assemblies.motionStatuses.submitted",
  approved: "assemblies.motionStatuses.approved",
  rejected: "assemblies.motionStatuses.rejected",
  withdrawn: "assemblies.motionStatuses.withdrawn",
} as const satisfies Record<AssemblyMotionStatus, string>;

/** Official aggregate outcome recorded for a motion's vote. */
export const voteOutcomeLabels = {
  approved: "assemblies.voteOutcomes.approved",
  rejected: "assemblies.voteOutcomes.rejected",
  abstained: "assemblies.voteOutcomes.abstained",
} as const satisfies Record<VoteOutcome, string>;

/** Progress of one agenda item inside its meeting. */
export const agendaItemStatusLabels = {
  pending: "assemblies.agendaItemStatuses.pending",
  discussed: "assemblies.agendaItemStatuses.discussed",
  decided: "assemblies.agendaItemStatuses.decided",
  withdrawn: "assemblies.agendaItemStatuses.withdrawn",
} as const satisfies Record<AssemblyAgendaItemStatus, string>;

/** Review state of a completed assessment. */
export const territorialAssessmentStatusLabels = {
  completed: "territorial.assessmentStatuses.completed",
  reviewed: "territorial.assessmentStatuses.reviewed",
  archived: "territorial.assessmentStatuses.archived",
} as const satisfies Record<TerritorialAssessmentStatus, string>;

/** Worker phase of the analysis pipeline - a different concept from the assessment state above. */
export const territorialAnalysisStatusLabels = {
  queued: "territorial.analysisStatus.queued",
  processing: "territorial.analysisStatus.processing",
  completed: "territorial.analysisStatus.completed",
  failed: "territorial.analysisStatus.failed",
} as const satisfies Record<TerritorialAnalysisStatus, string>;

export const layerCategoryLabels = {
  operational: "map.layerCategories.operational",
  risk: "map.layerCategories.risk",
  territorial: "map.layerCategories.territorial",
  reference: "map.layerCategories.reference",
} as const satisfies Record<LayerCategory, string>;

export const geometryTypeLabels = {
  Point: "map.geometryTypes.point",
  MultiPoint: "map.geometryTypes.multiPoint",
  LineString: "map.geometryTypes.lineString",
  MultiLineString: "map.geometryTypes.multiLineString",
  Polygon: "map.geometryTypes.polygon",
  MultiPolygon: "map.geometryTypes.multiPolygon",
} as const satisfies Record<GeometryType, string>;

export const importJobStatusLabels = {
  queued: "map.importJobStatuses.queued",
  running: "map.importJobStatuses.running",
  completed: "map.importJobStatuses.completed",
  failed: "map.importJobStatuses.failed",
} as const satisfies Record<ImportJobStatus, string>;

export const platformTenantStatusLabels = {
  active: "platform.tenantStatuses.active",
  suspended: "platform.tenantStatuses.suspended",
} as const satisfies Record<PlatformTenant["status"], string>;

export const workOrderStatusLabels = {
  open: "protection.woOpen",
  scheduled: "protection.woScheduled",
  in_progress: "protection.woInProgress",
  completed: "protection.woCompleted",
  cancelled: "protection.woCancelled",
} as const satisfies Record<WorkOrderStatus, string>;

export const parkingPermitStatusLabels = {
  active: "mobility.permitStatuses.active",
  expired: "mobility.permitStatuses.expired",
  revoked: "mobility.permitStatuses.revoked",
} as const satisfies Record<ParkingPermit["status"], string>;

export const publicWorkUtilityLabels = {
  municipal: "mobility.utilities.municipal",
  water: "mobility.utilities.water",
  gas: "mobility.utilities.gas",
  telecom: "mobility.utilities.telecom",
  electricity: "mobility.utilities.electricity",
  other: "mobility.utilities.other",
} as const satisfies Record<PublicWorkUtility, string>;

export const publicWorkStatusLabels = {
  planned: "mobility.workStatuses.planned",
  active: "mobility.workStatuses.active",
  completed: "mobility.workStatuses.completed",
  cancelled: "mobility.workStatuses.cancelled",
} as const satisfies Record<PublicWork["status"], string>;

export const spaceLicenceKindLabels = {
  terrace: "mobility.licenceKinds.terrace",
  stall: "mobility.licenceKinds.stall",
  scaffold: "mobility.licenceKinds.scaffold",
  fair: "mobility.licenceKinds.fair",
  other: "mobility.licenceKinds.other",
} as const satisfies Record<SpaceLicenceKind, string>;

export const spaceLicenceStatusLabels = {
  active: "mobility.licenceStatuses.active",
  expired: "mobility.licenceStatuses.expired",
  revoked: "mobility.licenceStatuses.revoked",
} as const satisfies Record<SpaceLicence["status"], string>;

export const lightingKindLabels = {
  luminaire: "mobility.lightingKinds.luminaire",
  signal: "mobility.lightingKinds.signal",
  bollard: "mobility.lightingKinds.bollard",
} as const satisfies Record<LightingAssetKind, string>;

export const lightingStatusLabels = {
  working: "mobility.lightingStatuses.working",
  faulty: "mobility.lightingStatuses.faulty",
  out: "mobility.lightingStatuses.out",
  maintenance: "mobility.lightingStatuses.maintenance",
} as const satisfies Record<LightingAsset["status"], string>;

export const barrierKindLabels = {
  missing_ramp: "mobility.barrierKinds.missing_ramp",
  crossing: "mobility.barrierKinds.crossing",
  obstacle: "mobility.barrierKinds.obstacle",
  narrow_path: "mobility.barrierKinds.narrow_path",
  broken_lift: "mobility.barrierKinds.broken_lift",
  other: "mobility.barrierKinds.other",
} as const satisfies Record<BarrierKind, string>;

export const barrierStatusLabels = {
  reported: "mobility.barrierStatuses.reported",
  planned: "mobility.barrierStatuses.planned",
  in_progress: "mobility.barrierStatuses.inProgress",
  removed: "mobility.barrierStatuses.removed",
} as const satisfies Record<Barrier["status"], string>;

export const domainLabels = {
  workOrderStatus: workOrderStatusLabels,
  incidentType: incidentTypeLabels,
  incidentSeverity: incidentSeverityLabels,
  incidentStatus: incidentStatusLabels,
  incidentHistoryAction: incidentHistoryActionLabels,
  incidentSource: incidentSourceLabels,
  reportCategory: reportCategoryLabels,
  resourceKind: resourceKindLabels,
  resourceStatus: resourceStatusLabels,
  riskCategory: riskCategoryLabels,
  riskLevel: riskLevelLabels,
  riskStatus: riskStatusLabels,
  supportPointKind: supportPointKindLabels,
  role: roleLabels,
  memberStatus: memberStatusLabels,
  documentCategory: documentCategoryLabels,
  noticeSeverity: noticeSeverityLabels,
  noticeVisibility: noticeVisibilityLabels,
  noticeStatus: noticeStatusLabels,
  eventCategory: eventCategoryLabels,
  eventStatus: eventStatusLabels,
  editorialStatus: editorialStatusLabels,
  jobStatus: jobStatusLabels,
  jobEmploymentType: jobEmploymentTypeLabels,
  businessCategory: businessCategoryLabels,
  businessStatus: businessStatusLabels,
  cycleStatus: cycleStatusLabels,
  proposalCategory: proposalCategoryLabels,
  proposalStatus: proposalStatusLabels,
  assessmentFeasibility: assessmentFeasibilityLabels,
  assessmentEligibility: assessmentEligibilityLabels,
  assessmentDecision: assessmentDecisionLabels,
  meetingType: meetingTypeLabels,
  meetingStatus: meetingStatusLabels,
  motionStatus: motionStatusLabels,
  voteOutcome: voteOutcomeLabels,
  agendaItemStatus: agendaItemStatusLabels,
  territorialAssessmentStatus: territorialAssessmentStatusLabels,
  territorialAnalysisStatus: territorialAnalysisStatusLabels,
  layerCategory: layerCategoryLabels,
  geometryType: geometryTypeLabels,
  importJobStatus: importJobStatusLabels,
  platformTenantStatus: platformTenantStatusLabels,
  parkingPermitStatus: parkingPermitStatusLabels,
  publicWorkUtility: publicWorkUtilityLabels,
  publicWorkStatus: publicWorkStatusLabels,
  spaceLicenceKind: spaceLicenceKindLabels,
  spaceLicenceStatus: spaceLicenceStatusLabels,
  lightingKind: lightingKindLabels,
  lightingStatus: lightingStatusLabels,
  barrierKind: barrierKindLabels,
  barrierStatus: barrierStatusLabels,
} as const;

export type DomainVocabulary = keyof typeof domainLabels;

/** The message key for a known value, or null for an unexpected one. */
export function domainLabelKey(
  vocabulary: DomainVocabulary,
  value: string,
): string | null {
  const labels: Record<string, string> = domainLabels[vocabulary];
  return Object.hasOwn(labels, value) ? (labels[value] ?? null) : null;
}

/**
 * Runtime fallback for values a newer API may return before the contracts are
 * updated. It is a safety net, not a licence to skip exhaustive mapping: the
 * typecheck and the vocabulary tests still require every known value.
 */
export function humanizeEnum(value: string): string {
  return value.replaceAll("_", " ").replaceAll("-", " ").trim();
}

export type Translate = (key: string) => string;

export function domainLabel(
  t: Translate,
  vocabulary: DomainVocabulary,
  value: string,
): string {
  const key = domainLabelKey(vocabulary, value);
  return key ? t(key) : humanizeEnum(value);
}
