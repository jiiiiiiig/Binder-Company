-- Additive finance module only. Never read/write the HR/app_state membership or payload.
begin;
create table public.finance_members (
 email text primary key check(email=lower(trim(email)) and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
 role text not null check(role in ('editor','viewer')), active boolean not null default true,
 version integer not null default 1 check(version>0), updated_at timestamptz not null default now(),
 updated_by uuid not null references auth.users(id)
);
create table public.finance_state (
 id integer primary key check(id=1), payload jsonb not null,
 revision integer not null check(revision>0), updated_at timestamptz not null default now(),
 updated_by uuid not null references auth.users(id)
);
create table public.finance_audit (
 id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
 actor_id uuid not null references auth.users(id), actor_email text not null,
 action text not null, target text not null, before_value jsonb, after_value jsonb
);
create table public.finance_attachments (
 id uuid primary key default gen_random_uuid(), entity_type text not null check(entity_type in ('contract','invoice','bankTransaction','bankAccount')),
 entity_id text not null check(length(entity_id) between 1 and 128), document_type text not null check(length(document_type) between 1 and 64),
 path text not null unique, file_name text not null check(length(file_name) between 1 and 240),
 mime_type text not null, size bigint not null check(size between 1 and 20971520), checksum text not null check(checksum ~ '^[0-9a-f]{64}$'),
 version integer not null check(version>0), revision integer not null default 1 check(revision>0),
 status text not null default 'pending' check(status in ('pending','active','trashed')),
 previous_attachment_id uuid references public.finance_attachments(id),
 created_at timestamptz not null default now(), created_by uuid not null references auth.users(id),
 deleted_at timestamptz, updated_at timestamptz not null default now()
);
create index finance_attachments_entity_idx on public.finance_attachments(entity_type,entity_id);
create index finance_audit_created_idx on public.finance_audit(created_at desc);

-- Server-confirmed email, not user-editable metadata. Email changes invalidate stale sessions.
create function public.binder_finance_email() returns text language sql stable security definer set search_path='' as $$
 select lower(u.email) from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null
  and lower(u.email)=lower(auth.jwt()->>'email')
$$;
create function public.binder_finance_role() returns text language sql stable security definer set search_path='' as $$
 select case when public.binder_finance_email()='owner@example.invalid' then 'owner'
  else (select m.role from public.finance_members m where m.email=public.binder_finance_email() and m.active) end
$$;
create function public.binder_finance_can_edit() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(public.binder_finance_role() in ('owner','editor'),false)
$$;
alter table public.finance_members enable row level security;
alter table public.finance_state enable row level security;
alter table public.finance_audit enable row level security;
alter table public.finance_attachments enable row level security;
revoke all on public.finance_members,public.finance_state,public.finance_audit,public.finance_attachments from public,anon,authenticated;
grant select on public.finance_members,public.finance_state,public.finance_audit,public.finance_attachments to authenticated;
create policy finance_members_owner_read on public.finance_members for select to authenticated using(public.binder_finance_role()='owner');
create policy finance_state_member_read on public.finance_state for select to authenticated using(public.binder_finance_role() is not null);
create policy finance_audit_operator_read on public.finance_audit for select to authenticated using(public.binder_finance_can_edit());
create policy finance_attachment_member_read on public.finance_attachments for select to authenticated
 using(public.binder_finance_role() is not null and (status='active' or public.binder_finance_can_edit()));

create function public.binder_finance_attachment_json(a public.finance_attachments) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_strip_nulls(jsonb_build_object('id',a.id,'entityType',a.entity_type,'entityId',a.entity_id,'documentType',a.document_type,
 'path',a.path,'fileName',a.file_name,'mimeType',a.mime_type,'size',a.size,'checksum',a.checksum,'version',a.version,
 'revision',a.revision,'status',a.status,'createdAt',a.created_at,'createdBy',a.created_by,'deletedAt',a.deleted_at,'previousAttachmentId',a.previous_attachment_id))
$$;
create function public.binder_finance_snapshot() returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.finance_state; r text; p jsonb; files jsonb;
begin
 r:=public.binder_finance_role(); if r is null then raise exception '매출·매입 접근 권한이 없습니다.' using errcode='42501'; end if;
 select * into s from public.finance_state where id=1;
 p:=coalesce(s.payload,'{"schemaVersion":1,"contracts":[],"invoices":[],"bankAccounts":[],"bankTransactions":[],"allocations":[],"creditOffsets":[],"attachments":[]}'::jsonb);
 if not(p?'creditOffsets') then p:=jsonb_set(p,'{creditOffsets}','[]'::jsonb); end if;
 select coalesce(jsonb_agg(case when r='viewer' and not exists(select 1 from public.finance_attachments previous where previous.id=a.previous_attachment_id and previous.status='active') then public.binder_finance_attachment_json(a)-'previousAttachmentId' else public.binder_finance_attachment_json(a) end order by a.created_at,a.id),'[]'::jsonb) into files
  from public.finance_attachments a where a.status='active' or r in ('owner','editor');
 return jsonb_build_object('data',jsonb_set(p,'{attachments}',files),'revision',coalesce(s.revision,0),'role',r,'updatedAt',s.updated_at);
end; $$;

-- Validation is independent of the browser. Attachments are always server-owned metadata.
create function public.binder_finance_validate(p jsonb) returns void language plpgsql set search_path='' as $$
declare k text; row_value jsonb; value_number numeric; inv jsonb; tx jsonb; parent jsonb; scheduled jsonb; exposure numeric;
begin
 if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>10485760 or p->>'schemaVersion' is distinct from '1'
 or exists(select 1 from jsonb_object_keys(p) x where x not in ('schemaVersion','contracts','invoices','bankAccounts','bankTransactions','allocations','creditOffsets','attachments'))
 then raise exception '매출·매입 자료 형식을 확인해주세요.' using errcode='22023'; end if;
 if not(p?'creditOffsets') then p:=jsonb_set(p,'{creditOffsets}','[]'::jsonb); end if;
 foreach k in array array['contracts','invoices','bankAccounts','bankTransactions','allocations','creditOffsets'] loop
  if jsonb_typeof(p->k) is distinct from 'array' or jsonb_array_length(p->k)>50000 then raise exception '자료 목록을 확인해주세요.' using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(p->k) e where jsonb_typeof(e)<>'object' or jsonb_typeof(e->'id') is distinct from 'string' or length(trim(coalesce(e->>'id',''))) not between 1 and 128)
  or (select count(*) from jsonb_array_elements(p->k))<>(select count(distinct e->>'id') from jsonb_array_elements(p->k) e)
  then raise exception '자료 ID가 없거나 중복되었습니다.' using errcode='22023'; end if;
 end loop;
 for row_value in select jsonb_path_query(p,'$.** ? (@.type() == "number")') loop
  value_number:=row_value::numeric;
  if value_number<>trunc(value_number) or abs(value_number)>9007199254740991 then raise exception '금액은 안전한 원 단위 정수여야 합니다.' using errcode='22023'; end if;
 end loop;
 for row_value in select * from jsonb_array_elements(p->'contracts') loop
  if coalesce(row_value->>'direction','') not in ('sale','purchase') or coalesce(row_value->>'status','') not in ('active','completed','canceled')
  or length(trim(coalesce(row_value->>'name','')))=0 or length(trim(coalesce(row_value->>'counterparty','')))=0
  or jsonb_typeof(row_value->'totalAmount') is distinct from 'number' or (row_value->>'totalAmount')::numeric<0
  or jsonb_typeof(row_value->'requiredDocuments') is distinct from 'array' then raise exception '계약 정보를 확인해주세요.' using errcode='22023'; end if;
  foreach k in array array['startDate','endDate','expectedDate'] loop
   if (k='startDate' or row_value?k) and (coalesce(row_value->>k,'')!~'^(19|20|21)[0-9]{2}-[0-9]{2}-[0-9]{2}$' or to_char((row_value->>k)::date,'YYYY-MM-DD') is distinct from row_value->>k) then raise exception '계약 날짜를 확인해주세요.' using errcode='22023'; end if;
  end loop;
  if row_value->>'endDate'<row_value->>'startDate' then raise exception '계약 종료일을 확인해주세요.' using errcode='22023'; end if;
  if row_value?'recurrence' then
   if jsonb_typeof(row_value->'recurrence') is distinct from 'object'
   or jsonb_typeof(row_value->'recurrence'->'intervalMonths') is distinct from 'number' or (row_value->'recurrence'->>'intervalMonths')::numeric not between 1 and 120
   or jsonb_typeof(row_value->'recurrence'->'dayOfMonth') is distinct from 'number' or (row_value->'recurrence'->>'dayOfMonth')::numeric not between 1 and 31
   or jsonb_typeof(row_value->'recurrence'->'amount') is distinct from 'number' or (row_value->'recurrence'->>'amount')::numeric<0 then raise exception '반복 계약의 주기·날짜·금액을 확인해주세요.' using errcode='22023'; end if;
  end if;
  if row_value?'schedule' then
   if jsonb_typeof(row_value->'schedule') is distinct from 'array' then raise exception '예정 청구 목록을 확인해주세요.' using errcode='22023'; end if;
   if row_value?'recurrence' and jsonb_array_length(row_value->'schedule')>0 then raise exception '반복 청구와 개별 예정 청구는 동시에 사용할 수 없습니다.' using errcode='22023'; end if;
   for scheduled in select * from jsonb_array_elements(row_value->'schedule') loop
    if jsonb_typeof(scheduled) is distinct from 'object' or jsonb_typeof(scheduled->'id') is distinct from 'string' or length(trim(coalesce(scheduled->>'id','')))=0
    or jsonb_typeof(scheduled->'amount') is distinct from 'number' or (scheduled->>'amount')::numeric<0
    or coalesce(scheduled->>'dueDate','')!~'^(19|20|21)[0-9]{2}-[0-9]{2}-[0-9]{2}$' or to_char((scheduled->>'dueDate')::date,'YYYY-MM-DD') is distinct from scheduled->>'dueDate' then raise exception '예정 청구의 ID·금액·날짜를 확인해주세요.' using errcode='22023'; end if;
   end loop;
   if exists(select 1 from jsonb_array_elements(row_value->'schedule') s group by s->>'id' having count(*)>1) then raise exception '예정 청구 ID가 중복되었습니다.' using errcode='22023'; end if;
  end if;
 end loop;
 for row_value in select * from jsonb_array_elements(p->'bankAccounts') loop
  if jsonb_typeof(row_value->'accountNumber') is distinct from 'string' or coalesce(row_value->>'accountNumber','')!~'^[0-9]{1,30}$' or jsonb_typeof(row_value->'active') is distinct from 'boolean'
  or length(trim(coalesce(row_value->>'name','')))=0 or length(trim(coalesce(row_value->>'bankName','')))=0 then raise exception '계좌 정보를 확인해주세요.' using errcode='22023'; end if;
 end loop;
 for inv in select * from jsonb_array_elements(p->'invoices') loop
  if coalesce(inv->>'direction','') not in ('sale','purchase') or coalesce(inv->>'kind','') not in ('invoice','credit') or coalesce(inv->>'status','') not in ('issued','canceled')
  or jsonb_typeof(inv->'supplyAmount') is distinct from 'number' or jsonb_typeof(inv->'vatAmount') is distinct from 'number' or jsonb_typeof(inv->'totalAmount') is distinct from 'number'
  or (inv->>'kind'='invoice' and ((inv->>'supplyAmount')::numeric<0 or (inv->>'vatAmount')::numeric<0 or (inv->>'totalAmount')::numeric<0))
  or (inv->>'kind'='credit' and ((inv->>'supplyAmount')::numeric>0 or (inv->>'vatAmount')::numeric>0 or (inv->>'totalAmount')::numeric>=0))
  or (inv->>'totalAmount')::numeric<>(inv->>'supplyAmount')::numeric+(inv->>'vatAmount')::numeric
  then raise exception '계산서 금액·구분을 확인해주세요.' using errcode='22023'; end if;
  if length(trim(coalesce(inv->>'counterparty','')))=0 or length(trim(coalesce(inv->>'itemName','')))=0 then raise exception '계산서 내용을 확인해주세요.' using errcode='22023'; end if;
  foreach k in array array['issueDate','dueDate'] loop
   if (k='issueDate' or inv?k) and (coalesce(inv->>k,'')!~'^(19|20|21)[0-9]{2}-[0-9]{2}-[0-9]{2}$' or to_char((inv->>k)::date,'YYYY-MM-DD') is distinct from inv->>k) then raise exception '계산서 날짜를 확인해주세요.' using errcode='22023'; end if;
  end loop;
  if nullif(inv->>'contractId','') is not null and not exists(select 1 from jsonb_array_elements(p->'contracts') c where c->>'id'=inv->>'contractId' and c->>'direction'=inv->>'direction') then raise exception '계약 연결을 확인해주세요.' using errcode='22023'; end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p->'invoices') i where i?'approvalNumber' and length(regexp_replace(normalize(coalesce(i->>'approvalNumber',''),NFKC),'[[:space:]-]','','g'))=0)
 or exists(select 1 from jsonb_array_elements(p->'invoices') i where i?'approvalNumber' group by upper(regexp_replace(normalize(i->>'approvalNumber',NFKC),'[[:space:]-]','','g')) having count(*)>1)
 then raise exception '계산서 승인번호가 비었거나 중복되었습니다.' using errcode='22023'; end if;
 foreach k in array array['invoices','bankTransactions'] loop
  if exists(select 1 from jsonb_array_elements(p->k) e where e?'source' and (jsonb_typeof(e->'source') is distinct from 'object' or length(trim(coalesce(e->'source'->>'fingerprint','')))=0))
  or exists(select 1 from jsonb_array_elements(p->k) e where e?'source' group by trim(e->'source'->>'fingerprint') having count(*)>1)
  then raise exception '가져온 원본 행이 없거나 중복되었습니다.' using errcode='22023'; end if;
 end loop;
 for tx in select * from jsonb_array_elements(p->'bankTransactions') loop
  if jsonb_typeof(tx->'amount') is distinct from 'number' or (tx->>'amount')::numeric=0
  or not exists(select 1 from jsonb_array_elements(p->'bankAccounts') a where a->>'id'=tx->>'bankAccountId') then raise exception '거래 금액·계좌를 확인해주세요.' using errcode='22023'; end if;
  if coalesce(tx->>'date','')!~'^(19|20|21)[0-9]{2}-[0-9]{2}-[0-9]{2}$' or to_char((tx->>'date')::date,'YYYY-MM-DD') is distinct from tx->>'date' then raise exception '거래 날짜를 확인해주세요.' using errcode='22023'; end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p->'bankTransactions') t where t?'bankReference' group by t->>'bankAccountId',trim(t->>'bankReference') having count(*)>1)
 or exists(select 1 from jsonb_array_elements(p->'allocations') a group by a->>'invoiceId',a->>'bankTransactionId' having count(*)>1)
 then raise exception '은행 거래 또는 배분이 중복되었습니다.' using errcode='22023'; end if;
 for row_value in select * from jsonb_array_elements(p->'allocations') loop
  select e into inv from jsonb_array_elements(p->'invoices') e where e->>'id'=row_value->>'invoiceId';
  select e into tx from jsonb_array_elements(p->'bankTransactions') e where e->>'id'=row_value->>'bankTransactionId';
  if inv is null or tx is null or inv->>'status'='canceled' or jsonb_typeof(row_value->'amount') is distinct from 'number' or (row_value->>'amount')::numeric<=0
  or ((tx->>'amount')::numeric>0) is distinct from ((inv->>'direction'='sale')<>(inv->>'kind'='credit')) then raise exception '입출금 연결을 확인해주세요.' using errcode='22023'; end if;
 end loop;
 for row_value in select * from jsonb_array_elements(p->'creditOffsets') loop
  select e into inv from jsonb_array_elements(p->'invoices') e where e->>'id'=row_value->>'invoiceId';
  select e into parent from jsonb_array_elements(p->'invoices') e where e->>'id'=row_value->>'creditInvoiceId';
  if jsonb_typeof(row_value->'invoiceId') is distinct from 'string' or jsonb_typeof(row_value->'creditInvoiceId') is distinct from 'string'
  or inv is null or parent is null or inv->>'kind'<>'invoice' or parent->>'kind'<>'credit' or (inv->>'totalAmount')::numeric<=0 or (parent->>'totalAmount')::numeric>=0
  or inv->>'status'='canceled' or parent->>'status'='canceled' or inv->>'direction' is distinct from parent->>'direction'
  or lower(regexp_replace(normalize(inv->>'counterparty',NFKC),'[[:space:]'||chr(65279)||']','','g')) is distinct from lower(regexp_replace(normalize(parent->>'counterparty',NFKC),'[[:space:]'||chr(65279)||']','','g'))
  or jsonb_typeof(row_value->'amount') is distinct from 'number' or (row_value->>'amount')::numeric<=0
  then raise exception '감액 상계의 원계산서·감액계산서·거래처·금액을 확인해주세요.' using errcode='22023'; end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p->'creditOffsets') o group by o->>'invoiceId',o->>'creditInvoiceId' having count(*)>1) then raise exception '동일한 원계산서·감액계산서의 상계는 한 행으로 합쳐주세요.' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(p->'invoices') i where (select coalesce(sum((a->>'amount')::numeric),0) from jsonb_array_elements(p->'allocations') a where a->>'invoiceId'=i->>'id')+(select coalesce(sum((o->>'amount')::numeric),0) from jsonb_array_elements(p->'creditOffsets') o where o->>'invoiceId'=i->>'id' or o->>'creditInvoiceId'=i->>'id')>abs((i->>'totalAmount')::numeric))
 or exists(select 1 from jsonb_array_elements(p->'bankTransactions') t where (select coalesce(sum((a->>'amount')::numeric),0) from jsonb_array_elements(p->'allocations') a where a->>'bankTransactionId'=t->>'id')>abs((t->>'amount')::numeric))
 then raise exception '배분·상계 합계가 계산서 또는 거래 금액을 초과했습니다.' using errcode='22023'; end if;
 -- Conservative numeric aggregate bounds keep every rendered year/month/net sum
 -- within JavaScript's exact integer range, even when each individual value fits.
 if (select coalesce(sum(abs((i->>'totalAmount')::numeric)),0) from jsonb_array_elements(p->'invoices') i)>9007199254740991
 or (select coalesce(sum(abs((t->>'amount')::numeric)),0) from jsonb_array_elements(p->'bankTransactions') t)>9007199254740991
 or (select coalesce(sum(abs((c->>'totalAmount')::numeric)),0) from jsonb_array_elements(p->'contracts') c)>9007199254740991
 then raise exception '금액의 전체 합계가 안전한 정수 범위를 벗어났습니다.' using errcode='22023'; end if;
 select coalesce(sum(abs((i->>'totalAmount')::numeric)*case when i->>'kind'='credit' then 2 else 1 end),0) into exposure from jsonb_array_elements(p->'invoices') i where i->>'status'='issued';
 exposure:=exposure+(select coalesce(sum(case when c?'recurrence' then (c->'recurrence'->>'amount')::numeric*ceil(12/(c->'recurrence'->>'intervalMonths')::numeric)
   when c?'schedule' and jsonb_array_length(c->'schedule')>0 then (select coalesce(sum((s->>'amount')::numeric),0) from jsonb_array_elements(c->'schedule') s)
   when c?'expectedDate' then (c->>'totalAmount')::numeric else 0 end),0) from jsonb_array_elements(p->'contracts') c where c->>'status'='active');
 if exposure>9007199254740991 then raise exception '연간 예상 금액의 합계가 안전한 정수 범위를 벗어났습니다.' using errcode='22023'; end if;
