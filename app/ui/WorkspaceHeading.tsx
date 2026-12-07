import type {ReactNode} from 'react';

/** Presentation only. Identity, authorization and save state remain with callers. */
export default function WorkspaceHeading({area,title,children}:{area:string;title:string;children?:ReactNode}){
 return <div className="workspace-heading"><span><b>BINDER</b> · {area}</span><h1>{title}</h1>{children}</div>;
}
