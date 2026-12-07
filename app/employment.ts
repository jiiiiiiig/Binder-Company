export const EMPLOYMENT_DEPARTURE_VERSION = 2;

type EmploymentEmployee = {
  joined: string;
  left: string | null;
  salaries: Record<string, number>;
};

type EmploymentData<T extends EmploymentEmployee> = {
  employees: T[];
  settings?: Record<string, unknown> & {employmentDepartureVersion?: number};
};

export function shiftMonth(value:string,amount:number){
  const [year,month]=value.split("-").map(Number),index=year*12+(month-1)+amount;
  return `${Math.floor(index/12)}-${String((index%12+12)%12+1).padStart(2,"0")}`;
}

function employmentMonths(start:string,end:string){
  const [startYear,startMonth]=start.split("-").map(Number),[endYear,endMonth]=end.split("-").map(Number);
  const count=Math.max(0,(endYear-startYear)*12+endMonth-startMonth+1);
  return Array.from({length:count},(_,index)=>shiftMonth(start,index));
}

export function isActiveEmploymentMonth(employee:Pick<EmploymentEmployee,"joined"|"left">,month:string){
  return month>=employee.joined&&(!employee.left||month<employee.left);
}

export function needsEmploymentDepartureMigration(value:{settings?:{employmentDepartureVersion?:number}}|null|undefined){
  return (value?.settings?.employmentDepartureVersion||0)<EMPLOYMENT_DEPARTURE_VERSION;
}

export function migrateEmploymentDepartureMonths<T extends EmploymentEmployee,D extends EmploymentData<T>>(value:D){
  if(!needsEmploymentDepartureMigration(value))return {data:value,migratedCount:0};
  let migratedCount=0;
  const employees=value.employees.map(employee=>{
    if(!employee.left)return employee;
    migratedCount+=1;
    const left=shiftMonth(employee.left,1),salaries={...employee.salaries};
    let previous:number|undefined;
    for(const month of employmentMonths(employee.joined,shiftMonth(left,-1))){
      if(salaries[month]!=null)previous=salaries[month];
      else if(previous!=null)salaries[month]=previous;
    }
    return {...employee,left,salaries};
  });
  return {
    data:{...value,employees,settings:{...value.settings,employmentDepartureVersion:EMPLOYMENT_DEPARTURE_VERSION}},
    migratedCount,
  };
}
