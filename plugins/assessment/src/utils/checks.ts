import type { Check } from '../types';
import { DEFAULT_SEVERITIES, SeverityID } from './report';
import { countBySeverity, severityOf } from './vulnerabilities';

export const DEFAULT_CHECK_SEVERITIES: SeverityID[] = DEFAULT_SEVERITIES;
export const DEFAULT_FAILED_ONLY = true;

export const isFailed = (c: Check): boolean => c?.success === false;

export const filterChecks = (
  checks: Check[] | null | undefined,
  severities: SeverityID[],
  failedOnly: boolean,
): Check[] => (checks ?? []).filter((c) => severities.includes(severityOf(c)) && (!failedOnly || isFailed(c)));

export const countChecks = (checks: Check[] | null | undefined, failedOnly: boolean) =>
  countBySeverity(checks, (c) => !failedOnly || isFailed(c));
