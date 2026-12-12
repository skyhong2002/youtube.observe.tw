import assert from 'node:assert/strict';
import test from 'node:test';
import {shareSeries} from './series-compare';

test('shareSeries divides each value by the visible total per date', () => {
  assert.deepEqual(shareSeries([[30, 10], [70, 30]]), [[30, 25], [70, 75]]);
});

test('shareSeries leaves a date blank when any visible series is missing or the total is zero', () => {
  assert.deepEqual(shareSeries([[1, null, 0], [3, 5, 0]]), [[25, null, null], [75, null, null]]);
});

test('shareSeries renormalises over visible series only', () => {
  assert.deepEqual(shareSeries([[20], [30], [null]], [true, true, false]), [[40], [60], [null]]);
});
