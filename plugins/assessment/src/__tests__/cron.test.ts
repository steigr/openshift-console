import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { ComplianceReportKind } from '../types';
import { regeneratePatch, regenerateState, nextGeneration } from '../utils/compliance';
import { nextCronTime, parseCron } from '../utils/cron';

const at = (iso: string) => new Date(iso);
const next = (expr: string, after: string) => nextCronTime(expr, at(after))?.toISOString();

describe('nextCronTime', () => {
  it('follows trivy-operator\'s default schedule, strictly after the given time', () => {
    assert.equal(next('0 */6 * * *', '2026-11-25T09:11:30Z'), '2026-11-25T12:00:00.000Z');
    assert.equal(next('0 */6 * * *', '2026-11-25T12:00:00Z'), '2026-11-25T18:00:00.000Z');
    assert.equal(next('0 */6 * * *', '2026-11-25T23:59:00Z'), '2026-11-26T00:00:00.000Z');
  });

  it('handles ranges, lists, names, macros and either-day matching', () => {
    assert.equal(next('30 9 * * mon-fri', '2026-11-27T10:00:00Z'), '2026-11-30T09:30:00.000Z'); // Fri -> Mon
    assert.equal(next('0 0 1,15 * *', '2026-11-02T00:00:00Z'), '2026-11-15T00:00:00.000Z');
    assert.equal(next('@monthly', '2026-12-05T00:00:00Z'), '2027-01-01T00:00:00.000Z');
    assert.equal(next('0 0 13 * 5', '2026-11-25T00:00:00Z'), '2026-11-27T00:00:00.000Z'); // Friday before the 13th
    assert.equal(next('0 0 * * 7', '2026-11-25T00:00:00Z'), '2026-11-29T00:00:00.000Z'); // 7 = Sunday
  });

  it('rejects what it does not understand', () => {
    assert.equal(parseCron('0 0 * * * 2026'), undefined);
    assert.equal(parseCron('0 0 L * *'), undefined);
    assert.equal(parseCron('61 * * * *'), undefined);
    assert.equal(nextCronTime('0 0 31 2 *', at('2026-01-01T00:00:00Z')), undefined);
  });
});

describe('regenerateState', () => {
  const report = (created: string, updated?: string | null): ComplianceReportKind => ({
    metadata: { name: 'k8s-cis-1.23', creationTimestamp: created },
    spec: { cron: '0 */6 * * *' },
    status: { summary: null, updateTimestamp: updated },
  });

  it('waits for the first scheduled run after creation', () => {
    const state = regenerateState(report('2026-11-25T09:11:00Z', null), at('2026-11-25T11:59:00Z'));
    assert.equal(state.possible, false);
    assert.equal(state.firstRun?.toISOString(), '2026-11-25T12:00:00.000Z');
    assert.equal(nextGeneration(report('2026-11-25T09:11:00Z', null))?.toISOString(), '2026-11-25T12:00:00.000Z');
  });

  it('allows it afterwards, by moving updateTimestamp back to creation', () => {
    const r = report('2026-11-25T09:11:00Z', '2026-11-25T12:00:05Z');
    assert.equal(regenerateState(r, at('2026-11-25T13:00:00Z')).possible, true);
    assert.equal(nextGeneration(r)?.toISOString(), '2026-11-25T18:00:00.000Z');
    assert.deepEqual(regeneratePatch(r), [
      { op: 'add', path: '/status', value: { summary: null, updateTimestamp: '2026-11-25T09:11:00Z' } },
    ]);
  });

  it('lets the operator decide about schedules this UI cannot parse', () => {
    assert.equal(regenerateState({ ...report('2026-11-25T09:11:00Z'), spec: { cron: '0 0 L * *' } }).possible, true);
  });
});
