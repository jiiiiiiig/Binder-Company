export type BinderEnvironment={target:string;origin:string;supabaseUrl:string;publishableKey:string;sourceCommit:string;sourceTree:string;projectRef:string};
export function validateEnvironment(input:Record<string,unknown>,registry:unknown):Readonly<BinderEnvironment>;
export function validateRuntimeEnvironment(input:Record<string,unknown>):Readonly<BinderEnvironment>;
export function assertBrowserOrigin(config:BinderEnvironment,origin:string):void;
export function createIsolatedFetch(config:BinderEnvironment,transport?:typeof fetch):typeof fetch;
export function securityHeaders(config:BinderEnvironment):Record<string,string>;
