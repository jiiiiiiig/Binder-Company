import type {InsuranceType} from './insurance.ts';
/** File category is independent of year/month syntax and workbook header layout. */
export function insuranceTypesFromFileName(fileName:string):InsuranceType[]{
 const base=(fileName.split(/[\\/]/).at(-1)||'').normalize('NFKC').replace(/[\s\u200b-\u200d\uFEFF]/g,'').toLowerCase();
 const rules:Record<InsuranceType,RegExp>={health:/건강|요양|health/,pension:/연금|pension/,employment:/고용|employment/,accident:/산재|accident/};
 return (Object.keys(rules) as InsuranceType[]).filter(type=>rules[type].test(base));
}
