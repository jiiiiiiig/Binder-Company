"use client";
import type * as React from "react";
import { useEffect,useMemo,useRef,useSyncExternalStore } from "react";
import { focusYearScrollLeft } from "./timeline";
import { useScopedState } from "./ui/useScopedState";

const subscribeHydration=()=>()=>{};
const clientHydrated=()=>true;
const serverHydrated=()=>false;

export default function Grid({
  heads,
  children,
  foot,
  layoutKey,
  focusYear,
  monthKeys,
}: {
  heads: React.ReactNode[];
  children: React.ReactNode;
  foot?: React.ReactNode;
  layoutKey: "salary" | "rates" | "labor" | "insurance";
  focusYear: number;
  monthKeys: string[];
}) {
  const prefix = layoutKey === "labor" ? 3 : 1,
    all = heads,
    yearGroups = monthKeys.reduce<{year:string;count:number}[]>((groups, key) => {
      const year = key.slice(0, 4);
      const previous = groups.at(-1);
      if (previous?.year === year) previous.count += 1;
      else groups.push({year,count:1});
      return groups;
    }, []);
  const defaults=useMemo(()=>Array.from({length:all.length},(_,i)=>i<prefix?(layoutKey==="labor"?[76,104,46][i]||46:layoutKey==="salary"?140:136):layoutKey==="salary"||layoutKey==="insurance"?80:layoutKey==="labor"?84:64),[all.length,layoutKey,prefix]);
  const wrapRef=useRef<HTMLDivElement>(null),positioned=useRef(false);
  const monthKeySignature=monthKeys.join("|"),widthStorageKey=layoutKey==="labor"?`binder-table-widths:${layoutKey}:phase-v2:${all.length}`:`binder-table-widths:${layoutKey}:timeline-${monthKeys[0]?.slice(0,4)||'empty'}-v1`;
  const widthsReady=useSyncExternalStore(subscribeHydration,clientHydrated,serverHydrated);
  const [widths,setWidths]=useScopedState<number[]>(`${widthStorageKey}:${all.length}:${widthsReady}`,()=>{
    if(widthsReady)try{const stored:unknown=JSON.parse(localStorage.getItem(widthStorageKey)||"null");if(Array.isArray(stored)&&stored.length===all.length)return stored as number[];}catch{/* A corrupt preference falls back to the unchanged column defaults. */}
    return defaults;
  });
  useEffect(()=>{if(widthsReady)localStorage.setItem(widthStorageKey,JSON.stringify(widths))},[widthStorageKey,widths,widthsReady]);
  useEffect(()=>{positioned.current=false},[focusYear,monthKeySignature]);
  useEffect(()=>{
    if(!widthsReady||positioned.current||!wrapRef.current)return;
    const frame=requestAnimationFrame(()=>{
      if(wrapRef.current)wrapRef.current.scrollLeft=focusYearScrollLeft(monthKeys,widths,prefix,focusYear);
      positioned.current=true;
    });
    return()=>cancelAnimationFrame(frame);
  },[focusYear,monthKeySignature,monthKeys,prefix,widths,widthsReady]);
  const resize=(index:number,event:React.PointerEvent<HTMLButtonElement>)=>{
    event.preventDefault();event.stopPropagation();
    const start=event.clientX,original=widths[index];
    const move=(next:PointerEvent)=>setWidths(current=>current.map((width,i)=>i===index?Math.max(layoutKey==="labor"&&i<prefix?([64,84,42][i]||42):i<prefix?72:56,original+next.clientX-start):width));
    const up=()=>{removeEventListener("pointermove",move);removeEventListener("pointerup",up)};
    addEventListener("pointermove",move);addEventListener("pointerup",up);
  };
  const tableWidth=widths.reduce((sum,width)=>sum+width,0);
  return (
    <div className={`table-wrap timeline-wrap timeline-${layoutKey}`} ref={wrapRef} tabIndex={0} role="region" aria-label={`${layoutKey==="labor"?"과제별 인건비":layoutKey==="insurance"?"보험내역":"월별"} 표 스크롤 영역`}>
      <table className={`resizable-timeline layout-${layoutKey}`} style={{minWidth:tableWidth,width:`max(100%, ${tableWidth}px)`,"--timeline-table-width":`${tableWidth}px`,"--labor-kind-width":`${widths[0]||0}px`,"--timeline-first-width":`${widths[0]||0}px`} as React.CSSProperties}>
        <colgroup>{widths.map((width,index)=><col key={index} style={{width}}/>)}</colgroup>
        <thead>
          {prefix > 0 && (
            <tr className="year-row">
              {layoutKey==="labor"?<><th className="sticky name labor-sticky-kind"/><th className="sticky name labor-sticky-person"/><th/></>:<th className="sticky name timeline-sticky-first"/>}
              {yearGroups.map(group=><th colSpan={group.count} key={group.year}>{layoutKey==="insurance"?<span className="timeline-year-label">{group.year}년</span>:`${group.year}년`}</th>)}
            </tr>
          )}
          <tr>
            {all.map((h, i) => (
              <th className={`${layoutKey==="labor"?(i===0?"sticky name labor-sticky-kind ":i===1?"sticky name labor-sticky-person ":""):i===0?"sticky name timeline-sticky-first ":""}resizable-head`} key={i}>
                {h}
                <button type="button" className="table-resize-handle" aria-label={`${i+1}번째 열 너비 조정`} onPointerDown={event=>resize(i,event)} onDoubleClick={()=>setWidths(defaults)} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
        {foot && (
          <tfoot>
            <tr>{foot}</tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
