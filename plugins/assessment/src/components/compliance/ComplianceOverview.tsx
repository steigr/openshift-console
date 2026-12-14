import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Content,
  Flex,
  FlexItem,
  Label,
  LabelGroup,
  Stack,
  StackItem,
  Title,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
} from '@patternfly/react-core';

import { ComplianceReportKind } from '../../types';
import {
  complianceControls,
  ControlRow,
  controlIDKey,
  failedControls,
  filterControls,
  nextGeneration,
} from '../../utils/compliance';
import { complianceStatus, DEFAULT_SEVERITIES, SEVERITIES, SeverityID } from '../../utils/report';
import { countBySeverity, severityRank } from '../../utils/vulnerabilities';
import {
  DetailItem,
  FindingsTable,
  NS,
  OptionalTimestamp,
  SeverityLabel,
  SeverityToggles,
  TableColumn,
  TextFilter,
} from '../report/common';

export const ReportStatus: React.FC<{ obj: ComplianceReportKind }> = ({ obj }) => {
  const { t } = useTranslation(NS);
  const summary = obj?.status?.summary;
  const counts = t('{{fail}} failed, {{pass}} passed', {
    fail: summary?.failCount ?? 0,
    pass: summary?.passCount ?? 0,
  });
  switch (complianceStatus(obj)) {
    case 'fail':
      return (
        <Label color="red">
          {t('Failing')} — {counts}
        </Label>
      );
    case 'pass':
      return (
        <Label color="green">
          {t('Passing')} — {counts}
        </Label>
      );
    default:
      return <Label color="grey">{t('Not evaluated')}</Label>;
  }
};

/** Failed controls per severity, most severe first; only severities with failures. */
const FailedBySeverity: React.FC<{ rows: ControlRow[] }> = ({ rows }) => {
  const { t } = useTranslation(NS);
  if (!rows.some((r) => r.result !== 'pending')) {
    return <>-</>;
  }
  const counts = countBySeverity(failedControls(rows));
  const shown = SEVERITIES.filter((s) => counts[s.id] > 0);
  if (!shown.length) {
    return <>{t('None')}</>;
  }
  return (
    <LabelGroup numLabels={SEVERITIES.length}>
      {shown.map((s) => (
        <Label key={s.id} color={s.color} isCompact>
          {t(s.title)}: {counts[s.id]}
        </Label>
      ))}
    </LabelGroup>
  );
};

/** The report's overview, as description list items (Details tab, below the metadata). */
export const complianceDetailItems = (obj: ComplianceReportKind, rows: ControlRow[]): DetailItem[] => {
  const compliance = obj?.spec?.compliance;
  return [
    { term: 'Title', value: compliance?.title, wide: true },
    { term: 'Description', value: compliance?.description, wide: true },
    { term: 'Benchmark ID', value: compliance?.id },
    { term: 'Version', value: compliance?.version },
    { term: 'Type', value: compliance?.type },
    { term: 'Platform', value: compliance?.platform },
    { term: 'Status', value: <ReportStatus obj={obj} /> },
    { term: 'Failed controls', value: <FailedBySeverity rows={rows} /> },
    { term: 'Controls', value: rows.length },
    { term: 'Report type', value: obj?.spec?.reportType },
    { term: 'Updated', value: <OptionalTimestamp timestamp={obj?.status?.updateTimestamp} /> },
    { term: 'Schedule', value: obj?.spec?.cron },
    { term: 'Next scheduled run', value: <OptionalTimestamp timestamp={nextGeneration(obj)?.toISOString()} /> },
    {
      term: 'Related resources',
      wide: true,
      value: compliance?.relatedResources?.length ? (
        <Stack>
          {compliance.relatedResources.map((url) => (
            <StackItem key={url}>
              <a href={url} target="_blank" rel="noopener noreferrer">
                {url}
              </a>
            </StackItem>
          ))}
        </Stack>
      ) : undefined,
    },
  ];
};

export const ControlResult: React.FC<{ row: ControlRow }> = ({ row }) => {
  const { t } = useTranslation(NS);
  switch (row.result) {
    case 'fail':
      return (
        <Label color="red" isCompact>
          {t('Failed')} ({row.failures})
        </Label>
      );
    case 'pass':
      return (
        <Label color="green" isCompact>
          {t('Passed')}
        </Label>
      );
    case 'manual':
      return (
        <Label color="grey" isCompact>
          {t('Manual')}
        </Label>
      );
    default:
      return <>-</>;
  }
};

