export function videoReportTabs(id:string,path:string){
 return [{href:path,label:'影片概覽'},{href:`/videos/${encodeURIComponent(id)}/analytics`,label:'觀測分析'}];
}
