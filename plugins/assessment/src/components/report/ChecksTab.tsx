import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { PageComponentProps } from '@openshift-console/dynamic-plugin-sdk';
import {
  Checkbox,
  Content,
  Label,
  PageSection,
  Stack,
  StackItem,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
} from '@patternfly/react-core';

import { Check, TrivyReportKind } from '../../types';
import { countChecks, DEFAULT_CHECK_SEVERITIES, DEFAULT_FAILED_ONLY, filterChecks } from '../../utils/checks';
import { containsText, scannedResource, SeverityID } from '../../utils/report';
import { severityRank } from '../../utils/vulnerabilities';
import {
  FindingsTable,
  Lines,
  NS,
  OptionalTimestamp,
  ReportDetails,
  SeverityLabel,
  SeverityToggles,
  TableColumn,
  TextFilter,
} from './common';

const Result: React.FC<{ check: Check }> = ({ check }) => {
  const { t } = useTranslation(NS);
  if (check.success === undefined) {
    return <>-</>;
  }
  return check.success ? (
    <Label color="green" isCompact>
      {t('Passed')}
    </Label>
  ) : (
    <Label color="red" isCompact>
      {t('Failed')}
    </Label>
  );
};

const COLUMNS: TableColumn<Check>[] = [
  {
    id: 'severity',
    title: 'Severity',
    render: (c) => <SeverityLabel severity={c.severity} />,
    sortValue: severityRank,
  },
  { id: 'id', title: 'Check', render: (c) => c.checkID || '-', sortValue: (c) => c.checkID },
  { id: 'title', title: 'Title', render: (c) => c.title || '-', sortValue: (c) => c.title, wrap: true },
  { id: 'category', title: 'Category', render: (c) => c.category || '-', sortValue: (c) => c.category },
  {
    id: 'result',
    title: 'Result',
    render: (c) => <Result check={c} />,
    sortValue: (c) => (c.success === undefined ? undefined : c.success ? 1 : 0),
  },
  {
    id: 'messages',
    title: 'Messages',
    render: (c) => c.messages?.length ?? 0,
    sortValue: (c) => c.messages?.length ?? 0,
  },
];

const CheckDetails: React.FC<{ check: Check }> = ({ check }) => {
  const { t } = useTranslation(NS);
  return (
    <Stack hasGutter>
      {check.description && (
        <StackItem>
          <Content component="h6">{t('Description')}</Content>
          <Content component="p">{check.description}</Content>
        </StackItem>
      )}
      {!!check.messages?.length && (
        <StackItem>
          <Content component="h6">{t('Messages')}</Content>
          <Lines items={check.messages} />
        </StackItem>
      )}
      {check.remediation && (
        <StackItem>
          <Content component="h6">{t('Remediation')}</Content>
          <Content component="p">{check.remediation}</Content>
        </StackItem>
      )}
    </Stack>
  );
};

/**
 * "Report" tab of config audit and RBAC assessment reports (namespaced and cluster): the
 * misconfiguration checks in `report.checks`, each expandable to description, messages and
 * remediation.
 */
export const ChecksTab: React.FC<PageComponentProps<TrivyReportKind>> = ({ obj }) => {
  const { t } = useTranslation(NS);
  const [severities, setSeverities] = React.useState<SeverityID[]>(DEFAULT_CHECK_SEVERITIES);
  const [failedOnly, setFailedOnly] = React.useState(DEFAULT_FAILED_ONLY);
  const [text, setText] = React.useState('');

  const all = React.useMemo(() => obj?.report?.checks ?? [], [obj]);
  const counts = React.useMemo(() => countChecks(all, failedOnly), [all, failedOnly]);
  const rows = React.useMemo(
    () =>
      filterChecks(all, severities, failedOnly).filter((c) =>
        containsText([c.checkID, c.title, c.category, ...(c.messages ?? [])].join(' '), text),
      ),
    [all, severities, failedOnly, text],
  );
  const resource = scannedResource(obj);
  const report = obj?.report;

  return (
    <PageSection>
      <ReportDetails
        items={[
          { term: 'Resource', value: resource ? `${resource.kind}/${resource.name}` : undefined },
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
              id="assessment-failed"
              label={t('Failed only')}
              isChecked={failedOnly}
              onChange={(_e, checked) => setFailedOnly(checked)}
            />
          </ToolbarItem>
          <ToolbarItem>
            <TextFilter value={text} onChange={setText} placeholder={t('Search checks...')} />
          </ToolbarItem>
          <ToolbarItem alignSelf="center" align={{ default: 'alignEnd' }}>
            {t('{{shown}} of {{total}} checks', { shown: rows.length, total: all.length })}
          </ToolbarItem>
        </ToolbarContent>
      </Toolbar>
      <FindingsTable<Check>
        rows={rows}
        total={all.length}
        columns={COLUMNS}
        rowKey={(c, i) => `${c.checkID}/${i}`}
        details={(c) =>
          c.description || c.messages?.length || c.remediation ? <CheckDetails check={c} /> : undefined
        }
        defaultSort={{ index: 0, direction: 'desc' }}
        ariaLabel="Checks"
        emptyText="No checks found"
      />
    </PageSection>
  );
};
