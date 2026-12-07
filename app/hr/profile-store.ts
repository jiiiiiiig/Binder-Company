import {supabase} from '../supabase';
import {validateProfile,type EmployeeHrProfile} from './payroll';
import {refreshVersionedRows} from './incremental-rows';
import {HrReadError} from './read-error';
type ProfileRow={employee_id:string;version:number;profile:Omit<EmployeeHrProfile,'employeeId'|'version'>};
function mapProfile(row:ProfileRow):EmployeeHrProfile{
 const value={...row.profile,employeeId:row.employee_id,version:row.version};validateProfile(value);return value;
}
export async function loadProfiles(previous?:readonly EmployeeHrProfile[],signal?:AbortSignal):Promise<EmployeeHrProfile[]>{
 if(previous){
  const query=supabase.from('hr_employee_profiles').select('employee_id,version');const {data,error,status}=await (signal?query.abortSignal(signal):query);if(error)throw new HrReadError('급여 설정 버전을 확인하지 못했습니다.',error.code,status);
  return refreshVersionedRows({previous,versions:(data||[]).map(row=>({id:row.employee_id,version:row.version})),key:row=>row.employeeId,version:row=>row.version,signal,fetchRows:async ids=>{
   const query=supabase.from('hr_employee_profiles').select('employee_id,version,profile').in('employee_id',ids);const {data,error,status}=await (signal?query.abortSignal(signal):query);if(error)throw new HrReadError('변경된 급여 설정을 확인하지 못했습니다.',error.code,status);return (data||[]).map(mapProfile);
  }});
 }
 const query=supabase.from('hr_employee_profiles').select('employee_id,version,profile');
 const {data,error,status}=await (signal?query.abortSignal(signal):query);
 if(error)throw new HrReadError('급여 설정을 불러오지 못했습니다.',error.code,status);
 return (data||[]).map(mapProfile);
}
export async function saveProfile(profile:EmployeeHrProfile){
 validateProfile(profile);
 const {data,error}=await supabase.rpc('binder_save_hr_profile',{p_employee_id:profile.employeeId,p_expected_version:profile.version,p_profile:{hireDate:profile.hireDate||null,lastWorkingDate:profile.lastWorkingDate||null,effective:profile.effective}});
 if(error)throw new Error((error.code==='40001'||error.code==='PT409')?'다른 사용자가 먼저 저장했습니다. 화면을 다시 열어 최신 설정과 비교해주세요.':error.message);
 return mapProfile(data);
}
