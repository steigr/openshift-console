import { EncodedExtension } from '@openshift/dynamic-plugin-sdk-webpack';
import {
  HorizontalNavTab,
  ResourceDetailsPage,
  ResourceActionProvider,
  ModelFeatureFlag,
  NavSection,
  ResourceClusterNavItem,
  ResourceListPage,
  ResourceNSNavItem,
  Separator,
} from '@openshift-console/dynamic-plugin-sdk';
import { ConsolePluginBuildMetadata } from '@openshift-console/dynamic-plugin-sdk-webpack/lib/build-types';

import {
  ClusterComplianceReportModel,
  ClusterConfigAuditReportModel,
  ClusterInfraAssessmentReportModel,
  ClusterRbacAssessmentReportModel,
  ClusterSbomReportModel,
  ClusterVulnerabilityReportModel,
  ConfigAuditReportModel,
  ExposedSecretReportModel,
  gvk,
  InfraAssessmentReportModel,
  kindFlag,
  PRIMARY_FLAG,
  RbacAssessmentReportModel,
  SbomReportModel,
  TrivyModel,
  VulnerabilityReportModel,
} from './src/models';

const PLUGIN = 'assessment-console-plugin';
const i18n = (key: string) => `%plugin__${PLUGIN}~${key}%`;

export const pluginMetadata: ConsolePluginBuildMetadata = {
  dependencies: {
    '@console/pluginAPI': '>=4.22.0-0',
  },
  description: 'Navigation and sortable, filterable lists for Trivy Operator reports (aquasecurity.github.io).',
  displayName: 'Assessment console plugin',
  exposedModules: {
    lists: './components/lists/index.tsx',
    report: './components/report/index.ts',
    actions: './components/actions/complianceActions.ts',
    details: './components/details/ComplianceReportDetailsPage.tsx',
  },
  name: PLUGIN,
  version: '0.0.1',
};

const SECTION = 'assessment';

// Namespaced reports, cluster-scoped reports, compliance; kept apart by separators.
const groups: TrivyModel[][] = [
  [
    VulnerabilityReportModel,
    ConfigAuditReportModel,
    ExposedSecretReportModel,
    RbacAssessmentReportModel,
    InfraAssessmentReportModel,
    SbomReportModel,
  ],
  [
    ClusterVulnerabilityReportModel,
    ClusterConfigAuditReportModel,
    ClusterRbacAssessmentReportModel,
    ClusterInfraAssessmentReportModel,
    ClusterSbomReportModel,
  ],
  [ClusterComplianceReportModel],
];

// VulnerabilityReport is the primary control: without its CRD the plugin shows nothing at all.
// Every other item additionally needs its own CRD, so a partial install only shows what it serves.
const itemFlags = (model: TrivyModel) => ({
  required: [...new Set([PRIMARY_FLAG, kindFlag(model)])],
});

const extensions_: EncodedExtension[] = [
  {
    type: 'console.navigation/section',
    properties: { id: SECTION, name: i18n('Assessments'), insertAfter: 'observe' },
    flags: { required: [PRIMARY_FLAG] },
  } as EncodedExtension<NavSection>,
];

groups.forEach((group, index) => {
  if (index > 0) {
    extensions_.push({
      type: 'console.navigation/separator',
      properties: { id: `${SECTION}-separator-${index}`, section: SECTION },
      flags: { required: [PRIMARY_FLAG] },
    } as EncodedExtension<Separator>);
  }
  group.forEach((model) => {
    const flags = itemFlags(model);
    extensions_.push(
      {
        type: 'console.flag/model',
        properties: { flag: kindFlag(model), model: gvk(model) },
      } as EncodedExtension<ModelFeatureFlag>,
      {
        type: model.namespaced ? 'console.navigation/resource-ns' : 'console.navigation/resource-cluster',
        properties: {
          id: `${SECTION}-${model.plural}`,
          section: SECTION,
          name: i18n(model.labelPlural),
          model: gvk(model),
        },
        flags,
      } as EncodedExtension<ResourceNSNavItem | ResourceClusterNavItem>,
      {
        type: 'console.page/resource/list',
        properties: { model: gvk(model), component: { $codeRef: `lists.${model.kind}List` } },
        flags,
      } as EncodedExtension<ResourceListPage>,
    );
  });
});

// The other kinds open in console's default details page (YAML, events), which gets a "Report" tab
// presenting the report's findings.
const reportTabs: [TrivyModel, string][] = [
  [VulnerabilityReportModel, 'VulnerabilitiesTab'],
  [ClusterVulnerabilityReportModel, 'VulnerabilitiesTab'],
  [ConfigAuditReportModel, 'ChecksTab'],
  [ClusterConfigAuditReportModel, 'ChecksTab'],
  [RbacAssessmentReportModel, 'ChecksTab'],
  [ClusterRbacAssessmentReportModel, 'ChecksTab'],
  [SbomReportModel, 'SbomTab'],
  [ClusterSbomReportModel, 'SbomTab'],
];
reportTabs.forEach(([model, component]) =>
  extensions_.push({
    type: 'console.tab/horizontalNav',
    properties: {
      model: gvk(model),
      page: { name: i18n('Report'), href: 'report' },
      component: { $codeRef: `report.${component}` },
    },
    flags: itemFlags(model),
  } as EncodedExtension<HorizontalNavTab>),
);

// ClusterComplianceReport has its own details page: Details is the report's overview plus all its
// controls, Report the failed controls with the resources failing them.
extensions_.push({
  type: 'console.page/resource/details',
  properties: {
    model: gvk(ClusterComplianceReportModel),
    component: { $codeRef: 'details.ComplianceReportDetailsPage' },
  },
  flags: itemFlags(ClusterComplianceReportModel),
} as EncodedExtension<ResourceDetailsPage>);

// "Generate report now" in console-rendered ClusterComplianceReport action menus (e.g. search).
extensions_.push({
  type: 'console.action/resource-provider',
  properties: {
    model: gvk(ClusterComplianceReportModel),
    provider: { $codeRef: 'actions.useComplianceReportActions' },
  },
  flags: itemFlags(ClusterComplianceReportModel),
} as EncodedExtension<ResourceActionProvider>);

export const extensions = extensions_;