end; $$;
create function public.binder_finance_save(p_payload jsonb,p_expected_revision integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare old public.finance_state; saved public.finance_state; p jsonb;
begin
 if not public.binder_finance_can_edit() then raise exception '수정 권한이 없습니다.' using errcode='42501'; end if;
 if p_expected_revision is null or p_expected_revision<0 then raise exception '저장 버전을 확인해주세요.' using errcode='22023'; end if;
 p:=jsonb_set(p_payload,'{attachments}','[]'::jsonb);
 if not(p?'creditOffsets') then p:=jsonb_set(p,'{creditOffsets}','[]'::jsonb); end if;
 perform public.binder_finance_validate(p);
 perform pg_advisory_xact_lock(hashtextextended('binder-finance-state',0));
 select * into old from public.finance_state where id=1 for update;
 if coalesce(old.revision,0)<>p_expected_revision then raise exception '다른 사용자가 먼저 저장했습니다. 최신 자료를 다시 불러와주세요.' using errcode='40001'; end if;
 -- References used by existing attachments cannot be removed silently.
 if exists(select 1 from public.finance_attachments a where a.status='active' and not exists(select 1 from jsonb_array_elements(p->case a.entity_type when 'contract' then 'contracts' when 'invoice' then 'invoices' when 'bankTransaction' then 'bankTransactions' else 'bankAccounts' end) e where e->>'id'=a.entity_id)) then raise exception '첨부가 있는 자료는 먼저 첨부를 휴지통으로 옮겨주세요.' using errcode='22023'; end if;
 insert into public.finance_state(id,payload,revision,updated_by) values(1,p,p_expected_revision+1,auth.uid())
 on conflict(id) do update set payload=excluded.payload,revision=excluded.revision,updated_at=now(),updated_by=auth.uid() returning * into saved;
 insert into public.finance_audit(actor_id,actor_email,action,target,before_value,after_value) values(auth.uid(),public.binder_finance_email(),'state.save','1',to_jsonb(old),to_jsonb(saved));
 return public.binder_finance_snapshot();
end; $$;

create function public.binder_finance_member(p_email text,p_role text,p_active boolean,p_expected_version integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare old public.finance_members; saved public.finance_members; v_email text:=lower(trim(p_email));
begin
 if public.binder_finance_role() is distinct from 'owner' then raise exception '관리자만 권한을 설정할 수 있습니다.' using errcode='42501'; end if;
 if v_email is null or v_email='owner@example.invalid' or v_email!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(v_email)>254 or coalesce(p_role,'') not in ('editor','viewer') or p_active is null or p_expected_version is null or p_expected_version<0 then raise exception '권한 설정을 확인해주세요.' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('binder-finance-member:'||v_email,0)); select * into old from public.finance_members m where m.email=v_email for update;
 if coalesce(old.version,0)<>p_expected_version then raise exception '권한이 먼저 변경되었습니다.' using errcode='40001'; end if;
 insert into public.finance_members(email,role,active,version,updated_by) values(v_email,p_role,p_active,p_expected_version+1,auth.uid())
 on conflict(email) do update set role=excluded.role,active=excluded.active,version=excluded.version,updated_at=now(),updated_by=auth.uid() returning * into saved;
 insert into public.finance_audit(actor_id,actor_email,action,target,before_value,after_value) values(auth.uid(),public.binder_finance_email(),'member.save',v_email,to_jsonb(old),to_jsonb(saved));return to_jsonb(saved);
end; $$;

create function public.binder_finance_prepare_upload(p_entity_type text,p_entity_id text,p_document_type text,p_file_name text,p_mime_type text,p_size bigint,p_checksum text,p_previous_id uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.finance_attachments; previous public.finance_attachments; p jsonb; ext text; used numeric; pending numeric; target uuid:=gen_random_uuid();
begin
 if not public.binder_finance_can_edit() then raise exception '첨부 등록 권한이 없습니다.' using errcode='42501'; end if;
 ext:=lower(substring(p_file_name from '\.([^.]+)$'));
 if p_size is null or p_size not between 1 and 20971520 or p_checksum is null or p_checksum!~'^[0-9a-f]{64}$'
 or p_file_name is null or length(p_file_name) not between 1 and 240 or p_file_name ~ '[/\\[:cntrl:]]'
 or p_document_type is null or length(p_document_type) not between 1 and 64
 or not ((ext='pdf' and p_mime_type='application/pdf') or (ext='xlsx' and p_mime_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') or (ext='xls' and p_mime_type='application/vnd.ms-excel') or (ext='docx' and p_mime_type='application/vnd.openxmlformats-officedocument.wordprocessingml.document') or (ext='png' and p_mime_type='image/png') or (ext in ('jpg','jpeg') and p_mime_type='image/jpeg'))
 then raise exception '첨부 형식·크기·해시를 확인해주세요. 파일은 20MiB 이하입니다.' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('binder-finance-state',0)); select payload into p from public.finance_state where id=1;
 if p_entity_type not in ('contract','invoice','bankTransaction','bankAccount') or not exists(select 1 from jsonb_array_elements(p->case p_entity_type when 'contract' then 'contracts' when 'invoice' then 'invoices' when 'bankTransaction' then 'bankTransactions' else 'bankAccounts' end) e where e->>'id'=p_entity_id) then raise exception '자료를 먼저 저장한 뒤 첨부해주세요.' using errcode='22023'; end if;
 if p_previous_id is not null then
  select * into previous from public.finance_attachments where id=p_previous_id for update;
  if previous.id is null or previous.entity_type<>p_entity_type or previous.entity_id<>p_entity_id or previous.document_type<>p_document_type or previous.status<>'active' then raise exception '교체할 첨부를 확인해주세요.' using errcode='22023'; end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('binder-finance-storage-cap',0));
 -- Count observed project bytes plus unfulfilled finance reservations. External uploads can race this guard.
 select coalesce(sum(case when metadata->>'size' ~ '^[0-9]+$' then (metadata->>'size')::numeric else 0 end),0) into used from storage.objects;
 select coalesce(sum(f.size),0) into pending from public.finance_attachments f where f.status='pending' and f.created_at>now()-interval '24 hours' and not exists(select 1 from storage.objects o where o.bucket_id='finance-evidence' and o.name=f.path);
 if used+pending+p_size>943718400 then raise exception '무료 저장공간 보호 한도에 도달했습니다. 저장공간을 확인해주세요.' using errcode='54000'; end if;
 insert into public.finance_attachments(id,entity_type,entity_id,document_type,path,file_name,mime_type,size,checksum,version,previous_attachment_id,created_by)
 values(target,p_entity_type,p_entity_id,p_document_type,'finance/'||target::text||'/'||gen_random_uuid()::text||'.'||ext,p_file_name,p_mime_type,p_size,p_checksum,coalesce(previous.version,0)+1,p_previous_id,auth.uid()) returning * into a;
 insert into public.finance_audit(actor_id,actor_email,action,target,before_value,after_value) values(auth.uid(),public.binder_finance_email(),'attachment.prepare',a.id::text,null,to_jsonb(a));return public.binder_finance_attachment_json(a);
end; $$;

create function public.binder_finance_upload_allowed(p_name text,p_metadata jsonb) returns boolean language sql stable security definer set search_path='' as $$
 select public.binder_finance_can_edit() and exists(select 1 from public.finance_attachments a where a.path=p_name and a.status='pending' and a.created_by=auth.uid() and a.created_at>now()-interval '24 hours'
 -- Storage first probes INSERT permission before bytes exist. That probe may carry
 -- only mimetype/contentLength (older versions can omit metadata). Finalize below
 -- independently requires the actual completed object's size and MIME exactly.
 and (p_metadata is null or jsonb_typeof(p_metadata)='object')
 and (not coalesce(p_metadata?'mimetype',false) or p_metadata->>'mimetype'=a.mime_type)
 and case when p_metadata?'size' then p_metadata->>'size' ~ '^[0-9]+$' and (p_metadata->>'size')::numeric=a.size
          when p_metadata?'contentLength' and p_metadata->'contentLength'<>'null'::jsonb then p_metadata->>'contentLength' ~ '^[0-9]+$' and (p_metadata->>'contentLength')::numeric=a.size
          else true end)
$$;
create function public.binder_finance_finalize_upload(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.finance_attachments; old public.finance_attachments; o jsonb; p jsonb;
begin
 if not public.binder_finance_can_edit() then raise exception '첨부 등록 권한이 없습니다.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('binder-finance-state',0)); select * into a from public.finance_attachments where id=p_id for update;old:=a;
 if a.id is null or a.created_by<>auth.uid() or a.status<>'pending' or a.created_at<now()-interval '24 hours' then raise exception '등록 대기 중인 본인 첨부만 완료할 수 있습니다.' using errcode='42501'; end if;
 select payload into p from public.finance_state where id=1;
 if not exists(select 1 from jsonb_array_elements(p->case a.entity_type when 'contract' then 'contracts' when 'invoice' then 'invoices' when 'bankTransaction' then 'bankTransactions' else 'bankAccounts' end) e where e->>'id'=a.entity_id) then raise exception '연결 자료가 삭제되어 첨부를 완료할 수 없습니다.' using errcode='22023'; end if;
 select metadata into o from storage.objects where bucket_id='finance-evidence' and name=a.path;
 if o is null or coalesce(o->>'size','')!~'^[0-9]+$' or (o->>'size')::numeric<>a.size or o->>'mimetype' is distinct from a.mime_type then raise exception '업로드 파일의 크기·형식이 일치하지 않습니다.' using errcode='22023'; end if;
 update public.finance_attachments set status='active',revision=revision+1,updated_at=now() where id=a.id returning * into a;
 insert into public.finance_audit(actor_id,actor_email,action,target,before_value,after_value) values(auth.uid(),public.binder_finance_email(),'attachment.finalize',a.id::text,to_jsonb(old),to_jsonb(a));return public.binder_finance_attachment_json(a);
end; $$;
create function public.binder_finance_attachment_status(p_id uuid,p_status text,p_expected_revision integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.finance_attachments; old public.finance_attachments; p jsonb;
begin
 if not public.binder_finance_can_edit() then raise exception '첨부 수정 권한이 없습니다.' using errcode='42501'; end if;
 if p_status is null or p_status not in ('active','trashed') then raise exception '첨부 상태를 확인해주세요.' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('binder-finance-state',0)); select * into a from public.finance_attachments where id=p_id for update;old:=a;
 if a.id is null then raise exception '첨부가 없습니다.' using errcode='22023'; end if;
 if p_expected_revision is null or a.revision<>p_expected_revision then raise exception '첨부가 먼저 변경되었습니다.' using errcode='40001'; end if;
 if p_status=a.status then return public.binder_finance_attachment_json(a); end if;
 if a.status='pending' then raise exception '업로드가 완료되지 않은 첨부는 활성화하거나 휴지통으로 옮길 수 없습니다.' using errcode='22023'; end if;
 if p_status='active' then
  select payload into p from public.finance_state where id=1;
  if a.status<>'trashed' or not exists(select 1 from storage.objects where bucket_id='finance-evidence' and name=a.path)
  or not exists(select 1 from jsonb_array_elements(p->case a.entity_type when 'contract' then 'contracts' when 'invoice' then 'invoices' when 'bankTransaction' then 'bankTransactions' else 'bankAccounts' end) e where e->>'id'=a.entity_id) then raise exception '원본 또는 연결 자료가 없어 복원할 수 없습니다.' using errcode='22023'; end if;
 end if;
 update public.finance_attachments set status=p_status,deleted_at=case when p_status='trashed' then now() else null end,revision=revision+1,updated_at=now() where id=a.id returning * into a;
 insert into public.finance_audit(actor_id,actor_email,action,target,before_value,after_value) values(auth.uid(),public.binder_finance_email(),'attachment.'||p_status,a.id::text,to_jsonb(old),to_jsonb(a));return public.binder_finance_attachment_json(a);
end; $$;
create function public.binder_finance_download(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.finance_attachments; r text:=public.binder_finance_role();
begin
 select * into a from public.finance_attachments where id=p_id;
 if r is null or a.id is null or (a.status<>'active' and not(r in ('owner','editor') and a.status='trashed')) then raise exception '다운로드 권한이 없습니다.' using errcode='42501'; end if;
 insert into public.finance_audit(actor_id,actor_email,action,target,before_value,after_value) values(auth.uid(),public.binder_finance_email(),'attachment.download.request',a.id::text,null,jsonb_build_object('path',a.path,'version',a.version));return public.binder_finance_attachment_json(a);
end; $$;

-- New dedicated private bucket only; do not mutate an existing bucket configuration.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('finance-evidence','finance-evidence',false,20971520,array['application/pdf','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/png','image/jpeg']) on conflict(id) do nothing;
do $$begin if exists(select 1 from storage.buckets where id='finance-evidence' and (public is distinct from false or file_size_limit is distinct from 20971520 or allowed_mime_types is distinct from array['application/pdf','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/png','image/jpeg'])) then raise exception 'finance-evidence bucket 설정을 먼저 확인해주세요.'; end if;end$$;
create policy finance_evidence_insert on storage.objects for insert to authenticated with check(bucket_id='finance-evidence' and public.binder_finance_upload_allowed(name,metadata));
create policy finance_evidence_select on storage.objects for select to authenticated using(bucket_id='finance-evidence' and public.binder_finance_role() is not null and exists(select 1 from public.finance_attachments a where a.path=name and (a.status='active' or (a.status='trashed' and public.binder_finance_can_edit()))));
-- Restrictive guards also defeat any unrelated permissive Storage policy already present.
create policy finance_evidence_read_guard on storage.objects as restrictive for select to authenticated using(bucket_id<>'finance-evidence' or (public.binder_finance_role() is not null and exists(select 1 from public.finance_attachments a where a.path=name and (a.status='active' or (a.status='trashed' and public.binder_finance_can_edit())))));
create policy finance_evidence_upload_guard on storage.objects as restrictive for insert to authenticated with check(bucket_id<>'finance-evidence' or public.binder_finance_upload_allowed(name,metadata));
create policy finance_evidence_no_update on storage.objects as restrictive for update to authenticated using(bucket_id<>'finance-evidence') with check(bucket_id<>'finance-evidence');
create policy finance_evidence_no_delete on storage.objects as restrictive for delete to authenticated using(bucket_id<>'finance-evidence');
create policy finance_evidence_anon_select_guard on storage.objects as restrictive for select to anon using(bucket_id<>'finance-evidence');
create policy finance_evidence_anon_insert_guard on storage.objects as restrictive for insert to anon with check(bucket_id<>'finance-evidence');
create policy finance_evidence_anon_update_guard on storage.objects as restrictive for update to anon using(bucket_id<>'finance-evidence') with check(bucket_id<>'finance-evidence');
create policy finance_evidence_anon_delete_guard on storage.objects as restrictive for delete to anon using(bucket_id<>'finance-evidence');

revoke all on function public.binder_finance_email(),public.binder_finance_role(),public.binder_finance_can_edit(),public.binder_finance_snapshot(),public.binder_finance_validate(jsonb),public.binder_finance_attachment_json(public.finance_attachments),public.binder_finance_upload_allowed(text,jsonb),public.binder_finance_save(jsonb,integer),public.binder_finance_member(text,text,boolean,integer),public.binder_finance_prepare_upload(text,text,text,text,text,bigint,text,uuid),public.binder_finance_finalize_upload(uuid),public.binder_finance_attachment_status(uuid,text,integer),public.binder_finance_download(uuid) from public,anon,authenticated;
grant execute on function public.binder_finance_email(),public.binder_finance_role(),public.binder_finance_can_edit(),public.binder_finance_snapshot(),public.binder_finance_upload_allowed(text,jsonb),public.binder_finance_save(jsonb,integer),public.binder_finance_member(text,text,boolean,integer),public.binder_finance_prepare_upload(text,text,text,text,text,bigint,text,uuid),public.binder_finance_finalize_upload(uuid),public.binder_finance_attachment_status(uuid,text,integer),public.binder_finance_download(uuid) to authenticated;
commit;
