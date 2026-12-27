import type {ChartPoint} from './time-chart-option';

/** The API emits sorted UTC instants and integer counts. Millisecond deltas
 * keep irregular intervals, gaps, zeroes and the original precision. */
export function packLiveSeries(points:ChartPoint[]){
 let last=0;
 return points.map(({time,value})=>{
  const at=Date.parse(time),delta=at-last;
  last=at;
  return delta+','+(value??'');
 }).join(';');
}

export function unpackLiveSeries(packed:string):ChartPoint[]{
 let at=0;
 return packed.split(';').map(pair=>{
  const [delta,value]=pair.split(',');
  at+=Number(delta);
  return {time:new Date(at).toISOString(),value:value===''?null:Number(value)};
 });
}
