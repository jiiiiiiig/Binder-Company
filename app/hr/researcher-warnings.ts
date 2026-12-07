const legacyLimitWarning = /^(.+?)\s+(\d{4}-(?:0[1-9]|1[0-2])): 기존 방식 지급액이 보험료 합산 한도액보다 \d+원 큽니다\. 지급액을 임의로 바꾸지 않았습니다\.$/;

/** Compact only the known limit warnings; retain any other warning verbatim. */
export function formatResearcherWarnings(warnings:readonly string[]):string{
 const employees=new Map<string,Set<string>>(),otherWarnings=new Set<string>();
 for(const warning of warnings){
  const match=legacyLimitWarning.exec(warning);
  if(!match){otherWarnings.add(warning);continue;}
  const name=match[1].trim(),month=match[2];
  if(!name){otherWarnings.add(warning);continue;}
  let months=employees.get(name);
  if(!months){months=new Set<string>();employees.set(name,months);}
  months.add(month);
 }
 const lines:string[]=[];
 if(employees.size){
  lines.push('기존 방식 지급액이 보험료 합산 한도액보다 큽니다.');
  for(const [name,months] of employees){
   lines.push(`${name} ${[...months].sort().map(month=>month.slice(2).replace('-','')).join(', ')}`);
  }
 }
 lines.push(...otherWarnings);
 return lines.join('\n');
}
