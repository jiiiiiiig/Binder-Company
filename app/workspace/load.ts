import { withLegacyInsuranceExemptions } from "../hr/legacy-exemptions";
import { supabase } from "../supabase";
import { normalize, syncNotifications } from "./data";
import type { Data } from "./model";

export async function loadStoredData(
  row: {
    payload: unknown;
    updated_at: string;
  },
  role: string,
  signal?: AbortSignal,
): Promise<Data | null> {
  try {
    const loaded = syncNotifications(normalize(row.payload));
    if (role === "viewer") return loaded;
    const request = supabase.rpc("binder_hr_legacy_exemptions_v1", {
      p_expected_updated_at: row.updated_at,
    });
    const result = await (signal ? request.abortSignal(signal) : request);
    if (result.error || signal?.aborted) return null;
    return withLegacyInsuranceExemptions(loaded, result.data);
  } catch {
    return null;
  }
}
