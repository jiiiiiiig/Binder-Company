import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {sortProjects} from '../app/project-order.ts';
import {notificationCategory,unreadNotificationCount,visibleNotifications,type AppNotification} from '../app/notifications/model.ts';
import {legacyUpdateNotifications} from '../app/updates/legacy-notes.ts';
import {APP_VERSION,releases} from '../app/updates/releases.ts';

test('completed projects are last, stable within status, and stored order and references remain intact',()=>{
 const items=[{id:'done-b',status:'수행완료',managementNo:'02'},{id:'active-b',status:'참여중',managementNo:'02'},{id:'pending',status:'지원중'},{id:'done-a',status:'수행완료',managementNo:'01'},{id:'active-a',status:'참여중',managementNo:'01'},{id:'other',status:'이전 상태'},{id:'pending-2',status:'지원중'}];
 const before=structuredClone(items),sorted=sortProjects(items);
 assert.deepEqual(sorted.map(p=>p.id),['active-a','active-b','pending','pending-2','other','done-a','done-b']);assert.deepEqual(items,before);assert.equal(sorted.length,items.length);assert.ok(sorted.every(item=>items.includes(item)));assert.deepEqual(sortProjects([]),[]);
});
const item=(id:string,more:Partial<AppNotification>={}):AppNotification=>({id,createdAt:'2026-11-27T00:00:00Z',title:'검사 알림',detail:'검사 내용',level:'주의',...more});
test('software updates never inflate task badges or appear in task notification categories',()=>{
 const items=[item('release:a',{level:'업데이트'}),item('legacy-update',{level:'업데이트'}),item('deadline:p:2026-12',{level:'일정'}),item('evidence:p:l'),item('over-rate:e:2026-11'),item('other',{readAt:'2026-11-27'}),item('evidence:p:done',{completedAt:'2026-11-27'})];
 assert.equal(unreadNotificationCount(items),3);assert.equal(visibleNotifications(items,'active').length,4);assert.equal(visibleNotifications(items,'completed').length,1);assert.equal(visibleNotifications(items,'all').length,5);
 for(const [id,category] of [['deadline:p:2026-12','과제'],['evidence:p:l','증빙'],['over-rate:e:2026-11','참여율'],['other','기타']] as const){assert.equal(notificationCategory(items.find(i=>i.id===id)!),category);assert.deepEqual(visibleNotifications(items,'active',category).map(i=>i.id),[id]);}
 assert.equal(visibleNotifications(items,'completed','증빙')[0].id,'evidence:p:done');assert.equal(items[3].readAt,undefined);
});
test('historical software notes retain unique IDs and user-facing versions use one numeric scheme',()=>{
 const old=legacyUpdateNotifications();assert.ok(old.length>20);assert.equal(new Set(old.map(i=>i.id)).size,old.length);assert.ok(old.every(i=>i.id.startsWith('release:')&&i.level==='업데이트'));
 assert.equal(releases[0].version,APP_VERSION);assert.equal(JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version,APP_VERSION);assert.ok(releases.every(r=>/^\d+\.\d+\.\d+$/.test(r.version)));assert.equal(new Set(releases.map(r=>r.version)).size,releases.length);
});
