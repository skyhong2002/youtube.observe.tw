import assert from 'node:assert/strict';
import {test} from 'node:test';
import {hourlyChartOption} from '../components/Charts';
import {chartWindow} from './chart-window';
import {timeChartOption} from './time-chart-option';
import {init} from './echarts';

const theme={muted:'#71717a',line:'#e4e4e7',accent:'#cc0000',panel:'#ffffff',color:'#18181b',fontFamily:'sans-serif'};
const points=Array.from({length:24},(_,i)=>({time:new Date(Date.UTC(2026,9,10,16+i)).toISOString(),value:i===17?0:null}));
const option=timeChartOption({points,label:'2026-10-11',unit:'峰值加總',compact:false,window:chartWindow(24),theme});

test('hourly axes use Taipei clock time and taps distinguish a measured zero from missing hours',()=>{
    const hourly=hourlyChartOption(option,points);
    assert.equal(hourly.xAxis.data[0],'00:00');
    assert.equal(hourly.xAxis.data[23],'23:00');
    assert.equal('triggerOn' in hourly.tooltip && hourly.tooltip.triggerOn,'mousemove|click');
    const format=hourly.tooltip.formatter;
    assert.ok(format);
    assert.equal(format([{dataIndex:17}]),'2026-10-11 17:00\n0 峰值加總');
    assert.equal(format([{dataIndex:18}]),'2026-10-11 18:00\n無觀測值');
    const chart=init(null,undefined,{renderer:'svg',ssr:true,width:324,height:288});
    try {
        chart.setOption(hourly);
        const svg=chart.renderToSVGString();
        assert.match(svg,/>00:00<\/text>/);
        assert.doesNotMatch(svg,/上午|下午/);
        assert.match(svg,/>17:00 · 0<\/text>/);
    } finally { chart.dispose(); }
});

test('an axis crossing Taipei midnight keeps its dates',()=>{
    const longer=[...points,{time:'2026-10-11T16:00:00Z',value:1}];
    const multi=timeChartOption({points:longer,label:'跨日',unit:'峰值加總',compact:false,window:chartWindow(25),theme});
    assert.equal(hourlyChartOption(multi,longer),multi);
});
