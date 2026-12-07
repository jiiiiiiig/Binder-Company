import { supabase } from '../supabase';
import { refreshVersionedRows } from './incremental-rows';
import { validateNotice,type InsuranceNotice } from './insurance.ts';
import type { InsuranceNameChoice,InsuranceNameLink } from './name-links';
import { HrReadError } from './read-error';

type InsuranceDocumentRow={id:string;version:number;month:string;insurance_type:InsuranceNotice['type'];source_hash:string;entries:InsuranceNotice['entries'];created_at:string};
export function mapNotice(row:InsuranceDocumentRow):InsuranceNotice{
  const notice:InsuranceNotice={id:row.id,version:row.version,month:row.month,type:row.insurance_type,
    sourceHash:row.source_hash,entries:row.entries,uploadedAt:row.created_at};
  validateNotice(notice);return notice;
}
export async function loadInsurance(previous?:readonly InsuranceNotice[],signal?:AbortSignal):Promise<InsuranceNotice[]>{
  if(previous){
    const query=supabase.from('hr_insurance_documents').select('id,version').eq('is_current',true).order('month');
    const {data,error,status}=await (signal?query.abortSignal(signal):query);if(error)throw new HrReadError('보험자료 버전을 확인하지 못했습니다.',error.code,status);
    return refreshVersionedRows({previous,versions:data||[],key:row=>row.id,version:row=>row.version,signal,fetchRows:async ids=>{
      const query=supabase.from('hr_insurance_documents').select('id,month,insurance_type,version,source_hash,entries,created_at').in('id',ids).eq('is_current',true);
      const {data,error,status}=await (signal?query.abortSignal(signal):query);if(error)throw new HrReadError('변경된 보험자료를 확인하지 못했습니다.',error.code,status);return (data||[]).map(mapNotice);
    }});
  }
  const query=supabase.from('hr_insurance_documents').select('id,month,insurance_type,version,source_hash,entries,created_at').eq('is_current',true).order('month');
  const {data,error,status}=await (signal?query.abortSignal(signal):query);
  if(error)throw new HrReadError('보험자료를 불러오지 못했습니다.',error.code,status);
  return (data||[]).map(mapNotice);
}
export async function saveInsurance(notice:InsuranceNotice,expectedVersion:number,nameChoices:InsuranceNameChoice[]=[]):Promise<InsuranceNotice>{
  validateNotice(notice);
  const {data,error}=await supabase.rpc('binder_save_insurance_with_names',{p_month:notice.month,p_type:notice.type,p_hash:notice.sourceHash,p_entries:notice.entries,p_expected_version:expectedVersion,p_name_choices:nameChoices});
  if(error)throw new Error((error.code==='40001'||error.code==='PT409')?'다른 사용자가 같은 자료를 먼저 저장했습니다. 새로 불러온 자료와 다시 비교해주세요.':`저장 실패: ${error.message}`);
  return mapNotice(data);
}

export async function loadInsuranceNameLinks(signal?:AbortSignal):Promise<InsuranceNameLink[]>{
 const query=supabase.from('hr_insurance_name_links').select('document_name,employee_id');
 const {data,error,status}=await (signal?query.abortSignal(signal):query);
 if(error)throw new HrReadError('보험 직원 연결을 불러오지 못했습니다.',error.code,status);
 return (data||[]).map(row=>({documentName:row.document_name,employeeId:row.employee_id}));
}
export async function rememberInsuranceNameLinks(choices:InsuranceNameChoice[]):Promise<void>{
 if(!choices.length)return;
 const {error}=await supabase.rpc('binder_remember_insurance_names',{p_name_choices:choices});
 if(error)throw new Error((error.code==='40001'||error.code==='PT409')?'다른 사용자가 직원 연결을 먼저 변경했습니다. 최신 연결로 다시 확인해주세요.':`직원 연결 저장 실패: ${error.message}`);
}
