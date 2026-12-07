/** Structural ports for the intentionally minimal VM-backed API fixtures. */
export interface FixtureAwaitable<T> extends PromiseLike<T>{
 abortSignal(signal:AbortSignal):FixtureAwaitable<T>;
}
export interface FixtureSelection<T>{
 select(columns:string):FixtureSelection<T>;
 eq(...args:unknown[]):FixtureSelection<T>;
 abortSignal(signal:AbortSignal):FixtureSelection<T>;
 maybeSingle():PromiseLike<T>;
}
export type FixtureQuery<T>=FixtureSelection<T>&PromiseLike<T>;
export type FixtureContext=Record<string,unknown>;
