import type { InsuranceType } from './insurance.ts';
import type { PdfLayoutPage } from './pdf-layout.ts';
function dates(value:string){const out=new Set<string>();
 for(const m of value.normalize('NFKC').matchAll(/(?<!\d)(20\d{2})(?:\s*년\s*|[-_./]\s*|(?=\d{2}(?!\d)))(0?[1-9]|1[0-2])(?:\s*월)?(?!\d)/g))out.add(m[1]+'-'+m[2].padStart(2,'0'));
 return out;
}
/** Only document headings / filenames; no premiums, care labels or identity numbers. */
export function detectEvidenceMetadata(pages:PdfLayoutPage[],fileName:string):{month:string|null;type:InsuranceType|null;monthConflict:boolean}{
 const header=pages.map(p=>p.text.filter(t=>t.y<Math.min(210,p.height*.4)).map(t=>t.text).join('')).join('').replace(/\s/g,'');
 const strong:Record<InsuranceType,RegExp>={health:/개인별건강보험고지산출내역|사업장건강고지산출내역/,pension:/국민연금보험료결정내역/,employment:/\(고용\)근로자내역/,accident:/\(산재\)근로자내역/};
 let kinds=(Object.keys(strong) as InsuranceType[]).filter(type=>strong[type].test(header));
 if(!kinds.length){const hints=header+' '+fileName;kinds=(['health','pension','employment','accident'] as const).filter(type=>({health:/건강보험|장기요양|건강|health/i,pension:/국민연금|연금|pension/i,employment:/고용보험|고용|employment/i,accident:/산재보험|산재|accident/i}[type]).test(hints));}
 const months=dates(fileName);
 if(!months.size&&/(건강|요양|연금|고용|산재|health|pension|employment|accident)/i.test(fileName))for(const m of fileName.matchAll(/(?<!\d)(\d{2})(0[1-9]|1[0-2])(?!\d)/g))months.add('20'+m[1]+'-'+m[2]);
 for(const page of pages){
  const top=page.text.filter(t=>t.y<Math.min(210,page.height*.4));
  // Employment/accident print the year and month in separate labeled fields.
  for(const yr of top.filter(t=>/^(부과|고지)년도[:：]?$/.test(t.text.replace(/\s/g,'')))){
   const label=top.find(t=>/^(부과|고지)월[:：]?$/.test(t.text.replace(/\s/g,''))&&Math.abs(t.y-yr.y)<4&&t.x>yr.x);
   if(!label)continue;
   const year=top.find(t=>/^20\d{2}년$/.test(t.text.replace(/\s/g,''))&&Math.abs(t.y-yr.y)<4&&t.x>yr.x+yr.width&&t.x<label.x);
   const month=top.find(t=>/^(0?[1-9]|1[0-2])월$/.test(t.text.replace(/\s/g,''))&&Math.abs(t.y-label.y)<4&&t.x>label.x+label.width&&t.x<label.x+180);
   if(year&&month)months.add(year.text.replace(/\s/g,'').slice(0,4)+'-'+month.text.replace(/[\s월]/g,'').padStart(2,'0'));
  }
  for(const token of top){
  const label=/고지|부과|귀속|납부|보험|연금/.test(token.text),standalone=/^\s*20\d{2}(?:\s*년\s*|[-_./]\s*)?\d{1,2}\s*(?:월)?\s*$/.test(token.text);
  if(label||standalone)for(const month of dates(token.text))months.add(month);
  }
 }
 return {month:months.size===1?[...months][0]:null,type:kinds.length===1?kinds[0]:null,monthConflict:months.size>1};
}
