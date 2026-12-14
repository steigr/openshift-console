import type { Check, ComplianceControl, ComplianceReportKind, TrivyReportKind } from '../types';
import { nextCronTime, parseCron } from './cron';
import { containsText, ScannedResource, scannedResource, SeverityID } from './report';
import { severityOf } from './vulnerabilities';

// manual: evaluated report, but the control has no automated check ("(Manual)" controls).
export type ControlResult = 'fail' | 'pass' | 'manual' | 'pending';

export type ControlRow = ComplianceControl & {
  result: ControlResult;
  // Failed checks, when the report has been evaluated.
  failures?: number;
};

/**
 * Joins `spec.compliance.controls` with the evaluated status by control ID: `summaryReport`
 * (reportType summary) counts failures directly, `detailReport` (reportType all) lists checks.
 * Until the first scheduled run there is neither, and every control is pending.
 */
export const complianceControls = (obj: ComplianceReportKind): ControlRow[] => {
  // null: listed in the evaluated report without a failure count, i.e. a manual control.
  const failures = new Map<string, number | null>();
  obj?.status?.summaryReport?.controlCheck?.forEach((c) => c.id && failures.set(c.id, c.totalFail ?? null));
  obj?.status?.detailReport?.results?.forEach(
    (r) => r.id && failures.set(r.id, (r.checks ?? []).filter((c) => c.success === false).length),
  );
  return (obj?.spec?.compliance?.controls ?? []).map((control) => {
    const failed = control.id !== undefined ? failures.get(control.id) : undefined;
    return {
      ...control,
      failures: failed ?? undefined,
      result: failed === undefined ? 'pending' : failed === null ? 'manual' : failed > 0 ? 'fail' : 'pass',
    };
  });
};

/** Natural sort key for dotted control IDs ("1.2.10" after "1.2.9"). */
export const controlIDKey = (id: string | undefined): string =>
  (id ?? '')
    .split('.')
    .map((part) => (/^\d+$/.test(part) ? part.padStart(6, '0') : part))
    .join('.');

export const filterControls = (rows: ControlRow[], severities: SeverityID[], text: string): ControlRow[] =>
  rows.filter(
    (r) =>
      severities.includes(severityOf(r)) &&
      containsText([r.id, r.name, r.description, ...(r.checks ?? []).map((c) => c.id)].join(' '), text),
  );

/** When trivy-operator considers the report last generated: `status.updateTimestamp`, never before creation. */
export const lastGenerated = (obj: ComplianceReportKind): Date | undefined => {
  const created = Date.parse(obj?.metadata?.creationTimestamp ?? '');
  const updated = Date.parse(obj?.status?.updateTimestamp ?? '');
  const latest = Math.max(Number.isNaN(created) ? -Infinity : created, Number.isNaN(updated) ? -Infinity : updated);
  return Number.isFinite(latest) ? new Date(latest) : undefined;
};

/** The operator's next scheduled generation: the first `spec.cron` match after the last one. */
export const nextGeneration = (obj: ComplianceReportKind): Date | undefined => {
  const last = lastGenerated(obj);
  return last ? nextCronTime(obj?.spec?.cron, last) : undefined;
};

export type RegenerateState = {
  // Resetting the status timestamp makes the operator regenerate on its next reconcile.
  possible: boolean;
  // Set when not possible: the report is younger than its first scheduled run, which nothing can
  // bring forward.
  firstRun?: Date;
};

/**
 * trivy-operator has no manual trigger: it regenerates once the first cron match after
 * max(status.updateTimestamp, creationTimestamp) has passed, and reconciles on every change of the
 * object, status included. Moving updateTimestamp back to creationTimestamp therefore triggers a
 * run immediately, provided the first match after creation lies in the past. An unparseable
 * schedule is attempted anyway, since the operator may understand more syntax than this UI.
 */
export const regenerateState = (obj: ComplianceReportKind, now: Date = new Date()): RegenerateState => {
  const created = Date.parse(obj?.metadata?.creationTimestamp ?? '');
  if (Number.isNaN(created) || parseCron(obj?.spec?.cron) === undefined) {
    return { possible: true };
  }
  const firstRun = nextCronTime(obj.spec.cron, new Date(created));
  return firstRun && firstRun.getTime() <= now.getTime() ? { possible: true } : { possible: false, firstRun };
};

/** JSON patch for the status subresource moving `updateTimestamp` back to creation. */
export const regeneratePatch = (obj: ComplianceReportKind) => [
  { op: 'add', path: '/status', value: { ...(obj?.status ?? {}), updateTimestamp: obj?.metadata?.creationTimestamp } },
];

export const failedControls = (rows: ControlRow[]): ControlRow[] => rows.filter((r) => r.result === 'fail');

/** A failed check in one scan report: what makes a compliance control fail. */
export type Finding = {
  reportKind: string;
  reportName: string;
  reportNamespace?: string;
  resource?: ScannedResource;
  check: Check;
};

/**
 * Failed checks of config audit / RBAC / infra assessment reports, by check ID. trivy-operator
 * evaluates a control by counting exactly these for the control's `checks`, so a failed control's
 * findings are the union over its check IDs (and their number its `totalFail`).
 */
export const findingsByCheck = (reports: { kind: string; items?: TrivyReportKind[] }[]): Map<string, Finding[]> => {
  const index = new Map<string, Finding[]>();
  reports.forEach(({ kind, items }) =>
    (items ?? []).forEach((report) =>
      (report?.report?.checks ?? []).forEach((check) => {
        if (check.success !== false || !check.checkID) {
          return;
        }
        const list = index.get(check.checkID) ?? [];
        list.push({
          reportKind: kind,
          reportName: report.metadata?.name,
          reportNamespace: report.metadata?.namespace,
          resource: scannedResource(report),
          check,
        });
        index.set(check.checkID, list);
      }),
    ),
  );
  return index;
};

export const controlFindings = (control: ComplianceControl, index: Map<string, Finding[]>): Finding[] =>
  (control.checks ?? []).flatMap((c) => (c.id ? index.get(c.id) ?? [] : []));
