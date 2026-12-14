import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { ResourceLink, useK8sWatchResources, WatchK8sResources } from '@openshift-console/dynamic-plugin-sdk';
import {
  Content,
  EmptyState,
  EmptyStateBody,
  Flex,
  FlexItem,
  PageSection,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
} from '@patternfly/react-core';
import { Table, Tbody, Td, Th, Thead, Tr } from '@patternfly/react-table';

import {
  ClusterConfigAuditReportModel,
  ClusterInfraAssessmentReportModel,
  ClusterRbacAssessmentReportModel,
  ConfigAuditReportModel,
  gvk,
  InfraAssessmentReportModel,
  RbacAssessmentReportModel,
  TrivyModel,
} from '../../models';
import { ComplianceReportKind, TrivyReportKind } from '../../types';
import {
  ControlRow,
  controlFindings,
  failedControls,
  Finding,
  findingsByCheck,
  filterControls,
  nextGeneration,
} from '../../utils/compliance';
import { DEFAULT_SEVERITIES, SeverityID } from '../../utils/report';
import { countBySeverity, severityRank } from '../../utils/vulnerabilities';
import { FindingsTable, Lines, NS, OptionalTimestamp, SeverityToggles, TableColumn, TextFilter } from '../report/common';
import ScannedResourceLink from '../ScannedResourceLink';
import { checksColumn, ControlDescription, idColumn, nameColumn, severityColumn, useComplianceControls } from './ComplianceOverview';

// The scan reports trivy-operator evaluates compliance controls from (config-audit scanners).
const SOURCE_MODELS: TrivyModel[] = [
  ConfigAuditReportModel,
  ClusterConfigAuditReportModel,
  RbacAssessmentReportModel,
  ClusterRbacAssessmentReportModel,
  InfraAssessmentReportModel,
  ClusterInfraAssessmentReportModel,
];

const WATCHES: WatchK8sResources<Record<string, TrivyReportKind[]>> = Object.fromEntries(
  SOURCE_MODELS.map((m) => [m.kind, { groupVersionKind: gvk(m), isList: true, namespaced: m.namespaced }]),
);

const modelOf = (kind: string) => SOURCE_MODELS.find((m) => m.kind === kind);

/**
 * Failed checks of all scan reports the user may read, by check ID. A kind whose CRD is missing or
 * which the user may not list just contributes nothing.
 */
const useFindingsIndex = (): [Map<string, Finding[]>, boolean] => {
  const results = useK8sWatchResources<Record<string, TrivyReportKind[]>>(WATCHES);
  const loaded = Object.values(results).every((r) => r.loaded || r.loadError);
  const index = React.useMemo(
    () =>
      findingsByCheck(
        Object.entries(results).map(([kind, r]) => ({ kind, items: r.loadError ? [] : (r.data as TrivyReportKind[]) })),
      ),
    [results],
  );
  return [index, loaded];
};

const Affected: React.FC<{ findings: Finding[]; loaded: boolean; expected?: number }> = ({
  findings,
  loaded,
  expected,
}) => {
  const { t } = useTranslation(NS);
  if (!loaded) {
    return <>{t('Loading...')}</>;
  }
  if (!findings.length) {
    return <>{t('No failed checks found in the scan reports you can read.')}</>;
  }
  return (
    <>
      {expected !== undefined && findings.length !== expected && (
        <Content component="small">
          {t('{{shown}} of {{total}} failures shown; the others are in scan reports you cannot read or that changed since the report was generated.', {
            shown: findings.length,
            total: expected,
          })}
        </Content>
      )}
      <Table aria-label={t('Affected resources')} variant="compact" borders={false}>
        <Thead>
          <Tr>
            <Th>{t('Resource')}</Th>
            <Th>{t('Namespace')}</Th>
            <Th>{t('Check')}</Th>
            <Th>{t('Messages')}</Th>
            <Th>{t('Report')}</Th>
          </Tr>
        </Thead>
        <Tbody>
          {findings.map((f, i) => {
            const model = modelOf(f.reportKind);
            return (
              <Tr key={`${f.reportKind}/${f.reportNamespace}/${f.reportName}/${f.check.checkID}/${i}`}>
                <Td dataLabel={t('Resource')}>
                  <ScannedResourceLink resource={f.resource} />
                </Td>
                <Td dataLabel={t('Namespace')}>
                  {f.resource?.namespace || f.reportNamespace ? (
                    <ResourceLink kind="Namespace" name={f.resource?.namespace || f.reportNamespace} />
                  ) : (
                    '-'
                  )}
                </Td>
                <Td dataLabel={t('Check')} modifier="nowrap">
                  {f.check.checkID}
                </Td>
                <Td dataLabel={t('Messages')} modifier="breakWord">
                  <Lines items={f.check.messages} />
                </Td>
                <Td dataLabel={t('Report')}>
                  {model ? (
                    <ResourceLink groupVersionKind={gvk(model)} name={f.reportName} namespace={f.reportNamespace} />
                  ) : (
                    f.reportName
                  )}
                </Td>
              </Tr>
            );
          })}
        </Tbody>
      </Table>
    </>
  );
};

