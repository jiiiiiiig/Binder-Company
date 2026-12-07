"use client";
const options=[['health','건강보험'],['pension','국민연금'],['employment','고용보험'],['accident','산재보험']] as const;
export default function InsuranceExemptionsEditor({values,onChange}:{values:readonly string[];onChange:(values:string[])=>void}){
 return <fieldset style={{gridColumn:'1 / -1',display:'flex',flexWrap:'wrap',gap:12}}>
  <legend>보험 적용 제외</legend>
  {options.map(([type,label])=><label key={type} style={{display:'flex',gap:6,alignItems:'center'}}><input type="checkbox" checked={values.includes(type)} onChange={event=>onChange(event.target.checked?[...values.filter(value=>value!==type),type]:values.filter(value=>value!==type))}/>{label}</label>)}
  <small style={{width:'100%'}}>체크한 보험만 계산에서 제외합니다. 새 직원은 모두 미선택이며, 이름이나 직급으로 자동 제외하지 않습니다. 대표자 고용보험 제외 등 회사에서 확인한 해당 항목만 선택하세요.</small>
 </fieldset>;
}
