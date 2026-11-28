export * from "./smm";
import { smmRequest } from "./smm";

export async function np<T = unknown>(key: string, action: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  return smmRequest<T>("", key, action, params);
}
