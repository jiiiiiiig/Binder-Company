export type AppNotification={id:string;createdAt:string;title:string;detail:string;level:"주의"|"일정"|"업데이트";projectId?:string;readAt?:string;completedAt?:string};
export type NotificationView='active'|'completed'|'all';
export const notificationCategories=['과제','증빙','참여율','기타'] as const;
export type NotificationCategory=typeof notificationCategories[number];
export const isUpdateNotification=(item:AppNotification)=>item.level==='업데이트'||item.id.startsWith('release:');
export function notificationCategory(item:AppNotification):NotificationCategory{
 if(item.id.startsWith('evidence:'))return '증빙';
 if(item.id.startsWith('deadline:'))return '과제';
 if(item.id.startsWith('over-rate:'))return '참여율';
 return '기타';
}
export function visibleNotifications(items:readonly AppNotification[],view:NotificationView,category:NotificationCategory|'전체'='전체'){
 return items.filter(item=>!isUpdateNotification(item)&&(category==='전체'||notificationCategory(item)===category)&&(view==='all'||(view==='completed'?!!item.completedAt:!item.completedAt)));
}
export const unreadNotificationCount=(items:readonly AppNotification[])=>items.filter(item=>!isUpdateNotification(item)&&!item.readAt&&!item.completedAt).length;
