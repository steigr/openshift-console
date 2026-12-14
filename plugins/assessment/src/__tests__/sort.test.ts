import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { compareValues } from '../components/list/sort';

const sort = (values: (string | number | undefined)[], dir: 'asc' | 'desc') =>
  [...values].sort((a, b) => compareValues(a, b, dir));

describe('compareValues', () => {
  it('sorts numbers numerically and strings naturally', () => {
    assert.deepEqual(sort([10, 9, 100], 'asc'), [9, 10, 100]);
    assert.deepEqual(sort(['broker-10', 'broker-9', 'Broker-1'], 'asc'), ['Broker-1', 'broker-9', 'broker-10']);
  });

  it('puts empty values last in both directions', () => {
    assert.deepEqual(sort([undefined, 2, 1], 'asc'), [1, 2, undefined]);
    assert.deepEqual(sort([undefined, 1, 2], 'desc'), [2, 1, undefined]);
    assert.deepEqual(sort(['', 'a', NaN as unknown as number], 'asc').slice(0, 1), ['a']);
  });
});
