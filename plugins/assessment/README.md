# Assessment console plugin

Dynamic console plugin (console 4.22, `@openshift-console/dynamic-plugin-sdk` 4.22) for clusters
running the [Trivy Operator](https://aquasecurity.github.io/trivy-operator/). The
frontend source lives in this directory; the Go backend only serves the built assets. Every report is read by the browser through console's `/api/kubernetes/` proxy, as the
logged-in user, so the plugin's ServiceAccount needs no RBAC and mounts no token.

## Activation

The plugin's primary control is the `VulnerabilityReport` CRD (`aquasecurity.github.io/v1alpha1`):
a `console.flag/model` extension sets `ASSESSMENT_PLUGIN_VULNERABILITY_REPORT` when it is served, and the
nav section, its separators and every item require that flag. A cluster without Trivy Operator
therefore shows nothing, even with the plugin registered. Each other item also requires its own
CRD's flag (`ASSESSMENT_PLUGIN_<KIND>`, e.g. `ASSESSMENT_PLUGIN_SBOM_REPORT`), so a partial install only shows
the kinds it serves.

## Navigation

An **Assessments** section (after Observe) with one list per report kind that trivy-operator 0.36
serves (all `v1alpha1`):

| Group | Kinds |
| --- | --- |
| Namespaced | VulnerabilityReport, ConfigAuditReport, ExposedSecretReport, RbacAssessmentReport, InfraAssessmentReport, SbomReport |
| Cluster-scoped | ClusterVulnerabilityReport, ClusterConfigAuditReport, ClusterRbacAssessmentReport, ClusterInfraAssessmentReport, ClusterSbomReport |
| Compliance | ClusterComplianceReport |

Reports open in console's default details page (overview, YAML, events), which gets an extra
**Report** tab (`console.tab/horizontalNav`) for vulnerability, config audit, RBAC assessment and
SBOM reports (namespaced and cluster). ClusterComplianceReport has its own details page instead
(see "Compliance reports" below).

## Report tabs

Each shows a short header (image or resource, scanner, last update) above a client-side sortable
table with its own filters. Selections are per visit, not stored. Severities Trivy does not know
count as Unknown, and every severity toggle shows its count under the other filters. Wherever
severities are filtered (these tabs and the lists' Severity filter) the default is **Critical** and
**High**.

| Kinds | Lists | Filters (default) |
| --- | --- | --- |
| (Cluster)VulnerabilityReport | `report.vulnerabilities`: severity, ID (linked to `primaryLink`), score, package, installed/fixed version, title, published; a target column when any finding has one | severity (**Critical**, **High**), **Fixable** = `fixedVersion` set (checked) |
| (Cluster)ConfigAuditReport, (Cluster)RbacAssessmentReport | `report.checks`: severity, check ID, title, category, result, message count; rows expand to description, messages and remediation | severity (**Critical**, **High**), **Failed only** (checked), text search |
| (Cluster)SbomReport | the CycloneDX components in `report.components`: name, version, type, Trivy package type, licenses, package URL | component type (all), text search |
| ClusterComplianceReport | benchmark header (title, description, ID, version, type, platform, status with fail/pass counts, schedule, report type, related links), then `spec.compliance.controls`: ID (natural order), name, severity, checks, default status; rows expand to description and commands | severity (**Critical**, **High**), text search |

trivy-operator records failed checks only by default, so *Failed only* rarely hides anything. 
## Compliance reports

ClusterComplianceReport has its own details page (`console.page/resource/details`,
`src/components/details/`), since console's default Details tab cannot be extended:

- **Details** gives an overview of the report: the metadata (name, labels, annotations, created,
  owner), then the benchmark (title, description, ID, version, type, platform), its status with
  fail/pass counts, failed controls per severity, number of controls, report type, last update,
  schedule, next scheduled run and related links, then all of `spec.compliance.controls` (ID in
  natural order, name, severity, checks, default status and, once evaluated, the result: Failed
  with its failure count, Passed, or Manual for the "(Manual)" controls trivy cannot check). Rows
  expand to description and commands.
- **Report** lists only the controls the last run failed (severity, failure count, checks). Each
  expands to the resources failing it: trivy-operator evaluates a control by counting the failed
  checks with the control's check IDs in the config audit, RBAC and infra assessment reports, so the
  tab watches those (as the user) and lists every failed check with its resource, namespace,
  messages and report. If fewer are readable than the control's failure count, it says so. Before
  the first run it shows the next scheduled run instead.
- **YAML** and **Events**, as on console's own page.

Both control lists filter by severity (default Critical and High) and text. A **Result** is joined
from `status.summaryReport` (report type `summary`) or `status.detailReport` (`all`) by control ID.

## Generating a compliance report now

trivy-operator (checked against v0.36.1, `pkg/compliance/clustercompliancereport.go`) has no manual
trigger. It regenerates a ClusterComplianceReport when the first `spec.cron` match after its last
generation has passed, where the last generation is `status.updateTimestamp`, but never earlier
than `creationTimestamp`. It reconciles on any change to the object, status included, and builds
the report from the existing config audit, RBAC and infra reports, so a run takes seconds.

**Generate report now** (the details page's Actions menu, the list's row menu, and console-rendered
menus such as search through a `console.action/resource-provider`) uses that: it patches the status subresource, moving `updateTimestamp`
back to `creationTimestamp`, and the operator regenerates right away. The spec, which Helm owns,
stays untouched. The user needs `patch` on `clustercompliancereports/status`. Before the report's
first scheduled run after creation, nothing can bring a run forward; the action is then disabled
and names that time. Next-run times come from a small evaluator of five-field cron expressions
(`src/utils/cron.ts`, UTC like the operator); a schedule it cannot parse leaves the action enabled
and the decision to the operator.

The menu also carries the common actions (edit labels/annotations, edit YAML, delete), since a
resource provider replaces console's built-in menu wherever console renders it.

## Lists

Every column is sortable (client side; empty values sort last, names sort naturally) and columns can
be shown/hidden with console's *Manage columns*. Columns follow the CRDs' printer columns:

- **Resource** (all `*Report` kinds): the scanned object, from the `trivy-operator.resource.*`
  labels, linked through the report's controller owner reference (which carries its `apiVersion`).
- **Container** and **Image** (`registry/repository:tag`) for vulnerability, exposed secret and SBOM
  reports.
- **Critical / High / Medium / Low** (plus **Unknown** for vulnerability reports), from
  `report.summary`; non-zero counts are colored.
- **Components / Dependencies** for SBOM reports.
- **Updated** (`report.updateTimestamp`); **Scanner** and **Created** are hidden by default.
- Compliance: **Title**, **Type**, **Status** (Failing / Passing / Not evaluated — `status.summary`
  stays null until the report's first scheduled run), **Fail**, **Pass**, **Updated**; **Platform**
  and **Schedule** (cron) hidden by default.

Filters, besides console's name and label filters (the `trivy-operator.resource.*` labels make the
label filter useful, e.g. `trivy-operator.resource.kind=StatefulSet`):

- **Severity**: reports with at least one finding of any selected severity; preselects Critical and
  High, so reports without such findings are hidden until the filter is cleared.
- **Resource kind**: the kinds of scanned objects present in the list.
- Text search on **Resource** (kind, name, container) and **Image**; on **Title** for compliance.

Deleting a report (row actions) makes trivy-operator rescan the resource.

## Local build and tests

```bash
npm ci
npm run lint   # tsc --noEmit
npm test       # node:test, src/__tests__
npm run build
```

From the repo root: `make test-assessment`, `make build-assessment` / `make push-assessment` (image
`ASSESSMENT_PLUGIN_IMAGE`, see `config.mk`).

## Deployment

Chart `charts/console-assessment-plugin`, or `assessment.enabled` in `stack/openshift-console-stack`. The
console needs the registration (no API proxy is used):

```yaml
pluginRegistry:
  assessment:
    name: assessment-console-plugin
    url: http://assessment-plugin:8080/api/plugins/assessment
    order: 120
```
