import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reportHref} from './report-navigation';
import {mayorCoverage,coverageLabel,incompleteCoverageNote} from './bucket-coverage';
import {sharedDays} from '../components/mayor-trend';
import {shiftTrendDate,windowTitle} from '../../../shared/trend-settings';

test('switching trend tabs preserves date, metric and audience without carrying background state',()=>{
    const search={window:'30',aggregation:'avg',view:'media',type:'tags_video',from:'2026-10-04',to:'2027-01-01',analysis:'9'};
    const target='/keywords/k/live/trends',source='/keywords/k/groups/trends';
    const url=new URL(reportHref(target,search,source),'https://example.test');
    const {view,analysis,...query}=search;
    assert.deepEqual(Object.fromEntries(url.searchParams),{...query,group:view});
    assert.doesNotMatch(reportHref('/keywords/k/videos',search,source),/window=|aggregation=/);
    assert.match(reportHref('/live/hours',search,'/live/trends/daily'),/from=2026-10-04&to=2027-01-01/);
    assert.match(reportHref('/live/groups/position/hours',{...search,from:'2026-10-03'},'/groups/position/trends'),/from=2026-10-04&to=2027-01-01/);
    assert.equal(shiftTrendDate(search.to,-89),search.from);
    assert.equal(windowTitle({window:1,aggregation:'avg'}),'單日原值');
});

test('city coverage and overlap scale with the chosen lookback',()=>{
    const coverage=mayorCoverage([{date:'d',observedBuckets:56},{date:'e',observedBuckets:55}],['d','e'],14);
    assert.equal(coverage[0].status,'complete');
    assert.equal(coverage[1].status,'partial');
    assert.match(coverageLabel(coverage[0]),/56\/56 筆紀錄（4 類 × 14 天）/);
    assert.match(incompleteCoverageNote(coverage)!,/55\/56/);
    assert.equal(sharedDays('2026-12-25','2027-01-01',14),7);
});
