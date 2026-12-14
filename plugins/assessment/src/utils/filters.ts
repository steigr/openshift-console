import type { FilterValue, RowFilter, RowSearchFilter } from '@openshift-console/dynamic-plugin-sdk';

import type { ComplianceReportKind, TrivyReportKind } from '../types';
import {
  complianceStatus,
  containerName,
  DEFAULT_SEVERITIES,
  containsText,
  imageRef,
  scannedResource,
  Severity,
  summaryCount,
} from './report';

type Translate = (key: string) => string;

const selectedOf = (input: FilterValue | undefined): string[] => (input?.selected ?? []).filter(Boolean);

/** Reports with at least one finding of any selected severity. */
export const severityFilter = (severities: Severity[], t: Translate): RowFilter<TrivyReportKind> => ({
  filterGroupName: t('Severity'),
  type: 'assessment-severity',
  items: severities.map((s) => ({ id: s.id, title: t(s.title) })),
  defaultSelected: DEFAULT_SEVERITIES.filter((id) => severities.some((s) => s.id === id)),
  isMatch: (obj, id) => {
    const severity = severities.find((s) => s.id === id);
    return !!severity && (summaryCount(obj, severity.key) ?? 0) > 0;
  },
  filter: (input, obj) => {
    const selected = selectedOf(input);
    return (
      !selected.length ||
      severities.some((s) => selected.includes(s.id) && (summaryCount(obj, s.key) ?? 0) > 0)
    );
  },
});

const NO_KIND = '-';

const kindOf = (obj: TrivyReportKind): string => scannedResource(obj)?.kind ?? NO_KIND;

/** Filter by the kind of the scanned object; the items are the kinds present in `data`. */
export const resourceKindFilter = (data: TrivyReportKind[], t: Translate): RowFilter<TrivyReportKind> => ({
  filterGroupName: t('Resource kind'),
  type: 'assessment-resource-kind',
  items: [...new Set((data ?? []).map(kindOf))].sort().map((kind) => ({ id: kind, title: kind })),
  reducer: kindOf,
  filter: (input, obj) => {
    const selected = selectedOf(input);
    return !selected.length || selected.includes(kindOf(obj));
  },
});

const searchFilter = <R>(
  type: string,
  title: string,
  placeholder: string,
  text: (obj: R) => string,
): RowSearchFilter<R> => ({
  filterGroupName: title,
  type,
  placeholder,
  filter: (input, obj) => containsText(text(obj), selectedOf(input)[0]),
});

export const imageSearchFilter = (t: Translate) =>
  searchFilter<TrivyReportKind>('assessment-image', t('Image'), t('Search by image...'), imageRef);

export const resourceSearchFilter = (t: Translate) =>
  searchFilter<TrivyReportKind>('assessment-resource', t('Resource'), t('Search by resource...'), (obj) => {
    const r = scannedResource(obj);
    return [r?.kind, r?.name, containerName(obj)].filter(Boolean).join(' ');
  });

export const complianceStatusFilter = (t: Translate): RowFilter<ComplianceReportKind> => ({
  filterGroupName: t('Status'),
  type: 'assessment-compliance-status',
  items: [
    { id: 'fail', title: t('Failing') },
    { id: 'pass', title: t('Passing') },
    { id: 'pending', title: t('Not evaluated') },
  ],
  reducer: complianceStatus,
  filter: (input, obj) => {
    const selected = selectedOf(input);
    return !selected.length || selected.includes(complianceStatus(obj));
  },
});

export const complianceSearchFilter = (t: Translate) =>
  searchFilter<ComplianceReportKind>('assessment-compliance-title', t('Title'), t('Search by title...'), (obj) =>
    [obj?.spec?.compliance?.title, obj?.spec?.compliance?.id].filter(Boolean).join(' '),
  );
