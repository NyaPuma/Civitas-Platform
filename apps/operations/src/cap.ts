import { randomUUID } from "node:crypto";

export interface CapAlertInput {
  title: string;
  body: string;
  activationLevel: string;
  tenantName: string;
  language?: string;
  areaDescription?: string;
  guidance?: string;
}

function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const LEVEL_SEVERITY: Record<string, { urgency: string; severity: string; certainty: string }> = {
  emergency: { urgency: "Immediate", severity: "Extreme", certainty: "Observed" },
  contingency: { urgency: "Expected", severity: "Severe", certainty: "Likely" },
  alert: { urgency: "Future", severity: "Moderate", certainty: "Possible" },
  inactive: { urgency: "Future", severity: "Minor", certainty: "Possible" },
};

/** CAP 1.2 (OASIS) alert document generated from a municipal emergency plan. */
export function buildCapXml(input: CapAlertInput): string {
  const level = LEVEL_SEVERITY[input.activationLevel] ?? LEVEL_SEVERITY.inactive!;
  const sent = new Date().toISOString();
  const guidance = input.guidance ?? input.body;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">',
    `  <identifier>${randomUUID()}</identifier>`,
    "  <sender>civitas@platform</sender>",
    `  <sent>${esc(sent)}</sent>`,
    "  <status>Actual</status>",
    "  <msgType>Alert</msgType>",
    "  <scope>Public</scope>",
    "  <info>",
    `    <language>${esc(input.language ?? "pt-PT")}</language>`,
    "    <category>Geo</category>",
    `    <event>${esc(input.title)}</event>`,
    `    <urgency>${level.urgency}</urgency>`,
    `    <severity>${level.severity}</severity>`,
    `    <certainty>${level.certainty}</certainty>`,
    `    <headline>${esc(input.title)} — ${esc(input.tenantName)}</headline>`,
    `    <description>${esc(input.body)}</description>`,
    `    <instruction>${esc(guidance)}</instruction>`,
    `    <senderName>${esc(input.tenantName)} (Proteção Civil)</senderName>`,
    "    <area>",
    `      <areaDesc>${esc(input.areaDescription ?? input.tenantName)}</areaDesc>`,
    "    </area>",
    "  </info>",
    "</alert>",
    "",
  ].join("\n");
}
