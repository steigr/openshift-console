export type TrivyModel = {
  group: string;
  version: string;
  kind: string;
  plural: string;
  namespaced: boolean;
  label: string;
  // Translation key, used as nav item name and list title.
  labelPlural: string;
};

const GROUP = 'aquasecurity.github.io';
const VERSION = 'v1alpha1';

const model = (kind: string, namespaced: boolean, labelPlural: string): TrivyModel => ({
  group: GROUP,
  version: VERSION,
  kind,
  plural: `${kind.toLowerCase()}s`,
  namespaced,
  label: kind,
  labelPlural,
});

export const VulnerabilityReportModel = model('VulnerabilityReport', true, 'Vulnerability Reports');
export const ConfigAuditReportModel = model('ConfigAuditReport', true, 'Config Audit Reports');
export const ExposedSecretReportModel = model('ExposedSecretReport', true, 'Exposed Secret Reports');
export const RbacAssessmentReportModel = model('RbacAssessmentReport', true, 'RBAC Assessment Reports');
export const InfraAssessmentReportModel = model('InfraAssessmentReport', true, 'Infra Assessment Reports');
export const SbomReportModel = model('SbomReport', true, 'SBOM Reports');

export const ClusterVulnerabilityReportModel = model(
  'ClusterVulnerabilityReport',
  false,
  'Cluster Vulnerability Reports',
);
export const ClusterConfigAuditReportModel = model('ClusterConfigAuditReport', false, 'Cluster Config Audit Reports');
export const ClusterRbacAssessmentReportModel = model(
  'ClusterRbacAssessmentReport',
  false,
  'Cluster RBAC Assessment Reports',
);
export const ClusterInfraAssessmentReportModel = model(
  'ClusterInfraAssessmentReport',
  false,
  'Cluster Infra Assessment Reports',
);
export const ClusterSbomReportModel = model('ClusterSbomReport', false, 'Cluster SBOM Reports');
export const ClusterComplianceReportModel = model('ClusterComplianceReport', false, 'Compliance Reports');

export const gvk = (m: TrivyModel) => ({ group: m.group, version: m.version, kind: m.kind });

// The plugin's primary control: nothing is shown unless the VulnerabilityReport CRD is served.
export const PRIMARY_FLAG = 'ASSESSMENT_PLUGIN_VULNERABILITY_REPORT';

// Per-kind flag, set by a console.flag/model extension when that CRD is served.
export const kindFlag = (m: TrivyModel): string =>
  m.kind === VulnerabilityReportModel.kind
    ? PRIMARY_FLAG
    : `ASSESSMENT_PLUGIN_${m.kind.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase()}`;
