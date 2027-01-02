/** Bucket collisions only add candidates. The source LIKE predicate is authoritative.
 * Use the database's character weights, including width and accent folding. Supplementary
 * scalars deliberately share a bucket for MariaDB utf8mb4_unicode_ci. */
export const singles=65536, pairs=1<<19, bins=singles+pairs;
export function grams(input:string,weights:Uint16Array,visit:(bin:number)=>void){
    let previous=-1;
    for(let i=0;i<input.length;i++){
        let code=input.charCodeAt(i);
        if(code>=0xd800&&code<=0xdbff&&i+1<input.length){code=0xfffd;i++;}
        const current=weights[code];
        visit(current);
        if(previous>=0){
            const mixed=Math.imul((previous<<16)|current,0x9e3779b1);
            visit(singles+(mixed>>>13));
        }
        previous=current;
    }
}
export interface SearchShard {name:string;rows:number;last:number;bytes:number}
export interface SearchManifest {format:1;since:string;high:number;parts:SearchShard[];open?:{name:string;since:string;high:number}}
