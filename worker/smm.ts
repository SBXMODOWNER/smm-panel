import type { Env } from "./env";
import { getSettings, type Settings } from "./settings";

export class SMMError extends Error {
  constructor(
    message: string,
    public code: string,
    public retryable: boolean,
    public status: number,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const NotPanelError = SMMError;

export interface SmmService {
  service: string;
  name: string;
  type: string;
  category: string;
  rate: string;
  min: string | number;
  max: string | number;
  refill: boolean;
  cancel: boolean;
  dripfeed: boolean;
  type_key?: string;
  platform?: string | null;
  fields?: unknown[];
  drip_feed?: unknown;
  step?: number;
  availability?: string;
  average_time_minutes?: number | null;
}

export type NpService = SmmService;

export interface SmmStatus {
  order?: number;
  status: string;
  status_key?: string;
  charge?: string;
  start_count?: string | number | null;
  remains?: string | number | null;
  refund?: string;
  reason_code?: string | null;
  can_cancel?: boolean;
  cancel_available?: boolean;
  can_refill?: boolean;
  error?: string;
  error_code?: string;
}

export type NpStatus = SmmStatus;

export interface SmmAddResult {
  order: number;
  status_key?: string;
  charge?: string;
  cancel_available?: boolean;
  cancel_before?: string;
  replayed?: boolean;
  error?: string;
}

export type NpAddResult = SmmAddResult;

export const smmKey = (env: Pick<Env, "NOTPANEL_API_KEY">, s: Pick<Settings, "np_api_key">): string => s.np_api_key.trim() || env.NOTPANEL_API_KEY?.trim() || "";

export const npKey = smmKey;

export async function smmRequest<T = unknown>(apiUrl: string, key: string, action: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  if (!apiUrl || !key) throw new SMMError("API URL or Key is missing", "INVALID_KEY", false, 0);
  const url = apiUrl.trim();
  const apiKey = key.trim();
  const body = new URLSearchParams({ key: apiKey, action });
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") body.set(k, String(v));
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", body, redirect: "manual", signal: AbortSignal.timeout(25000) });
  } catch (e) {
    throw new SMMError(`API unreachable: ${(e as Error).message}`, "NETWORK", true, 0);
  }
  const text = await res.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new SMMError(`Bad response from API (${res.status})`, "BAD_RESPONSE", true, res.status);
  }
  if (data && typeof data === "object" && !Array.isArray(data) && data.error) {
    throw new SMMError(data.error, data.error_code || "API_ERROR", true, res.status, data.details);
  }
  return data as T;
}

export function usdToMicro(v: string | number | null | undefined): number {
  if (v === null || v === undefined || v === "") return 0;
  return Math.round(Number(v) * 1000000);
}

export async function smmCall<T = unknown>(env: Env, action: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const s = await getSettings(env);
  return smmRequest<T>(s.smm_api_url, smmKey(env, s), action, params);
}

export const npCall = smmCall;

export type KeyCheck = { ok: true } | { ok: false; code: "NOT_SMM_API" | "API_REJECTED"; message: string };

export async function verifySmmApi(apiUrl: string, key: string): Promise<KeyCheck> {
  if (!apiUrl || !key) return { ok: false, code: "NOT_SMM_API", message: "API URL and Key are required." };
  const rejected = (e: unknown): KeyCheck => ({
    ok: false,
    code: "API_REJECTED",
    message: e instanceof SMMError && e.code !== "NETWORK" && e.code !== "BAD_RESPONSE" ? e.message : "API did not give the expected answer. Check the URL and key and try again.",
  });
  try {
    const bal = await smmRequest<{ balance?: unknown; currency?: unknown }>(apiUrl, key, "balance");
    if (!bal || typeof bal !== "object" || !(typeof bal.balance === "string" || typeof bal.balance === "number"))
      return { ok: false, code: "NOT_SMM_API", message: "This API did not answer like a standard SMM account." };
    const srv = await smmRequest<any[]>(apiUrl, key, "services");
    if (!Array.isArray(srv)) return { ok: false, code: "NOT_SMM_API", message: "This API did not return the services array." };
    return { ok: true };
  } catch (e) {
    return rejected(e);
  }
}

export const verifyNotPanelKey = verifySmmApi;
