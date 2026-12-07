import type {IdentityLayout} from './pdf-identity-layout.ts';
import type {InsuranceType} from './insurance.ts';
export type EvidenceOriginal={hash:string;bytes:Uint8Array;month:string;type:InsuranceType;layout:IdentityLayout;example?:boolean};
/** Private, same-tab memory only; caller clears on logout, identity/role changes or permission denial. */
export class EvidenceSession{
 private files=new Map<string,EvidenceOriginal>();
 private epoch=0;
 key(month:string,type:InsuranceType){return month+':'+type;}
 put(file:EvidenceOriginal){
  const key=this.key(file.month,file.type),old=this.files.get(key);
  const size=[...this.files.values()].reduce((n,f)=>n+(f===old?0:f.bytes.length),file.bytes.length);
  if(size>100*1024*1024)throw new Error('이 탭의 PDF 보관 용량을 초과했습니다. 필요한 월만 선택해주세요.');
  if(old&&old!==file)old.bytes.fill(0);this.files.set(key,file);this.epoch++;
 }
 get(month:string,type:InsuranceType){return this.files.get(this.key(month,type));}
 entries(){return [...this.files.values()];}
 revision(){return this.epoch;}
 clear(){for(const file of this.files.values())file.bytes.fill(0);this.files.clear();this.epoch++;}
}
