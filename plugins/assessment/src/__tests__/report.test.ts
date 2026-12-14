import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { kindFlag, PRIMARY_FLAG, SbomReportModel, VulnerabilityReportModel } from '../models';
import type { ComplianceReportKind, TrivyReportKind } from '../types';
import { complianceStatus, imageRef, resourceSortKey, scannedResource } from '../utils/report';

// Trimmed from a live VulnerabilityReport.
const vuln: TrivyReportKind = {
  metadata: {
    name: 'replicaset-dex-7ddddd48f8-dex',
    namespace: 'authentication-system',
    labels: {
      'trivy-operator.container.name': 'dex',
      'trivy-operator.resource.kind': 'ReplicaSet',
      'trivy-operator.resource.name': 'dex-7ddddd48f8',
      'trivy-operator.resource.namespace': 'authentication-system',
    },
    ownerReferences: [
      { apiVersion: 'apps/v1', kind: 'ReplicaSet', name: 'dex-7ddddd48f8', uid: 'u', controller: true },
    ],
  },
  report: {
    artifact: { repository: 'dexidp/dex', tag: '2.44.0', digest: 'sha256:abc' },
    registry: { server: 'registry.example.com' },
    summary: { criticalCount: 11, highCount: 48, mediumCount: 0, lowCount: 0, unknownCount: 96 },
  },
};

describe('scannedResource', () => {
  it('links through the controller owner reference', () => {
    assert.deepEqual(scannedResource(vuln), {
      kind: 'ReplicaSet',
      name: 'dex-7ddddd48f8',
      namespace: 'authentication-system',
      group: 'apps',
      version: 'v1',
    });
    assert.equal(resourceSortKey(vuln), 'ReplicaSet/dex-7ddddd48f8');
  });

  it('maps the core API group to an empty group', () => {
    const node: TrivyReportKind = {
      metadata: {
        name: 'node-x',
        labels: { 'trivy-operator.resource.kind': 'Node', 'trivy-operator.resource.name': 'x' },
        ownerReferences: [{ apiVersion: 'v1', kind: 'Node', name: 'x', uid: 'u', controller: true }],
      },
    };
    assert.deepEqual(scannedResource(node), { kind: 'Node', name: 'x', namespace: undefined, group: '', version: 'v1' });
  });

  it('falls back to the labels when no owner matches, and to nothing without either', () => {
    const labelled: TrivyReportKind = {
      metadata: { name: 'r', labels: { 'trivy-operator.resource.kind': 'Pod', 'trivy-operator.resource.name': 'p' } },
    };
    assert.deepEqual(scannedResource(labelled), { kind: 'Pod', name: 'p', namespace: undefined });
    assert.equal(scannedResource({ metadata: { name: 'cluster' } }), undefined);
    assert.equal(resourceSortKey({ metadata: { name: 'cluster' } }), '');
  });
});

describe('imageRef', () => {
  it('prefers the tag, then the digest, and is empty without an artifact', () => {
    assert.equal(imageRef(vuln), 'registry.example.com/dexidp/dex:2.44.0');
    assert.equal(imageRef({ report: { artifact: { repository: 'a/b', digest: 'sha256:1' } } }), 'a/b@sha256:1');
    assert.equal(imageRef({ report: { summary: { criticalCount: 1 } } }), '');
  });
});

describe('complianceStatus', () => {
  const report = (summary: ComplianceReportKind['status']['summary']): ComplianceReportKind => ({ status: { summary } });
  it('distinguishes failing, passing and not yet evaluated reports', () => {
    assert.equal(complianceStatus(report({ failCount: 2, passCount: 10 })), 'fail');
    assert.equal(complianceStatus(report({ failCount: 0, passCount: 10 })), 'pass');
    assert.equal(complianceStatus(report(null)), 'pending');
    assert.equal(complianceStatus({}), 'pending');
  });
});

describe('kindFlag', () => {
  it('uses the primary flag for VulnerabilityReport and a per-kind flag otherwise', () => {
    assert.equal(kindFlag(VulnerabilityReportModel), PRIMARY_FLAG);
    assert.equal(kindFlag(SbomReportModel), 'ASSESSMENT_PLUGIN_SBOM_REPORT');
  });
});
