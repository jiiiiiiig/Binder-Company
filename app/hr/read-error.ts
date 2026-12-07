/** Keep provider bodies out of the UI; retain only whether access has been revoked. */
export class HrReadError extends Error{
 readonly accessDenied:boolean;
 constructor(message:string,code?:string,status?:number){super(message);this.name='HrReadError';
  this.accessDenied=status===401||status===403||['42501','PT403','PGRST301','PGRST302','PGRST303'].includes(code??'');}
}