const FailedControlDetails: React.FC<{ control: ControlRow; findings: Finding[]; loaded: boolean }> = ({
  control,
  findings,
  loaded,
}) => {
  const { t } = useTranslation(NS);
  return (
    <Flex direction={{ default: 'column' }} spaceItems={{ default: 'spaceItemsMd' }}>
      <FlexItem>
        <ControlDescription control={control} />
      </FlexItem>
      <FlexItem>
        <Content component="h6">{t('Affected resources')}</Content>
        <Affected findings={findings} loaded={loaded} expected={control.failures} />
      </FlexItem>
    </Flex>
  );
};

const COLUMNS: TableColumn<ControlRow>[] = [
  idColumn,
  nameColumn,
  // Most severe first; failures break ties.
  { ...severityColumn, sortValue: (c) => severityRank(c) * 100000 + (c.failures ?? 0) },
  {
    id: 'failures',
    title: 'Failures',
    render: (c) => c.failures ?? '-',
    sortValue: (c) => c.failures,
  },
  checksColumn,
];

/** "Report" tab of ClusterComplianceReport: the controls the last run failed, with the resources failing them. */
export const FailedControlsTab: React.FC<{ obj?: ComplianceReportKind }> = ({ obj }) => {
  const { t } = useTranslation(NS);
  const [severities, setSeverities] = React.useState<SeverityID[]>(DEFAULT_SEVERITIES);
  const [text, setText] = React.useState('');
  const [index, loaded] = useFindingsIndex();

  const controls = useComplianceControls(obj);
  const failed = React.useMemo(() => failedControls(controls), [controls]);
  const counts = React.useMemo(() => countBySeverity(failed), [failed]);
  const rows = React.useMemo(() => filterControls(failed, severities, text), [failed, severities, text]);
  const evaluated = controls.some((c) => c.result !== 'pending');

  if (!evaluated) {
    return (
      <PageSection>
        <EmptyState>
          <EmptyStateBody>
            {t('This report has not been evaluated yet. Next scheduled run:')}{' '}
            <OptionalTimestamp timestamp={nextGeneration(obj)?.toISOString()} />
          </EmptyStateBody>
        </EmptyState>
      </PageSection>
    );
  }

  return (
    <PageSection>
      <Toolbar>
        <ToolbarContent>
          <ToolbarItem>
            <SeverityToggles selected={severities} onChange={setSeverities} counts={counts} />
          </ToolbarItem>
          <ToolbarItem>
            <TextFilter value={text} onChange={setText} placeholder={t('Search controls...')} />
          </ToolbarItem>
          <ToolbarItem alignSelf="center" align={{ default: 'alignEnd' }}>
            {t('{{shown}} of {{total}} failed controls', { shown: rows.length, total: failed.length })}
          </ToolbarItem>
        </ToolbarContent>
      </Toolbar>
      <FindingsTable<ControlRow>
        rows={rows}
        total={failed.length}
        columns={COLUMNS}
        rowKey={(c, i) => `${c.id}/${i}`}
        details={(c) => (
          <FailedControlDetails control={c} findings={controlFindings(c, index)} loaded={loaded} />
        )}
        defaultSort={{ index: 2, direction: 'desc' }}
        ariaLabel="Failed controls"
        emptyText="No controls failed"
      />
    </PageSection>
  );
};
