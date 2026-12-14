import type { K8sResourceCommon } from '@openshift-console/dynamic-plugin-sdk';

export type ReportSummary = {
  criticalCount?: number;
  highCount?: number;
  mediumCount?: number;
  lowCount?: number;
  unknownCount?: number;
  noneCount?: number;
  componentsCount?: number;
  dependenciesCount?: number;
};

/** One entry of a (Cluster)VulnerabilityReport's `report.vulnerabilities`. */
export type Vulnerability = {
  vulnerabilityID?: string;
  severity?: string;
  score?: number;
  title?: string;
  resource?: string;
  installedVersion?: string;
  fixedVersion?: string;
  target?: string;
  packagePURL?: string;
  primaryLink?: string;
  links?: string[];
  publishedDate?: string;
  lastModifiedDate?: string;
};

/** One entry of a config audit / RBAC / infra assessment report's `report.checks`. */
export type Check = {
  checkID?: string;
  title?: string;
  description?: string;
  category?: string;
  severity?: string;
  success?: boolean;
  messages?: string[];
  remediation?: string;
};

export type CycloneDXLicense = { license?: { id?: string; name?: string }; expression?: string };

export type CycloneDXComponent = {
  'bom-ref'?: string;
  name?: string;
  version?: string;
  type?: string;
  purl?: string;
  licenses?: CycloneDXLicense[];
  properties?: { name: string; value: string }[];
};

/** Shape shared by every *Report kind except ClusterComplianceReport (all under `.report`). */
export type TrivyReportKind = K8sResourceCommon & {
  report?: {
    artifact?: { repository?: string; tag?: string; digest?: string };
    registry?: { server?: string };
    os?: { family?: string; name?: string };
    scanner?: { name?: string; vendor?: string; version?: string };
    summary?: ReportSummary | null;
    updateTimestamp?: string;
    vulnerabilities?: Vulnerability[] | null;
    checks?: Check[] | null;
    // CycloneDX BOM of (Cluster)SbomReport.
    components?: {
      metadata?: { component?: CycloneDXComponent };
      components?: CycloneDXComponent[] | null;
      dependencies?: { ref: string; dependsOn?: string[] }[] | null;
    } | null;
  };
};

export type ComplianceControl = {
  id?: string;
  name?: string;
  description?: string;
  severity?: string;
  checks?: { id?: string }[] | null;
  commands?: { id?: string }[] | null;
  // Set on controls trivy cannot evaluate, which then always report this (e.g. FAIL).
  defaultStatus?: string;
};

export type ComplianceReportKind = K8sResourceCommon & {
  spec?: {
    cron?: string;
    reportType?: string;
    compliance?: {
      id?: string;
      title?: string;
      description?: string;
      version?: string;
      platform?: string;
      type?: string;
      relatedResources?: string[];
      controls?: ComplianceControl[] | null;
    };
  };
  status?: {
    summary?: { failCount?: number; passCount?: number } | null;
    updateTimestamp?: string | null;
    // reportType "summary".
    summaryReport?: { controlCheck?: { id?: string; name?: string; severity?: string; totalFail?: number }[] } | null;
    // reportType "all".
    detailReport?: {
      results?: { id?: string; name?: string; severity?: string; checks?: { success?: boolean }[] | null }[];
    } | null;
  };
};
