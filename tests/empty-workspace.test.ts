import test from 'node:test';
import assert from 'node:assert/strict';
import {assertWorkspaceShape,emptyWorkspace,emptyWorkspaceProject} from '../app/empty-workspace.ts';
import {diffData,applyPatches} from '../app/collaboration.ts';

test('new company starts without example employees or projects and can add its first project',()=>{
 const workspace=emptyWorkspace(),snapshot=structuredClone(workspace);
 assert.doesNotThrow(()=>assertWorkspaceShape(workspace));
 assert.equal(workspace.projects.length,0);assert.equal(workspace.employees.length,0);
 const project={...emptyWorkspaceProject(2026),id:'example-project',name:'Example project'};
 const next={...workspace,projects:[project]};
 assert.doesNotThrow(()=>assertWorkspaceShape(next));
 assert.deepEqual(applyPatches(workspace,diffData(workspace,next)),next);
 assert.deepEqual(workspace,snapshot);
 assert.notEqual(emptyWorkspaceProject(2026).phases,emptyWorkspaceProject(2026).phases);
});

test('empty or damaged existing company data never silently becomes a new workspace',()=>{
 for(const data of [null,{}, {employees:[],projects:[]},{employees:[],projects:[],settings:{emptyWorkspaceVersion:2}},
  {employees:[],projects:[{id:'x',phases:[]}]},{employees:[],projects:[{id:'x',phases:[{}]},{id:'x',phases:[{}]}]}]){
  assert.throws(()=>assertWorkspaceShape(data));
 }
 assert.doesNotThrow(()=>assertWorkspaceShape({employees:[],projects:[{id:'x',phases:[{}]}]}));
});
