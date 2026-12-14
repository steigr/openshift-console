import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { RowFilter, RowSearchFilter, Timestamp } from '@openshift-console/dynamic-plugin-sdk';
import { Label, Truncate } from '@patternfly/react-core';

import {
  ClusterComplianceReportModel,
  ClusterConfigAuditReportModel,
  ClusterInfraAssessmentReportModel,
  ClusterRbacAssessmentReportModel,
  ClusterSbomReportModel,
  ClusterVulnerabilityReportModel,
  ConfigAuditReportModel,
  ExposedSecretReportModel,
  InfraAssessmentReportModel,
  RbacAssessmentReportModel,
  SbomReportModel,
  TrivyModel,
  VulnerabilityReportModel,
} from '../../models';
import { ComplianceReportKind, TrivyReportKind } from '../../types';
import {
  complianceSearchFilter,
  complianceStatusFilter,
  imageSearchFilter,
  resourceKindFilter,
  resourceSearchFilter,
  severityFilter,
} from '../../utils/filters';
import {
  complianceStatus,
  containerName,
  imageRef,
  resourceSortKey,
  scannedResource,
  Severity,
  severitiesFor,
  summaryCount,
} from '../../utils/report';
import ReportList, { Column } from '../list/ReportList';
import ScannedResourceLink from '../ScannedResourceLink';

// --- cells -------------------------------------------------------------------

const Count: React.FC<{ value?: number; color?: Severity['color'] }> = ({ value, color }) => {
  if (value === undefined) {
    return <>-</>;
  }
  return value > 0 && color ? (
    <Label color={color} isCompact>
      {value}
    </Label>
  ) : (
    <>{value}</>
  );
};

const ScannedResourceCell: React.FC<{ obj: TrivyReportKind }> = ({ obj }) => (
  <ScannedResourceLink resource={scannedResource(obj)} />
);

const ComplianceStatusLabel: React.FC<{ obj: ComplianceReportKind }> = ({ obj }) => {
  const { t } = useTranslation('plugin__assessment-console-plugin');
  switch (complianceStatus(obj)) {
    case 'fail':
      return <Label color="red">{t('Failing')}</Label>;
    case 'pass':
      return <Label color="green">{t('Passing')}</Label>;
    default:
      return <Label color="grey">{t('Not evaluated')}</Label>;
  }
};

const Updated: React.FC<{ timestamp?: string | null }> = ({ timestamp }) =>
  timestamp ? <Timestamp timestamp={timestamp} /> : <>-</>;

// --- columns -----------------------------------------------------------------

const resourceColumn: Column<TrivyReportKind> = {
  id: 'resource',
  title: 'Resource',
  render: (obj) => <ScannedResourceCell obj={obj} />,
  sortValue: resourceSortKey,
};

const containerColumn: Column<TrivyReportKind> = {
  id: 'container',
  title: 'Container',
  render: (obj) => containerName(obj) || '-',
  sortValue: containerName,
};

const imageColumn: Column<TrivyReportKind> = {
  id: 'image',
  title: 'Image',
  render: (obj) => {
    const image = imageRef(obj);
    return image ? <Truncate content={image} position="middle" /> : '-';
  },
  sortValue: imageRef,
};

const severityColumns = (severities: Severity[]): Column<TrivyReportKind>[] =>
  severities.map((s) => ({
    id: s.id,
    title: s.title,
    render: (obj) => <Count value={summaryCount(obj, s.key)} color={s.color} />,
    sortValue: (obj) => summaryCount(obj, s.key),
  }));

const sbomColumns: Column<TrivyReportKind>[] = [
  {
    id: 'components',
    title: 'Components',
    render: (obj) => <Count value={summaryCount(obj, 'componentsCount')} />,
    sortValue: (obj) => summaryCount(obj, 'componentsCount'),
  },
  {
    id: 'dependencies',
    title: 'Dependencies',
    render: (obj) => <Count value={summaryCount(obj, 'dependenciesCount')} />,
    sortValue: (obj) => summaryCount(obj, 'dependenciesCount'),
  },
];

const scannerVersion = (obj: TrivyReportKind) =>
  [obj.report?.scanner?.name, obj.report?.scanner?.version].filter(Boolean).join(' ');

const trailingColumns: Column<TrivyReportKind>[] = [
  {
    id: 'scanner',
    title: 'Scanner',
    render: (obj) => scannerVersion(obj) || '-',
    sortValue: scannerVersion,
    additional: true,
  },
  {
    id: 'updated',
    title: 'Updated',
    render: (obj) => <Updated timestamp={obj.report?.updateTimestamp} />,
    sortValue: (obj) => obj.report?.updateTimestamp,
  },
];

const imageReportColumns = (rest: Column<TrivyReportKind>[]) => [
  resourceColumn,
  containerColumn,
  imageColumn,
  ...rest,
  ...trailingColumns,
];

const vulnerabilityColumns = imageReportColumns(severityColumns(severitiesFor(true)));
const exposedSecretColumns = imageReportColumns(severityColumns(severitiesFor(false)));
const sbomReportColumns = imageReportColumns(sbomColumns);
const assessmentColumns = [resourceColumn, ...severityColumns(severitiesFor(false)), ...trailingColumns];

