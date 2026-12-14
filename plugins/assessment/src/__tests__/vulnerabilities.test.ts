import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Vulnerability } from '../types';
import {
  countVulnerabilities,
  DEFAULT_FIXABLE_ONLY,
  DEFAULT_SEVERITIES,
  filterVulnerabilities,
  severityOf,
  severityRank,
} from '../utils/vulnerabilities';

const v = (vulnerabilityID: string, severity: string, fixedVersion?: string): Vulnerability => ({
  vulnerabilityID,
  severity,
  fixedVersion,
});

const findings = [
  v('CVE-1', 'CRITICAL', '1.2.3'),
  v('CVE-2', 'CRITICAL'),
  v('CVE-3', 'HIGH', '2.0'),
  v('CVE-4', 'HIGH', ''),
  v('CVE-5', 'MEDIUM', '1.0'),
  v('CVE-6', 'LOW', '1.0'),
  v('CVE-7', 'UNKNOWN', '1.0'),
  v('CVE-8', 'NEGLIGIBLE'),
];

const ids = (list: Vulnerability[]) => list.map((x) => x.vulnerabilityID);

describe('filterVulnerabilities', () => {
  it('defaults to fixable critical and high findings', () => {
    assert.deepEqual(DEFAULT_SEVERITIES, ['critical', 'high']);
    assert.equal(DEFAULT_FIXABLE_ONLY, true);
    assert.deepEqual(ids(filterVulnerabilities(findings, DEFAULT_SEVERITIES, DEFAULT_FIXABLE_ONLY)), ['CVE-1', 'CVE-3']);
  });

  it('shows unfixed findings once "Fixable" is cleared, and nothing without a severity', () => {
    assert.deepEqual(ids(filterVulnerabilities(findings, ['critical', 'high'], false)), [
      'CVE-1',
      'CVE-2',
      'CVE-3',
      'CVE-4',
    ]);
    assert.deepEqual(filterVulnerabilities(findings, [], false), []);
    assert.deepEqual(filterVulnerabilities(null, ['critical'], false), []);
  });

  it('treats unrecognized severities as unknown', () => {
    assert.equal(severityOf(v('x', 'NEGLIGIBLE')), 'unknown');
    assert.deepEqual(ids(filterVulnerabilities(findings, ['unknown'], false)), ['CVE-7', 'CVE-8']);
  });
});

describe('countVulnerabilities', () => {
  it('counts per severity, honouring the fixable filter', () => {
    assert.deepEqual(countVulnerabilities(findings, false), { critical: 2, high: 2, medium: 1, low: 1, unknown: 2 });
    assert.deepEqual(countVulnerabilities(findings, true), { critical: 1, high: 1, medium: 1, low: 1, unknown: 1 });
  });
});

describe('severityRank', () => {
  it('ranks critical highest and unknown lowest', () => {
    const ranks = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'].map((s) => severityRank(v('x', s)));
    assert.deepEqual([...ranks].sort((a, b) => b - a), ranks);
    assert.equal(new Set(ranks).size, 5);
  });
});
