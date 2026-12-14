import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { PageComponentProps } from '@openshift-console/dynamic-plugin-sdk';
import { Checkbox, PageSection, Toolbar, ToolbarContent, ToolbarItem, Truncate } from '@patternfly/react-core';

import { TrivyReportKind, Vulnerability } from '../../types';
import { imageRef, SeverityID } from '../../utils/report';
import {
  countVulnerabilities,
  DEFAULT_FIXABLE_ONLY,
  DEFAULT_SEVERITIES,
  filterVulnerabilities,
  severityRank,
} from '../../utils/vulnerabilities';
import {
  FindingsTable,
  NS,
  OptionalTimestamp,
  ReportDetails,
  SeverityLabel,
  SeverityToggles,
  TableColumn,
} from './common';

const VulnerabilityLink: React.FC<{ vulnerability: Vulnerability }> = ({ vulnerability }) => {
  const id = vulnerability.vulnerabilityID || '-';
  const href = vulnerability.primaryLink || vulnerability.links?.[0];
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {id}
    </a>
  ) : (
    <>{id}</>
  );
};

const COLUMNS: TableColumn<Vulnerability>[] = [
  {
    id: 'severity',
    title: 'Severity',
    render: (v) => <SeverityLabel severity={v.severity} />,
    // Score breaks ties, so the most severe findings come first within a severity.
    sortValue: (v) => severityRank(v) * 100 + (v.score ?? 0),
  },
  {
    id: 'id',
    title: 'Vulnerability',
    render: (v) => <VulnerabilityLink vulnerability={v} />,
    sortValue: (v) => v.vulnerabilityID,
  },
  { id: 'score', title: 'Score', render: (v) => v.score ?? '-', sortValue: (v) => v.score },
  { id: 'resource', title: 'Package', render: (v) => v.resource || '-', sortValue: (v) => v.resource },
  {
    id: 'installed',
    title: 'Installed version',
    render: (v) => v.installedVersion || '-',
    sortValue: (v) => v.installedVersion,
  },
  {
    id: 'fixed',
    title: 'Fixed version',
    render: (v) => v.fixedVersion || '-',
    sortValue: (v) => v.fixedVersion,
  },
  {
    id: 'title',
    title: 'Title',
    render: (v) => (v.title ? <Truncate content={v.title} /> : '-'),
    sortValue: (v) => v.title,
    wrap: true,
  },
  {
    id: 'published',
    title: 'Published',
    render: (v) => <OptionalTimestamp timestamp={v.publishedDate} simple />,
    sortValue: (v) => v.publishedDate,
  },
];

const TARGET_COLUMN: TableColumn<Vulnerability> = {
  id: 'target',
  title: 'Target',
  render: (v) => v.target || '-',
  sortValue: (v) => v.target,
};

/** "Report" tab of (Cluster)VulnerabilityReport: the findings in `report.vulnerabilities`. */
export const VulnerabilitiesTab: React.FC<PageComponentProps<TrivyReportKind>> = ({ obj }) => {
  const { t } = useTranslation(NS);
  const [severities, setSeverities] = React.useState<SeverityID[]>(DEFAULT_SEVERITIES);
  const [fixableOnly, setFixableOnly] = React.useState(DEFAULT_FIXABLE_ONLY);

  const all = React.useMemo(() => obj?.report?.vulnerabilities ?? [], [obj]);
  const counts = React.useMemo(() => countVulnerabilities(all, fixableOnly), [all, fixableOnly]);
  const rows = React.useMemo(
    () => filterVulnerabilities(all, severities, fixableOnly),
    [all, severities, fixableOnly],
  );
  // Only multi-target images (e.g. language packages next to OS packages) fill in `target`.
  const columns = React.useMemo(
    () => (all.some((v) => v.target) ? [...COLUMNS.slice(0, 4), TARGET_COLUMN, ...COLUMNS.slice(4)] : COLUMNS),
    [all],
  );
  const report = obj?.report;

  return (
    <PageSection>
      <ReportDetails
        items={[
          { term: 'Image', value: imageRef(obj) },
          { term: 'OS', value: [report?.os?.family, report?.os?.name].filter(Boolean).join(' ') },
          { term: 'Scanner', value: [report?.scanner?.name, report?.scanner?.version].filter(Boolean).join(' ') },
          { term: 'Updated', value: <OptionalTimestamp timestamp={report?.updateTimestamp} /> },
        ]}
      />
      <Toolbar>
        <ToolbarContent>
          <ToolbarItem>
            <SeverityToggles selected={severities} onChange={setSeverities} counts={counts} />
          </ToolbarItem>
          <ToolbarItem alignSelf="center">
            <Checkbox
              id="assessment-fixable"
              label={t('Fixable')}
              isChecked={fixableOnly}
              onChange={(_e, checked) => setFixableOnly(checked)}
            />
          </ToolbarItem>
          <ToolbarItem alignSelf="center" align={{ default: 'alignEnd' }}>
            {t('{{shown}} of {{total}} vulnerabilities', { shown: rows.length, total: all.length })}
          </ToolbarItem>
        </ToolbarContent>
      </Toolbar>
      <FindingsTable<Vulnerability>
        rows={rows}
        total={all.length}
        columns={columns}
        rowKey={(v, i) => `${v.vulnerabilityID}/${v.resource}/${v.installedVersion}/${v.target}/${i}`}
        defaultSort={{ index: 0, direction: 'desc' }}
        ariaLabel="Vulnerabilities"
        emptyText="No vulnerabilities found"
      />
    </PageSection>
  );
};
