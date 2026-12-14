import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Check, ComplianceReportKind } from '../types';
import { countChecks, DEFAULT_CHECK_SEVERITIES, DEFAULT_FAILED_ONLY, filterChecks } from '../utils/checks';
import { complianceControls, controlFindings, controlIDKey, failedControls, filterControls, findingsByCheck } from '../utils/compliance';
import { componentTypes, filterComponents, sbomComponents } from '../utils/sbom';

const checks: Check[] = [
  { checkID: 'KSV-1', severity: 'CRITICAL', success: false },
  { checkID: 'KSV-2', severity: 'HIGH', success: false },
  { checkID: 'KSV-3', severity: 'HIGH', success: true },
  { checkID: 'KSV-4', severity: 'LOW', success: false },
];
const ids = (list: { checkID?: string; id?: string; name?: string }[]) => list.map((x) => x.checkID ?? x.id ?? x.name);

describe('checks', () => {
  it('open on failed critical and high checks', () => {
    assert.equal(DEFAULT_FAILED_ONLY, true);
    assert.deepEqual(ids(filterChecks(checks, DEFAULT_CHECK_SEVERITIES, DEFAULT_FAILED_ONLY)), ['KSV-1', 'KSV-2']);
    assert.deepEqual(ids(filterChecks(checks, ['high'], false)), ['KSV-2', 'KSV-3']);
  });

  it('count per severity honouring "Failed only"', () => {
    assert.equal(countChecks(checks, true).high, 1);
    assert.equal(countChecks(checks, false).high, 2);
  });
});

describe('sbomComponents', () => {
  // Trimmed from a live SbomReport.
  const rows = sbomComponents([
    {
      'bom-ref': 'os',
      name: 'alpine',
      version: '3.24.3',
      type: 'operating-system',
      properties: [{ name: 'aquasecurity:trivy:Type', value: 'alpine' }],
    },
    {
      'bom-ref': 'pkg:apk/alpine/musl@1.2.6',
      name: 'musl',
      version: '1.2.6-r3',
      type: 'library',
      purl: 'pkg:apk/alpine/musl@1.2.6',
      licenses: [{ license: { id: 'MIT' } }, { expression: 'GPL-2.0-only OR BSD' }],
      properties: [{ name: 'aquasecurity:trivy:PkgType', value: 'alpine' }],
    },
    { name: 'golang.org/x/net', version: 'v0.62.0', type: 'library', properties: [{ name: 'aquasecurity:trivy:PkgType', value: 'gobinary' }] },
  ]);

  it('flattens licenses, package type and falls back to a generated ref', () => {
    assert.equal(rows[1].licenses, 'MIT, GPL-2.0-only OR BSD');
    assert.equal(rows[0].pkgType, 'alpine');
    assert.equal(rows[2].pkgType, 'gobinary');
    assert.equal(rows[2].ref, 'golang.org/x/net@v0.62.0#2');
  });

  it('filters by type and free text', () => {
    assert.deepEqual(componentTypes(rows), [
      { type: 'operating-system', count: 1 },
      { type: 'library', count: 2 },
    ]);
    assert.deepEqual(ids(filterComponents(rows, ['library'], '')), ['musl', 'golang.org/x/net']);
    assert.deepEqual(ids(filterComponents(rows, [], 'GOBINARY')), ['golang.org/x/net']);
    assert.deepEqual(ids(filterComponents(rows, [], 'mit')), ['musl']);
  });
});

describe('complianceControls', () => {
  const report: ComplianceReportKind = {
    spec: {
      compliance: {
        controls: [
          { id: '1.2.10', name: 'b', severity: 'HIGH', checks: [{ id: 'AVD-KCV-0001' }] },
          { id: '1.2.9', name: 'a', severity: 'LOW' },
          { id: '5.1.1', name: 'c', severity: 'CRITICAL', defaultStatus: 'FAIL' },
        ],
      },
    },
  };

  it('stays pending until evaluated, then joins summary failures by control ID', () => {
    assert.deepEqual(complianceControls(report).map((c) => c.result), ['pending', 'pending', 'pending']);
    const evaluated = complianceControls({
      ...report,
      status: {
        summaryReport: { controlCheck: [{ id: '1.2.10', totalFail: 3 }, { id: '1.2.9', totalFail: 0 }, { id: '5.1.1' }] },
      },
    });
    // 5.1.1 has no totalFail, as trivy reports "(Manual)" controls.
    assert.deepEqual(evaluated.map((c) => [c.result, c.failures]), [['fail', 3], ['pass', 0], ['manual', undefined]]);
  });

  it('counts failed checks of a detail report', () => {
    const rows = complianceControls({
      ...report,
      status: { detailReport: { results: [{ id: '5.1.1', checks: [{ success: false }, { success: true }, { success: false }] }] } },
    });
    assert.equal(rows[2].failures, 2);
  });

  it('sorts dotted IDs naturally and filters by severity and text', () => {
    assert.ok(controlIDKey('1.2.9') < controlIDKey('1.2.10'));
    const rows = complianceControls(report);
    assert.deepEqual(ids(filterControls(rows, ['high', 'critical'], '')), ['1.2.10', '5.1.1']);
    assert.deepEqual(ids(filterControls(rows, ['high', 'low', 'critical'], 'kcv-0001')), ['1.2.10']);
  });
});

describe('findingsByCheck', () => {
  const rbac = (name: string, checks: { checkID: string; success: boolean }[]) => ({
    metadata: { name, labels: { 'trivy-operator.resource.kind': 'ClusterRole', 'trivy-operator.resource.name': name } },
    report: { checks },
  });
  const index = findingsByCheck([
    {
      kind: 'ClusterRbacAssessmentReport',
      items: [
        rbac('clusterrole-a', [
          { checkID: 'AVD-KSV-0041', success: false },
          { checkID: 'AVD-KSV-0044', success: true },
        ]),
        rbac('clusterrole-b', [{ checkID: 'AVD-KSV-0041', success: false }]),
      ],
    },
    { kind: 'ConfigAuditReport', items: undefined },
  ]);

  it('indexes failed checks only, with the scanned resource', () => {
    assert.deepEqual([...index.keys()], ['AVD-KSV-0041']);
    assert.deepEqual(index.get('AVD-KSV-0041').map((f) => f.resource?.name), ['clusterrole-a', 'clusterrole-b']);
  });

  it("collects a failed control's findings over its check IDs", () => {
    const [control] = failedControls(
      complianceControls({
        spec: { compliance: { controls: [{ id: '5.1.2', checks: [{ id: 'AVD-KSV-0041' }, { id: 'AVD-KSV-0044' }] }, { id: '5.1.3' }] } },
        status: { summaryReport: { controlCheck: [{ id: '5.1.2', totalFail: 2 }, { id: '5.1.3', totalFail: 0 }] } },
      }),
    );
    assert.equal(control.id, '5.1.2');
    assert.equal(controlFindings(control, index).length, control.failures);
  });
});
