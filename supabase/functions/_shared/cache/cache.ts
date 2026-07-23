// _shared/cache/cache.ts
// Two-tier cache:
//   1. In-memory Map (per isolate, ultra-fast, dedups within a warm instance).
//   2. public.stock_quotes_cache row store (cross-isolate, TTL enforced in SQL).
//
// The in-memory layer is optional; callers that don't need it pass memoryTtlMs=0.
// The DB layer is opt-in per call via { table } to keep this file free of
// domain assumptions.

import { serviceClient } from "../db/db.ts";

interface MemoryEntry<T> { value: T; expiresAt: number; }

const memory = new Map<string, MemoryEntry<unknown>>();

export function memGet<T>(key: string): T | null {
  const hit = memory.get(key);
  if (!hit) return null;
  if (hit.expiresAt < Date.now()) { memory.delete(key); return null; }
  return hit.value as T;
}

export function memSet<T>(key: string, value: T, ttlMs: number): void {
  if (ttlMs <= 0) return;
  memory.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function memDelete(key: string): void { memory.delete(key); }

/**
 * memoize: one-flight in-memory memoization. Concurrent callers with the same
 * key share a single loader() promise — prevents thundering-herd on Yahoo /
 * upstream APIs.
 */
const inflight = new Map<string, Promise<unknown>>();

export async function memoize<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
): Promise<T> {
  const cached = memGet<T>(key);
  if (cached !== null) return cached;
  const existing = inflight.get(key);
  if (existing) return existing as Promise<T>;
  const p = (async () => {
    try {
      const v = await loader();
      memSet(key, v, ttlMs);
      return v;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

// ---------------- DB-backed cache (stock_quotes_cache) ----------------

export interface DbCacheOptions {
  table?: string;         // default 'stock_quotes_cache'
  keyColumn?: string;     // default 'cache_key'
  valueColumn?: string;   // default 'payload'
  updatedColumn?: string; // default 'updated_at'
  ttlSeconds: number;
}

export async function dbCacheGet<T>(
  key: string,
  opts: DbCacheOptions,
): Promise<T | null> {
  const table = opts.table ?? "stock_quotes_cache";
  const keyCol = opts.keyColumn ?? "cache_key";
  const valCol = opts.valueColumn ?? "payload";
  const updCol = opts.updatedColumn ?? "updated_at";
  const { data, error } = await serviceClient()
    .from(table)
    .select(`${valCol}, ${updCol}`)
    .eq(keyCol, key)
    .maybeSingle();
  if (error || !data) return null;
  const updated = new Date((data as Record<string, string>)[updCol]).getTime();
  if (Date.now() - updated > opts.ttlSeconds * 1000) return null;
  return (data as Record<string, unknown>)[valCol] as T;
}

export async function dbCacheSet<T>(
  key: string,
  value: T,
  opts: DbCacheOptions,
): Promise<void> {
  const table = opts.table ?? "stock_quotes_cache";
  const keyCol = opts.keyColumn ?? "cache_key";
  const valCol = opts.valueColumn ?? "payload";
  const updCol = opts.updatedColumn ?? "updated_at";
  await serviceClient()
    .from(table)
    .upsert(
      { [keyCol]: key, [valCol]: value, [updCol]: new Date().toISOString() },
      { onConflict: keyCol },
    );
}
