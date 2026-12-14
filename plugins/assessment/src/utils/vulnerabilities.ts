import type { Vulnerability } from '../types';
import { DEFAULT_SEVERITIES, SeverityID, SEVERITIES } from './report';

export { DEFAULT_SEVERITIES };
export const DEFAULT_FIXABLE_ONLY = true;

type WithSeverity = { severity?: string };

/** Trivy writes severities upper case (CRITICAL, ...); anything unrecognized counts as unknown. */
export const severityOf = (item: WithSeverity): SeverityID => {
  const id = (item?.severity ?? '').toLowerCase();
  return SEVERITIES.some((s) => s.id === id) ? (id as SeverityID) : 'unknown';
};

/** Higher is more severe, for sorting. */
export const severityRank = (item: WithSeverity): number =>
  SEVERITIES.length - SEVERITIES.findIndex((s) => s.id === severityOf(item));

export const isFixable = (v: Vulnerability): boolean => !!v?.fixedVersion?.trim();

/** Per-severity counts of the items `include` accepts. */
export const countBySeverity = <T extends WithSeverity>(
  items: T[] | null | undefined,
  include: (item: T) => boolean = () => true,
): Record<SeverityID, number> => {
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s.id, 0])) as Record<SeverityID, number>;
  (items ?? []).forEach((item) => {
    if (include(item)) {
      counts[severityOf(item)] += 1;
    }
  });
  return counts;
};

export const filterVulnerabilities = (
  vulnerabilities: Vulnerability[] | null | undefined,
  severities: SeverityID[],
  fixableOnly: boolean,
): Vulnerability[] =>
  (vulnerabilities ?? []).filter((v) => severities.includes(severityOf(v)) && (!fixableOnly || isFixable(v)));

/** Counts honour the fixable filter, so each severity toggle shows what selecting it adds. */
export const countVulnerabilities = (vulnerabilities: Vulnerability[] | null | undefined, fixableOnly: boolean) =>
  countBySeverity(vulnerabilities, (v) => !fixableOnly || isFixable(v));
