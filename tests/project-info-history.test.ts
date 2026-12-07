import assert from "node:assert/strict";
import test from "node:test";
import {collectProjectInfoRevisions,projectInfoVersions} from "../app/project-info-history.ts";
import {matchesRevisionScope} from "../app/workspace-revisions.ts";

const initialProject={id:"p1",alias:"센서",name:"센서 검증",status:"참여중",agency:"기관 A",
  governmentTotal:0,phases:[{label:"1차년도",start:"2026-01",end:"2026-12"}]};

test("project information history records one version per save with its author, time and changed fields",()=>{
  const titleChange={...initialProject,alias:"장치",name:"장치 검증"};
  const agencyChange={...titleChange,agency:"기관 B",governmentTotal:1000000};
  const first=collectProjectInfoRevisions([initialProject],[titleChange]);
  const second=collectProjectInfoRevisions([titleChange],[agencyChange]);
  assert.deepEqual(first[0].changes.map(({field,before,after})=>[field,before,after]),[
    ["alias","센서","장치"],["name","센서 검증","장치 검증"],
  ]);
  assert.deepEqual(second[0].changes.map(({field,unit})=>[field,unit]),[["agency",undefined],["governmentTotal","원"]]);
  assert.deepEqual(collectProjectInfoRevisions([agencyChange],[{...agencyChange}]),[]);
  const versions=projectInfoVersions([
    {id:"second",updatedAt:"2026-11-18T07:01:00Z",actorName:"검토자",revisions:second},
    {id:"first",updatedAt:"2026-11-18T07:00:00Z",actorName:"편집자",revisions:first},
    {id:"legacy",updatedAt:"2026-11-17T07:00:00Z"},
  ]);
  assert.deepEqual(versions.map(({id,actor,updatedAt})=>[id,actor,updatedAt]),[
    ["second","검토자","2026-11-18T07:01:00Z"],["first","편집자","2026-11-18T07:00:00Z"],
  ]);
});
test('older project-info summaries remain visible without inventing before/after cells',()=>{
 const versions=projectInfoVersions([
  {id:'old-project-save',updatedAt:'2026-11-01T00:00:00Z',actorName:'검사 담당',category:'과제정보',target:'project:p1',title:'과제정보 변경',detail:'이전 방식의 요약'},
  {id:'unrelated',updatedAt:'2026-11-01T00:01:00Z',category:'급여',target:'salary:e1'},
  {id:'access',updatedAt:'2026-11-01T00:02:00Z',category:'과제정보',target:'page-save:access'},
 ]);
 assert.equal(versions.length,1);assert.equal(versions[0].actor,'검사 담당');assert.equal(versions[0].legacySummary?.detail,'이전 방식의 요약');assert.deepEqual(versions[0].items,[]);
});

test("project information changes stay separate from labor and expense histories",()=>{
  const [registered]=collectProjectInfoRevisions([],[initialProject]);
  assert.equal(registered.changes.find(change=>change.field==="registration")?.after,"등록됨");
  assert.equal(matchesRevisionScope(registered,{projectId:initialProject.id,area:"labor",title:"인건비"}),false);
  assert.equal(matchesRevisionScope(registered,{projectId:initialProject.id,area:"expense",title:"사업비"}),false);
});
