import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ASSEMBLY_AGENDA_ITEM_STATUSES,
  ASSEMBLY_MEETING_STATUSES,
  ASSEMBLY_MEETING_TYPES,
  ASSEMBLY_MOTION_STATUSES,
  ASSESSMENT_DECISIONS,
  ASSESSMENT_ELIGIBILITIES,
  ASSESSMENT_FEASIBILITIES,
  BUDGET_CYCLE_STATUSES,
  DOCUMENT_CATEGORIES,
  EVENT_CATEGORIES,
  EVENT_STATUSES,
  GEOMETRY_TYPES,
  INCIDENT_SEVERITIES,
  INCIDENT_SOURCES,
  INCIDENT_STATUSES,
  INCIDENT_TYPES,
  LAYER_CATEGORIES,
  NOTICE_SEVERITIES,
  NOTICE_STATUSES,
  NOTICE_VISIBILITIES,
  PROPOSAL_CATEGORIES,
  PROPOSAL_STATUSES,
  RESOURCE_KINDS,
  RESOURCE_STATUSES,
  REPORT_CATEGORIES,
  RISK_CATEGORIES,
  RISK_LEVELS,
  RISK_STATUSES,
  ROLES,
  SUPPORT_POINT_KINDS,
  TERRITORIAL_ANALYSIS_STATUSES,
  TERRITORIAL_ASSESSMENT_STATUSES,
  VOTE_OUTCOMES,
  importJobStatusSchema,
  incidentHistoryEntrySchema,
  parkingPermitSchema,
  publicWorkSchema,
  spaceLicenceSchema,
  lightingAssetSchema,
  barrierSchema,
  PUBLIC_WORK_UTILITIES,
  SPACE_LICENCE_KINDS,
  LIGHTING_ASSET_KINDS,
  BARRIER_KINDS,
  memberSchema,
  platformTenantSchema,
} from "@civitas/contracts";
import {
  domainLabel,
  domainLabelKey,
  domainLabels,
  humanizeEnum,
  type DomainVocabulary,
} from "./domain-labels.ts";
import { statusTone } from "./civic-status.ts";

const catalog = JSON.parse(
  readFileSync(
    path.resolve(import.meta.dirname, "../../messages/en-GB.json"),
    "utf8",
  ),
) as Record<string, unknown>;

function catalogValue(key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>(
      (value, part) => (value as Record<string, unknown> | undefined)?.[part],
      catalog,
    );
}

const identity = (key: string) => key;

// Every finite vocabulary the contracts expose to users, read from the
// contracts themselves so a new value cannot be forgotten.
const vocabularyCases: Array<[DomainVocabulary, readonly string[]]> = [
  ["incidentType", INCIDENT_TYPES],
  ["incidentSeverity", INCIDENT_SEVERITIES],
  ["incidentStatus", INCIDENT_STATUSES],
  ["incidentHistoryAction", incidentHistoryEntrySchema.shape.action.options],
  ["incidentSource", INCIDENT_SOURCES],
  ["reportCategory", REPORT_CATEGORIES],
  ["resourceKind", RESOURCE_KINDS],
  ["resourceStatus", RESOURCE_STATUSES],
  ["riskCategory", RISK_CATEGORIES],
  ["riskLevel", RISK_LEVELS],
  ["riskStatus", RISK_STATUSES],
  ["supportPointKind", SUPPORT_POINT_KINDS],
  ["role", ROLES],
  ["memberStatus", memberSchema.shape.status.options],
  ["documentCategory", DOCUMENT_CATEGORIES],
  ["noticeSeverity", NOTICE_SEVERITIES],
  ["noticeVisibility", NOTICE_VISIBILITIES],
  ["noticeStatus", NOTICE_STATUSES],
  ["eventCategory", EVENT_CATEGORIES],
  ["eventStatus", EVENT_STATUSES],
  ["cycleStatus", BUDGET_CYCLE_STATUSES],
  ["proposalCategory", PROPOSAL_CATEGORIES],
  ["proposalStatus", PROPOSAL_STATUSES],
  ["assessmentFeasibility", ASSESSMENT_FEASIBILITIES],
  ["assessmentEligibility", ASSESSMENT_ELIGIBILITIES],
  ["assessmentDecision", ASSESSMENT_DECISIONS],
  ["meetingType", ASSEMBLY_MEETING_TYPES],
  ["meetingStatus", ASSEMBLY_MEETING_STATUSES],
  ["motionStatus", ASSEMBLY_MOTION_STATUSES],
  ["voteOutcome", VOTE_OUTCOMES],
  ["agendaItemStatus", ASSEMBLY_AGENDA_ITEM_STATUSES],
  ["territorialAssessmentStatus", TERRITORIAL_ASSESSMENT_STATUSES],
  ["territorialAnalysisStatus", TERRITORIAL_ANALYSIS_STATUSES],
  ["layerCategory", LAYER_CATEGORIES],
  ["geometryType", GEOMETRY_TYPES],
  ["importJobStatus", importJobStatusSchema.options],
  ["platformTenantStatus", platformTenantSchema.shape.status.options],
  ["parkingPermitStatus", parkingPermitSchema.shape.status.options],
  ["publicWorkUtility", PUBLIC_WORK_UTILITIES],
  ["publicWorkStatus", publicWorkSchema.shape.status.options],
  ["spaceLicenceKind", SPACE_LICENCE_KINDS],
  ["spaceLicenceStatus", spaceLicenceSchema.shape.status.options],
  ["lightingKind", LIGHTING_ASSET_KINDS],
  ["lightingStatus", lightingAssetSchema.shape.status.options],
  ["barrierKind", BARRIER_KINDS],
  ["barrierStatus", barrierSchema.shape.status.options],
];

describe("domain labels", () => {
  for (const [vocabulary, values] of vocabularyCases) {
    it(`${vocabulary}: every contract value has a translated label`, () => {
      expect(values.length).toBeGreaterThan(0);
      for (const value of values) {
        const key = domainLabelKey(vocabulary, value);
        expect(key, `missing label for ${vocabulary}.${value}`).not.toBeNull();
        expect(catalogValue(key!), `missing catalog key ${key}`).toBeTypeOf(
          "string",
        );
        expect(domainLabel(identity, vocabulary, value)).toBe(key);
      }
    });
  }

  it("keeps the two territorial vocabularies distinct", () => {
    expect(domainLabels.territorialAnalysisStatus).not.toBe(
      domainLabels.territorialAssessmentStatus,
    );
    expect(domainLabelKey("territorialAnalysisStatus", "completed")).toBe(
      "territorial.analysisStatus.completed",
    );
    expect(domainLabelKey("territorialAssessmentStatus", "completed")).toBe(
      "territorial.assessmentStatuses.completed",
    );
  });

  it("humanizes only unexpected runtime values", () => {
    expect(domainLabel(identity, "incidentStatus", "teleported")).toBe(
      "teleported",
    );
    expect(domainLabel(identity, "resourceStatus", "out_of_service_v2")).toBe(
      "out of service v2",
    );
    expect(humanizeEnum("tenant_admin")).toBe("tenant admin");
  });

  it("keeps status tones on API values, independent of labels", () => {
    expect(statusTone("active")).toBe("critical");
    expect(statusTone("resolved")).toBe("success");
    // A translated label is not a state value.
    expect(statusTone("Ativo")).toBe("neutral");
  });

  it("never mutates the canonical contract values", () => {
    const before = [...RESOURCE_STATUSES];
    domainLabel(identity, "resourceStatus", "out_of_service");
    expect([...RESOURCE_STATUSES]).toEqual(before);
    expect(before).toContain("out_of_service");
  });
});
