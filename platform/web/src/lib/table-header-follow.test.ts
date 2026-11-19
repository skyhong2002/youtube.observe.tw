import assert from 'node:assert/strict';
import {test} from 'node:test';
import {tableHeaderShift} from './table-header-follow';

test('header stays at the start until the table reaches the site header', () => {
    assert.equal(tableHeaderShift(389, 2400, 35, 61), 0);
    assert.equal(tableHeaderShift(61, 2400, 35, 61), 0);
});

test('header follows the site header and stops at the last row', () => {
    assert.equal(tableHeaderShift(-11, 2400, 35, 61), 72);
    assert.equal(tableHeaderShift(-2500, 2400, 35, 61), 2365);
});

test('hidden tables and header-only tables cannot translate past their bounds', () => {
    assert.equal(tableHeaderShift(0, 0, 0, 61), 0);
    assert.equal(tableHeaderShift(-20, 35, 35, 61), 0);
});

test('fresh geometry accounts for layout shifts, header resizing and scaled tables', () => {
    assert.equal(tableHeaderShift(40, 2400, 35, 61), 21);
    assert.equal(tableHeaderShift(90, 2400, 35, 61), 0);
    assert.equal(tableHeaderShift(40, 2400, 35, 80), 40);
    assert.equal(tableHeaderShift(-22, 4800, 70, 122), 144);
});
