import { replaceControlCharacters } from '../text-safety.ts';
/** Use the phase's starting calendar year and today's date in Korea, for both export modes. */
export function researcherFilename(alias:string,phaseStart:string,date=new Date()):string{
 if(!/^\d{4}-(0[1-9]|1[0-2])(?:-\d{2})?$/.test(phaseStart))throw new Error('연차 시작 연월을 확인해주세요.');
 if(!Number.isFinite(date.getTime()))throw new Error('다운로드 날짜를 확인해주세요.');
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
 const part=(type:string)=>parts.find(item=>item.type===type)!.value;
 const today=`${part('year').slice(-2)}${part('month')}${part('day')}`;
 const safeAlias=replaceControlCharacters(alias.replace(/[\\/:*?"<>|]/g, '_'), '_').replace(/\s+/g,' ').trim()||'과제';
 return `${safeAlias} 참여연구원현황표 ${phaseStart.slice(0,4)}_${today}.xlsx`;
}
