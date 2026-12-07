import {normalizeEvidenceMonths} from './evidence-batch.ts';
/** File/month choices survive project changes. An explicit target and its actual
 * phase months are still required before any source can enter a download.
 */
export function selectEvidenceFiles<T extends {month:string}>(originals:readonly T[],selected:readonly string[],projectMonths:readonly string[]|null){
 const available=normalizeEvidenceMonths(originals.map(f=>f.month)),chosen=normalizeEvidenceMonths(selected).filter(m=>available.includes(m)),candidates=originals.filter(f=>chosen.includes(f.month));
 if(projectMonths===null)return {available,chosen,files:[] as T[],outsidePeriod:0};
 const allowed=new Set(normalizeEvidenceMonths(projectMonths)),files=candidates.filter(f=>allowed.has(f.month));
 return {available,chosen,files,outsidePeriod:candidates.length-files.length};
}
