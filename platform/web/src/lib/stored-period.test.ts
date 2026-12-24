import {test} from 'node:test';
import assert from 'node:assert/strict';
import {storedPeriod} from './stored-period';

test('the stored period keeps the length shown, ends on the last record and never starts before the first',()=>{
    assert.equal(storedPeriod(undefined,'2026-10-01','2026-10-08'),undefined);
    assert.equal(storedPeriod({from:null,to:null},'2026-10-01','2026-10-08'),'none');
    assert.deepEqual(storedPeriod({from:'2026-01-05',to:'2026-09-20'},'2026-10-01','2026-10-08'),{first:'2026-01-05',last:'2026-09-20',from:'2026-09-13',to:'2026-09-20',inside:false});
    assert.deepEqual(storedPeriod({from:'2026-09-19',to:'2026-09-20'},'2026-10-01','2026-10-08'),{first:'2026-09-19',last:'2026-09-20',from:'2026-09-19',to:'2026-09-20',inside:false});
    // Records on both sides of an empty period: the same link could lead back into the gap, so none is given.
    assert.equal((storedPeriod({from:'2026-01-05',to:'2026-12-20'},'2026-10-01','2026-10-08') as {inside:boolean}).inside,true);
});
