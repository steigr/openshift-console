import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { PageComponentProps } from '@openshift-console/dynamic-plugin-sdk';
import {
  PageSection,
  ToggleGroup,
  ToggleGroupItem,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
  Truncate,
} from '@patternfly/react-core';

import { TrivyReportKind } from '../../types';
import { imageRef } from '../../utils/report';
import { componentTypes, filterComponents, SbomComponent, sbomComponents } from '../../utils/sbom';
import { FindingsTable, NS, OptionalTimestamp, ReportDetails, TableColumn, TextFilter } from './common';

const COLUMNS: TableColumn<SbomComponent>[] = [
  { id: 'name', title: 'Name', render: (c) => c.name || '-', sortValue: (c) => c.name, wrap: true },
  { id: 'version', title: 'Version', render: (c) => c.version || '-', sortValue: (c) => c.version },
  { id: 'type', title: 'Type', render: (c) => c.type || '-', sortValue: (c) => c.type },
  { id: 'pkgType', title: 'Package type', render: (c) => c.pkgType || '-', sortValue: (c) => c.pkgType },
  { id: 'licenses', title: 'Licenses', render: (c) => c.licenses || '-', sortValue: (c) => c.licenses, wrap: true },
  {
    id: 'purl',
    title: 'Package URL',
    render: (c) => (c.purl ? <Truncate content={c.purl} position="middle" /> : '-'),
    sortValue: (c) => c.purl,
    wrap: true,
  },
];

/** "Report" tab of (Cluster)SbomReport: the components of the CycloneDX BOM in `report.components`. */
export const SbomTab: React.FC<PageComponentProps<TrivyReportKind>> = ({ obj }) => {
  const { t } = useTranslation(NS);
  const [types, setTypes] = React.useState<string[]>([]);
  const [text, setText] = React.useState('');

  const bom = obj?.report?.components;
  const all = React.useMemo(() => sbomComponents(bom?.components), [bom]);
  const present = React.useMemo(() => componentTypes(all), [all]);
  const rows = React.useMemo(() => filterComponents(all, types, text), [all, types, text]);
  const report = obj?.report;

  return (
    <PageSection>
      <ReportDetails
        items={[
          { term: 'Image', value: imageRef(obj) || bom?.metadata?.component?.name },
          { term: 'Components', value: report?.summary?.componentsCount ?? all.length },
          { term: 'Dependencies', value: report?.summary?.dependenciesCount ?? bom?.dependencies?.length },
          { term: 'Scanner', value: [report?.scanner?.name, report?.scanner?.version].filter(Boolean).join(' ') },
          { term: 'Updated', value: <OptionalTimestamp timestamp={report?.updateTimestamp} /> },
        ]}
      />
      <Toolbar>
        <ToolbarContent>
          {present.length > 1 && (
            <ToolbarItem>
              <ToggleGroup aria-label={t('Type')}>
                {present.map(({ type, count }) => (
                  <ToggleGroupItem
                    key={type}
                    buttonId={`assessment-sbom-type-${type}`}
                    text={`${type} (${count})`}
                    isSelected={types.includes(type)}
                    onChange={(_e, on) => setTypes(on ? [...types, type] : types.filter((x) => x !== type))}
                  />
                ))}
              </ToggleGroup>
            </ToolbarItem>
          )}
          <ToolbarItem>
            <TextFilter value={text} onChange={setText} placeholder={t('Search components...')} />
          </ToolbarItem>
          <ToolbarItem alignSelf="center" align={{ default: 'alignEnd' }}>
            {t('{{shown}} of {{total}} components', { shown: rows.length, total: all.length })}
          </ToolbarItem>
        </ToolbarContent>
      </Toolbar>
      <FindingsTable<SbomComponent>
        rows={rows}
        total={all.length}
        columns={COLUMNS}
        rowKey={(c) => c.ref}
        ariaLabel="Components"
        emptyText="No components found"
      />
    </PageSection>
  );
};