export const IDs: React.FC<{ ids?: { id?: string }[] | null }> = ({ ids }) => {
  const shown = (ids ?? []).map((x) => x.id).filter(Boolean);
  return shown.length ? (
    <LabelGroup numLabels={3}>
      {shown.map((id) => (
        <Label key={id} isCompact variant="outline">
          {id}
        </Label>
      ))}
    </LabelGroup>
  ) : (
    <>-</>
  );
};

export const idColumn: TableColumn<ControlRow> = {
  id: 'id',
  title: 'ID',
  render: (c) => c.id || '-',
  sortValue: (c) => controlIDKey(c.id),
};
export const nameColumn: TableColumn<ControlRow> = {
  id: 'name',
  title: 'Name',
  render: (c) => c.name || '-',
  sortValue: (c) => c.name,
  wrap: true,
};
export const severityColumn: TableColumn<ControlRow> = {
  id: 'severity',
  title: 'Severity',
  render: (c) => <SeverityLabel severity={c.severity} />,
  sortValue: severityRank,
};
export const checksColumn: TableColumn<ControlRow> = {
  id: 'checks',
  title: 'Checks',
  render: (c) => <IDs ids={c.checks} />,
  sortValue: (c) => c.checks?.length ?? 0,
};

const allControlColumns = (evaluated: boolean): TableColumn<ControlRow>[] => [
  idColumn,
  nameColumn,
  severityColumn,
  checksColumn,
  {
    id: 'defaultStatus',
    title: 'Default status',
    render: (c) => c.defaultStatus || '-',
    sortValue: (c) => c.defaultStatus,
  },
  ...(evaluated
    ? [
        {
          id: 'result',
          title: 'Result',
          render: (c: ControlRow) => <ControlResult row={c} />,
          sortValue: (c: ControlRow) => (c.result === 'manual' ? -1 : c.failures),
        },
      ]
    : []),
];

export const ControlDescription: React.FC<{ control: ControlRow }> = ({ control }) => {
  const { t } = useTranslation(NS);
  return (
    <Flex direction={{ default: 'column' }} spaceItems={{ default: 'spaceItemsSm' }}>
      {control.description && (
        <FlexItem>
          <Content component="h6">{t('Description')}</Content>
          <Content component="p">{control.description}</Content>
        </FlexItem>
      )}
      {!!control.commands?.length && (
        <FlexItem>
          <Content component="h6">{t('Commands')}</Content>
          <IDs ids={control.commands} />
        </FlexItem>
      )}
    </Flex>
  );
};

/** Every control of the benchmark with its result (Details tab). */
export const ControlsSection: React.FC<{ rows: ControlRow[] }> = ({ rows }) => {
  const { t } = useTranslation(NS);
  const [severities, setSeverities] = React.useState<SeverityID[]>(DEFAULT_SEVERITIES);
  const [text, setText] = React.useState('');
  const evaluated = rows.some((c) => c.result !== 'pending');
  const columns = React.useMemo(() => allControlColumns(evaluated), [evaluated]);
  const counts = React.useMemo(() => countBySeverity(rows), [rows]);
  const shown = React.useMemo(() => filterControls(rows, severities, text), [rows, severities, text]);

  return (
    <>
      <Title headingLevel="h2" className="pf-v6-u-mt-xl">
        {t('Controls')}
      </Title>
      <Toolbar>
        <ToolbarContent>
          <ToolbarItem>
            <SeverityToggles selected={severities} onChange={setSeverities} counts={counts} />
          </ToolbarItem>
          <ToolbarItem>
            <TextFilter value={text} onChange={setText} placeholder={t('Search controls...')} />
          </ToolbarItem>
          <ToolbarItem alignSelf="center" align={{ default: 'alignEnd' }}>
            {t('{{shown}} of {{total}} controls', { shown: shown.length, total: rows.length })}
          </ToolbarItem>
        </ToolbarContent>
      </Toolbar>
      <FindingsTable<ControlRow>
        rows={shown}
        total={rows.length}
        columns={columns}
        rowKey={(c, i) => `${c.id}/${i}`}
        details={(c) => (c.description || c.commands?.length ? <ControlDescription control={c} /> : undefined)}
        ariaLabel="Controls"
        emptyText="No controls found"
      />
    </>
  );
};

export const useComplianceControls = (obj: ComplianceReportKind) =>
  React.useMemo(() => complianceControls(obj), [obj]);
