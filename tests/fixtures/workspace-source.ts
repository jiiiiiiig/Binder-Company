import {readFileSync} from 'node:fs';
import ts from 'typescript';
export function workspaceSource(){
 const names=['data.ts','load.ts','useWorkspaceConnection.ts','useWorkspaceController.ts','saving.ts'];
 return names.map(name=>{
  const text=readFileSync(new URL('../../app/workspace/'+name,import.meta.url),'utf8');
  const ast=ts.createSourceFile(name,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  return ast.statements.flatMap(node=>{
   if(ts.isImportDeclaration(node))return [];
   if(ts.isFunctionDeclaration(node)&&['useWorkspaceConnection','createWorkspaceSaveActions'].includes(node.name?.text||''))return node.body!.statements.map(n=>n.getText(ast));
   return [node.getText(ast).replace(/^export /,'')];
  }).join('\n');
 }).join('\n');
}
