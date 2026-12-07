-- Remember explicitly approved non-employee settlement rows as well as employee links.
-- Existing documents, employee data, name links and access rules are not rewritten.
begin;
create or replace function public.binder_remember_insurance_names(p_name_choices jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare choice jsonb; name_key text; used_keys text[]:='{}'; expected_id text;
 old public.hr_insurance_name_links; saved public.hr_insurance_name_links;
begin
 if auth.uid() is null or not public.binder_has_role(array['admin','editor']) then
  raise exception '직원 연결 저장 권한이 없습니다.' using errcode='42501'; end if;
 if p_name_choices is null or jsonb_typeof(p_name_choices)<>'array'
  or jsonb_array_length(p_name_choices)>2000 or octet_length(p_name_choices::text)>1000000 then
  raise exception '직원 연결 정보를 확인해주세요.'; end if;
 for choice in select value from jsonb_array_elements(p_name_choices)
  order by public.binder_insurance_name_key(value->>'documentName') loop
  if jsonb_typeof(choice) is distinct from 'object'
   or jsonb_typeof(choice->'documentName') is distinct from 'string'
   or length(choice->>'documentName') not between 1 and 128
   or jsonb_typeof(choice->'employeeId') is distinct from 'string'
   or not(choice ? 'expectedEmployeeId')
   or jsonb_typeof(choice->'expectedEmployeeId') not in ('string','null')
   or (select count(*) from jsonb_object_keys(choice))<>3 then
   raise exception '직원 연결 항목을 확인해주세요.'; end if;
  name_key:=public.binder_insurance_name_key(choice->>'documentName');
  expected_id:=choice->>'expectedEmployeeId';
  if name_key='' or name_key=any(used_keys) or (
   choice->>'employeeId'<>'excluded' and not exists(
    select 1 from public.app_state s,jsonb_array_elements(s.payload->'employees') e
    where s.id=1 and e->>'id'=choice->>'employeeId'
   )
  ) then raise exception '문서 이름 또는 직원 연결이 올바르지 않습니다.'; end if;
  used_keys:=array_append(used_keys,name_key);
  perform pg_advisory_xact_lock(hashtextextended('binder-insurance-name:'||name_key,0));
  select * into old from public.hr_insurance_name_links where document_key=name_key for update;
  if old.employee_id=choice->>'employeeId' then continue; end if;
  if old.employee_id is distinct from expected_id then
   raise exception '다른 사용자가 직원 연결을 먼저 변경했습니다. 다시 확인해주세요.' using errcode='40001'; end if;
  insert into public.hr_insurance_name_links(document_key,document_name,employee_id,updated_by)
   values(name_key,choice->>'documentName',choice->>'employeeId',auth.uid())
   on conflict(document_key) do update set document_name=excluded.document_name,employee_id=excluded.employee_id,
    updated_at=now(),updated_by=auth.uid() returning * into saved;
  insert into public.hr_audit(actor_id,actor_email,action,target,before_value,after_value)
   values(auth.uid(),lower(auth.jwt()->>'email'),'insurance.name_link',name_key,
    case when old.document_key is null then null else to_jsonb(old) end,to_jsonb(saved));
 end loop;
end; $$;
-- CREATE OR REPLACE retains the existing private HR operator grants.
commit;
