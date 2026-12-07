import {validateRuntimeEnvironment, assertBrowserOrigin} from './environment.mjs';
import {TIMELINE_START_YEAR,validateTimelineStartYear} from './timeline';
export const timelineStartYear=validateTimelineStartYear(process.env.NEXT_PUBLIC_BINDER_TIMELINE_START_YEAR);
export const calendarMinimumMonth=timelineStartYear>TIMELINE_START_YEAR?`${timelineStartYear}-01`:undefined;
export const environment = validateRuntimeEnvironment({
  target: process.env.NEXT_PUBLIC_BINDER_ENVIRONMENT,
  origin: process.env.NEXT_PUBLIC_BINDER_ORIGIN,
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  sourceCommit: process.env.NEXT_PUBLIC_BINDER_COMMIT,
  sourceTree: process.env.NEXT_PUBLIC_BINDER_SOURCE,
  projectRef: process.env.NEXT_PUBLIC_BINDER_PROJECT_REF,
});
if (typeof window !== 'undefined') assertBrowserOrigin(environment, window.location.origin);
