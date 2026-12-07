/** HR records are append-only versioned; a slow refresh must not replace a newer save. */
export function newestVersions<T extends {version:number}>(previous:T[],incoming:T[],key:(row:T)=>string):T[]{
 const rows=new Map(previous.map(row=>[key(row),row]));
 for(const row of incoming){const old=rows.get(key(row));if(!old||row.version>=old.version)rows.set(key(row),row);}
 return [...rows.values()];
}
