"use client";
import {useState} from 'react';
import {notificationCategories,notificationCategory,visibleNotifications,type AppNotification,type NotificationCategory,type NotificationView} from './model';

export default function NotificationList({items,view,onViewChange,onComplete,formatTime}:{items:AppNotification[];view:NotificationView;onViewChange:(view:NotificationView)=>void;onComplete:(id:string)=>void;formatTime:(value:string)=>string}){
 const [category,setCategory]=useState<NotificationCategory|'전체'>('전체');
 const displayed=visibleNotifications(items,view,category);
 return <>
  <div className="notification-categories" role="group" aria-label="알림 종류">
   {(['전체',...notificationCategories] as const).map(name=><button type="button" key={name} aria-pressed={category===name} onClick={()=>setCategory(name)}>{name}<span>{visibleNotifications(items,view,name).length}</span></button>)}
  </div>
  <div className="notification-tabs" role="group" aria-label="알림 상태">
   {([['active','진행 중'],['completed','완료'],['all','전체 기록']] as const).map(([value,label])=><button type="button" key={value} className={view===value?'active':''} aria-pressed={view===value} onClick={()=>onViewChange(value)}>{label}</button>)}
  </div>
  <div className="activity-list notification-list">
   {!displayed.length?<p className="notification-empty" role="status">{view==='completed'?'완료한 알림이 없습니다.':'현재 확인할 알림이 없습니다.'}</p>:displayed.map(item=><article className={`notification-item ${item.completedAt?'is-complete':''}`} key={item.id}>
    <span className={`notification-dot ${item.level==='일정'?'schedule':''}`} aria-hidden="true"/>
    <div><div className="notification-title"><span className="notification-category">{notificationCategory(item)}</span><strong>{item.title}</strong>{!item.readAt&&!item.completedAt&&<em>안 읽음</em>}</div><p>{item.detail}</p><time dateTime={item.createdAt}>{formatTime(item.createdAt)}{item.completedAt&&` · ${formatTime(item.completedAt)} 완료`}</time></div>
    {!item.completedAt&&<button type="button" className="complete-notification" onClick={()=>onComplete(item.id)}>완료</button>}
   </article>)}
  </div>
 </>;
}
