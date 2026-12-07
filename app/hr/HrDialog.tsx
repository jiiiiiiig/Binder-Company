"use client";
import {useEffect,useRef,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
export default function HrDialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
 const closeRef=useRef(close);useEffect(()=>{closeRef.current=close;},[close]);
 useEffect(()=>{
  const body=document.body,previous=document.activeElement as HTMLElement|null;
  body.dataset.overlayCount=String(Number(body.dataset.overlayCount||0)+1);body.classList.add('overlay-open');
  const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();closeRef.current();}
   if(event.key==='Tab'){
    const nodes=document.querySelector('.hr-dialog')?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex="0"]');
    if(!nodes?.length)return;const first=nodes[0],last=nodes[nodes.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
   }};
  document.addEventListener('keydown',key);document.querySelector<HTMLElement>('.hr-dialog button')?.focus();
  return()=>{document.removeEventListener('keydown',key);const remaining=Math.max(0,Number(body.dataset.overlayCount||1)-1);
   if(remaining)body.dataset.overlayCount=String(remaining);else{delete body.dataset.overlayCount;body.classList.remove('overlay-open');}previous?.focus();};
 },[]);
 if(typeof document==='undefined')return null;
 return createPortal(<div className="modal-backdrop overlay-layer"><button type="button" className="overlay-dismiss" aria-label={`${title} 닫기`} onClick={close}/><section className="modal wide-modal hr-dialog" role="dialog" aria-modal="true" aria-label={title}><button type="button" className="close" aria-label="닫기" onClick={close}>×</button><h3>{title}</h3>{children}</section></div>,document.body);
}
