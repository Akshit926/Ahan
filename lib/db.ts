/**
 * Server-only query helpers for AHAN. Wraps the SAR SDK client: results come back with
 * lower-cased keys and numeric strings converted to numbers.
 */
import { isSarError } from '@snowflake/sar-sdk';
import { snowflake } from '@/lib/snowflake';

export const S = 'AHAN_DB.URBAN';

type Row = Record<string, unknown>;
const NUMERIC = /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/;

function normalize(row: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    out[k.toLowerCase()] = typeof v === 'string' && NUMERIC.test(v) && v.length < 18 ? Number(v) : v;
  }
  return out;
}

export async function rows<T = Row>(sql: string, binds: unknown[] = []): Promise<T[]> {
  const res = await snowflake.query<Row>(sql, binds.length ? { binds: binds as never } : undefined);
  return res.rows.map(normalize) as T[];
}

export async function one<T = Row>(sql: string, binds: unknown[] = []): Promise<T | null> {
  return (await rows<T>(sql, binds))[0] ?? null;
}

/** Map a failure to a safe message for the browser; the full error goes to the server log. */
export function fail(e: unknown, where: string) {
  console.error(`[${where}]`, e);
  let message = 'The query failed. Check the server log for details.';
  if (isSarError(e)) {
    const code = (e.details as { errorCode?: string } | undefined)?.errorCode;
    if (code === '002003') message = 'A required AHAN dataset is missing or not authorized for this role.';
    else if (code === '003001') message = 'This role lacks privileges on the AHAN datasets.';
  }
  return Response.json({ error: message }, { status: 500 });
}

/** Cortex AI_COMPLETE, server-side. Returns the model text. */
export async function complete(prompt: string, maxTokens = 1400): Promise<string> {
  const r = await one<{ r: string }>(
    `SELECT AI_COMPLETE(model => ?, prompt => ?, model_parameters => {'temperature': 0.2, 'max_tokens': ${Math.floor(maxTokens)}}) AS R`,
    ['claude-sonnet-4-5', prompt],
  );
  let text = String(r?.r ?? '');
  // With model_parameters AI_COMPLETE may return a JSON string; unwrap it.
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed === 'string') text = parsed;
    else if (parsed?.choices?.[0]?.messages) text = parsed.choices[0].messages;
  } catch {}
  return text;
}

/** Extract a JSON object from model output. */
export function extractJson<T>(text: string): T | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

const cache = new Map<string, { at: number; value: unknown }>();
/** Small in-process cache: data here is shared (owner's rights), so one copy serves everyone. */
export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}
export function bust(prefix: string) {
  for (const k of cache.keys()) if (k.startsWith(prefix)) cache.delete(k);
}
