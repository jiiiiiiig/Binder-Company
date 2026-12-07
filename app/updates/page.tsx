import Link from 'next/link';
import BrandMark from '../ui/BrandMark';
import { legacyUpdateNotifications } from './legacy-notes';
import { APP_VERSION,releases } from './releases';

/** Public software notes only. No authentication, organization or DB reads. */
export default function UpdatesPage(){
 return <main className="updates-page">
  <header className="updates-heading"><div className="updates-brand"><BrandMark/><div><span>BINDER</span><h1>패치노트</h1></div></div><Link className="ghost" href="/" prefetch={false}>Binder로 돌아가기</Link></header>
  <p className="updates-intro">현재 버전 <strong>v{APP_VERSION}</strong> · 호환되지 않는 변경은 첫째 숫자, 호환되는 기능 추가는 둘째 숫자, 오류·표시 수정은 셋째 숫자를 올립니다. 데모에서 운영으로 옮길 때는 같은 번호를 유지합니다.</p>
  {releases.map(release=><section className="release-note" key={release.version}><header><h2>v{release.version}</h2><time dateTime={release.date}>{release.date}</time></header><h3>{release.title}</h3><ul>{release.changes.map(change=><li key={change}>{change}</li>)}</ul></section>)}
  <section className="release-archive"><h2>이전 패치노트</h2><p>버전 번호를 도입하기 전의 날짜별 기록입니다.</p>{legacyUpdateNotifications().sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map(item=><details key={item.id}><summary><time dateTime={item.createdAt}>{item.createdAt.slice(0,10)}</time><span>{item.title}</span></summary><p>{item.detail}</p></details>)}</section>
 </main>;
}