// --- lists -------------------------------------------------------------------

type ListProps = { namespace?: string };

type Variant = 'vulnerability' | 'severity' | 'sbom';

const useReportFilters = (variant: Variant, withImage: boolean) => {
  const { t } = useTranslation('plugin__assessment-console-plugin');
  const rowFilters = React.useCallback(
    (data: TrivyReportKind[]): RowFilter<TrivyReportKind>[] => [
      ...(variant === 'sbom' ? [] : [severityFilter(severitiesFor(variant === 'vulnerability'), t)]),
      resourceKindFilter(data, t),
    ],
    [t, variant],
  );
  const searchFilters = React.useMemo<RowSearchFilter<TrivyReportKind>[]>(
    () => [resourceSearchFilter(t), ...(withImage ? [imageSearchFilter(t)] : [])],
    [t, withImage],
  );
  return { rowFilters, searchFilters };
};

const reportList = (model: TrivyModel, columns: Column<TrivyReportKind>[], variant: Variant, withImage: boolean) => {
  const List: React.FC<ListProps> = ({ namespace }) => {
    const { rowFilters, searchFilters } = useReportFilters(variant, withImage);
    return (
      <ReportList<TrivyReportKind>
        model={model}
        namespace={namespace}
        columns={columns}
        rowFilters={rowFilters}
        searchFilters={searchFilters}
      />
    );
  };
  List.displayName = `${model.kind}List`;
  return List;
};

export const VulnerabilityReportList = reportList(VulnerabilityReportModel, vulnerabilityColumns, 'vulnerability', true);
export const ClusterVulnerabilityReportList = reportList(
  ClusterVulnerabilityReportModel,
  vulnerabilityColumns,
  'vulnerability',
  true,
);
export const ExposedSecretReportList = reportList(ExposedSecretReportModel, exposedSecretColumns, 'severity', true);
export const SbomReportList = reportList(SbomReportModel, sbomReportColumns, 'sbom', true);
export const ClusterSbomReportList = reportList(ClusterSbomReportModel, sbomReportColumns, 'sbom', true);
export const ConfigAuditReportList = reportList(ConfigAuditReportModel, assessmentColumns, 'severity', false);
export const ClusterConfigAuditReportList = reportList(
  ClusterConfigAuditReportModel,
  assessmentColumns,
  'severity',
  false,
);
export const RbacAssessmentReportList = reportList(RbacAssessmentReportModel, assessmentColumns, 'severity', false);
export const ClusterRbacAssessmentReportList = reportList(
  ClusterRbacAssessmentReportModel,
  assessmentColumns,
  'severity',
  false,
);
export const InfraAssessmentReportList = reportList(InfraAssessmentReportModel, assessmentColumns, 'severity', false);
export const ClusterInfraAssessmentReportList = reportList(
  ClusterInfraAssessmentReportModel,
  assessmentColumns,
  'severity',
  false,
);

const complianceColumns: Column<ComplianceReportKind>[] = [
  {
    id: 'title',
    title: 'Title',
    render: (obj) => obj.spec?.compliance?.title || '-',
    sortValue: (obj) => obj.spec?.compliance?.title,
  },
  {
    id: 'type',
    title: 'Type',
    render: (obj) => obj.spec?.compliance?.type || '-',
    sortValue: (obj) => obj.spec?.compliance?.type,
  },
  {
    id: 'platform',
    title: 'Platform',
    render: (obj) => obj.spec?.compliance?.platform || '-',
    sortValue: (obj) => obj.spec?.compliance?.platform,
    additional: true,
  },
  {
    id: 'status',
    title: 'Status',
    render: (obj) => <ComplianceStatusLabel obj={obj} />,
    sortValue: complianceStatus,
  },
  {
    id: 'fail',
    title: 'Fail',
    render: (obj) => <Count value={obj.status?.summary?.failCount} color="red" />,
    sortValue: (obj) => obj.status?.summary?.failCount,
  },
  {
    id: 'pass',
    title: 'Pass',
    render: (obj) => <Count value={obj.status?.summary?.passCount} />,
    sortValue: (obj) => obj.status?.summary?.passCount,
  },
  {
    id: 'schedule',
    title: 'Schedule',
    render: (obj) => obj.spec?.cron || '-',
    sortValue: (obj) => obj.spec?.cron,
    additional: true,
  },
  {
    id: 'updated',
    title: 'Updated',
    render: (obj) => <Updated timestamp={obj.status?.updateTimestamp} />,
    sortValue: (obj) => obj.status?.updateTimestamp,
  },
];

export const ClusterComplianceReportList: React.FC<ListProps> = () => {
  const { t } = useTranslation('plugin__assessment-console-plugin');
  const rowFilters = React.useCallback(() => [complianceStatusFilter(t)], [t]);
  const searchFilters = React.useMemo(() => [complianceSearchFilter(t)], [t]);
  return (
    <ReportList<ComplianceReportKind>
      model={ClusterComplianceReportModel}
      columns={complianceColumns}
      rowFilters={rowFilters}
      searchFilters={searchFilters}
    />
  );
};
