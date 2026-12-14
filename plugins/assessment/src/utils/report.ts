import type { ComplianceReportKind, ReportSummary, TrivyReportKind } from '../types';

export const RESOURCE_KIND_LABEL = 'trivy-operator.resource.kind';
export const RESOURCE_NAME_LABEL = 'trivy-operator.resource.name';
export const RESOURCE_NAMESPACE_LABEL = 'trivy-operator.resource.namespace';
export const CONTAINER_LABEL = 'trivy-operator.container.name';

export type SeverityID = 'critical' | 'high' | 'medium' | 'low' | 'unknown';

export type Severity = {
  id: SeverityID;
  // Translation key.
  title: string;
  key: keyof ReportSummary;
  color: 'red' | 'orangered' | 'orange' | 'yellow' | 'grey';
};

export const SEVERITIES: Severity[] = [
  { id: 'critical', title: 'Critical', key: 'criticalCount', color: 'red' },
  { id: 'high', title: 'High', key: 'highCount', color: 'orangered' },
  { id: 'medium', title: 'Medium', key: 'mediumCount', color: 'orange' },
  { id: 'low', title: 'Low', key: 'lowCount', color: 'yellow' },
  { id: 'unknown', title: 'Unknown', key: 'unknownCount', color: 'grey' },
];

// Default severity selection everywhere severities are filtered: what usually needs acting on.
export const DEFAULT_SEVERITIES: SeverityID[] = ['critical', 'high'];

/** Severities a report kind summarizes: only (Cluster)VulnerabilityReport counts "unknown". */
export const severitiesFor = (withUnknown: boolean): Severity[] =>
  withUnknown ? SEVERITIES : SEVERITIES.filter((s) => s.id !== 'unknown');

export const summaryCount = (obj: TrivyReportKind, key: keyof ReportSummary): number | undefined => {
  const value = obj?.report?.summary?.[key];
  return typeof value === 'number' ? value : undefined;
};

/**
 * Image a report was made for, as `registry/repository:tag` (or `@digest` without a tag).
 * Empty when the report kind has no artifact (config audit, RBAC, infra).
 */
export const imageRef = (obj: TrivyReportKind): string => {
  const artifact = obj?.report?.artifact;
  if (!artifact?.repository) {
    return '';
  }
  const server = obj.report?.registry?.server;
  const name = server ? `${server}/${artifact.repository}` : artifact.repository;
  if (artifact.tag) {
    return `${name}:${artifact.tag}`;
  }
  return artifact.digest ? `${name}@${artifact.digest}` : name;
};

export const containerName = (obj: TrivyReportKind): string => obj?.metadata?.labels?.[CONTAINER_LABEL] ?? '';

export type ScannedResource = {
  kind: string;
  name: string;
  namespace?: string;
  // Known only from an owner reference; without it the resource is shown as text.
  group?: string;
  version?: string;
};

const splitAPIVersion = (apiVersion: string): { group: string; version: string } => {
  const i = apiVersion.lastIndexOf('/');
  return i < 0 ? { group: '', version: apiVersion } : { group: apiVersion.slice(0, i), version: apiVersion.slice(i + 1) };
};

/**
 * The object a report describes. trivy-operator labels every report with its kind/name and makes
 * that object the report's controller owner, whose apiVersion is what a link needs.
 */
export const scannedResource = (obj: TrivyReportKind): ScannedResource | undefined => {
  const labels = obj?.metadata?.labels ?? {};
  const owners = obj?.metadata?.ownerReferences ?? [];
  const owner = owners.find((o) => o.controller) ?? owners[0];
  const kind = labels[RESOURCE_KIND_LABEL] || owner?.kind;
  const name = labels[RESOURCE_NAME_LABEL] || owner?.name;
  if (!kind || !name) {
    return undefined;
  }
  const namespace = labels[RESOURCE_NAMESPACE_LABEL] || obj.metadata?.namespace || undefined;
  if (owner?.apiVersion && owner.kind === kind && owner.name === name) {
    return { kind, name, namespace, ...splitAPIVersion(owner.apiVersion) };
  }
  return { kind, name, namespace };
};

export const resourceSortKey = (obj: TrivyReportKind): string => {
  const r = scannedResource(obj);
  return r ? `${r.kind}/${r.name}` : '';
};

export type ComplianceStatus = 'fail' | 'pass' | 'pending';

/** trivy-operator leaves `status.summary` null until the first scheduled run. */
export const complianceStatus = (obj: ComplianceReportKind): ComplianceStatus => {
  const summary = obj?.status?.summary;
  if (!summary || (summary.failCount === undefined && summary.passCount === undefined)) {
    return 'pending';
  }
  return (summary.failCount ?? 0) > 0 ? 'fail' : 'pass';
};

export const containsText = (haystack: string | undefined, needle: string | undefined): boolean =>
  !needle?.trim() || (haystack ?? '').toLowerCase().includes(needle.trim().toLowerCase());
