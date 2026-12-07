type ProjectOrderItem={status:string;managementNo?:string};
const rank:Record<string,number>={"참여중":0,"지원중":1,"탈락":2,"수행완료":3};

/** Display order only. Never mutate stored records or reorder calculation inputs. */
export function sortProjects<T extends ProjectOrderItem>(projects:readonly T[]):T[]{
 return projects.map((project,index)=>({project,index})).sort((a,b)=>{
  const order=(rank[a.project.status]??2)-(rank[b.project.status]??2);
  if(order)return order;
  if(a.project.status===b.project.status&&["참여중","수행완료"].includes(a.project.status)){
   const number=(a.project.managementNo||'').localeCompare(b.project.managementNo||'');
   if(number)return number;
  }
  return a.index-b.index;
 }).map(({project})=>project);
}
