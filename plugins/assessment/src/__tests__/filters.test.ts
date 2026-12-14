import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { TrivyReportKind } from '../types';
import { imageSearchFilter, resourceKindFilter, resourceSearchFilter, severityFilter } from '../utils/filters';
import { severitiesFor } from '../utils/report';

const t = (key: string) => key;

const report = (kind: string, name: string, summary: Record<string, number>, repository?: string): TrivyReportKind => ({
  metadata: {
    name: `${kind.toLowerCase()}-${name}`,
    labels: { 'trivy-operator.resource.kind': kind, 'trivy-operator.resource.name': name },
  },
  report: { summary, artifact: repository ? { repository, tag: 'v1' } : undefined },
});

const critical = report('ReplicaSet', 'api', { criticalCount: 1, highCount: 0, mediumCount: 0, lowCount: 0 }, 'org/api');
const low = report('DaemonSet', 'agent', { criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 3 }, 'org/agent');
const clean = report('ReplicaSet', 'web', { criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0, unknownCount: 2 });
const all = [critical, low, clean];

const apply = (f: { filter: (i: { selected?: string[] }, o: TrivyReportKind) => boolean }, selected?: string[]) =>
  all.filter((o) => f.filter({ selected }, o)).map((o) => o.metadata.name);

describe('severityFilter', () => {
  it('keeps everything until a severity is selected, then any report with such findings', () => {
    const f = severityFilter(severitiesFor(false), t);
    assert.deepEqual(f.items.map((i) => i.id), ['critical', 'high', 'medium', 'low']);
    assert.deepEqual(f.defaultSelected, ['critical', 'high']);
    assert.equal(apply(f).length, 3);
    assert.equal(apply(f, []).length, 3);
    assert.deepEqual(apply(f, ['critical']), ['replicaset-api']);
    assert.deepEqual(apply(f, ['critical', 'low']), ['replicaset-api', 'daemonset-agent']);
    assert.deepEqual(apply(f, ['high']), []);
  });

  it('only offers "unknown" for vulnerability reports and counts per item', () => {
    const f = severityFilter(severitiesFor(true), t);
    assert.deepEqual(apply(f, ['unknown']), ['replicaset-web']);
    assert.equal('isMatch' in f && f.isMatch(low, 'low'), true);
    assert.equal('isMatch' in f && f.isMatch(low, 'critical'), false);
  });
});

describe('resourceKindFilter', () => {
  it('offers the kinds present, sorted, and filters on them', () => {
    const f = resourceKindFilter(all, t);
    assert.deepEqual(f.items.map((i) => i.id), ['DaemonSet', 'ReplicaSet']);
    assert.deepEqual(apply(f, ['DaemonSet']), ['daemonset-agent']);
    assert.equal(apply(f).length, 3);
  });
});

describe('search filters', () => {
  it('match case-insensitively on image and on resource kind/name, and ignore empty input', () => {
    assert.deepEqual(apply(imageSearchFilter(t), ['ORG/AG']), ['daemonset-agent']);
    assert.deepEqual(apply(resourceSearchFilter(t), ['replicaset w']), ['replicaset-web']);
    assert.equal(apply(resourceSearchFilter(t), ['  ']).length, 3);
    assert.equal(apply(imageSearchFilter(t)).length, 3);
  });
});
