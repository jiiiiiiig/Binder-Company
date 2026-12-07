import type {ReactNode} from 'react';
export default function WorkspaceSection({title,sub,right,children}:{title:string;sub:string;right?:ReactNode;children:ReactNode}){
 return <section><div className="section-head"><div><h2>{title}</h2><p>{sub}</p></div>{right}</div>{children}</section>;
}
