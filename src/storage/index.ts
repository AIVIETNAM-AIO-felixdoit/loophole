import { createMemoryRunStore } from "@/storage/memory";
import { createSupabaseRunStore } from "@/storage/supabase";
import type { RunStore } from "@/storage/types";

export type { NewRun, RunStore, RunSummary, StorageErrorKind } from "@/storage/types";
export { StorageError } from "@/storage/types";

export type StorageEnv = Readonly<Record<string, string | undefined>>;

/** Supabase when both variables are set, memory when neither is, an error when only one is. */
export function createRunStoreFromEnv(env: StorageEnv = process.env): RunStore {
  const url = env.SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (url && serviceRoleKey) return createSupabaseRunStore({ url, serviceRoleKey });
  if (url || serviceRoleKey) {
    throw new Error("Set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or neither");
  }
  return createMemoryRunStore();
}

// Kept on globalThis so the memory store survives module reloads in `next dev`.
const holder = globalThis as typeof globalThis & { __loopholeRunStore?: RunStore };

export function getRunStore(): RunStore {
  const store = holder.__loopholeRunStore ?? createRunStoreFromEnv();
  holder.__loopholeRunStore = store;
  return store;
}
