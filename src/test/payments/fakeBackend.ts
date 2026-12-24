// Runs the real payment functions in Vitest. Only the outside world is
// replaced: the database client (rows in memory) and the stores' HTTP answers.
// Nothing here can reach a real store or the live database.
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { vi } from 'vitest';

/* eslint-disable @typescript-eslint/no-explicit-any -- rows and answers have the shape the tested code expects */
type Row = Record<string, any>;
type Answer = { data: any; error: { message: string; code?: string } | null };
type Handler = (req: Request) => Promise<Response>;

const UNIQUE: Record<string, string> = { billing_provider_events: 'provider_event_id', google_play_purchases: 'purchase_token' };

export const db = {
  tables: {} as Record<string, Row[]>,
  /** Every database function call, in order. */
  calls: [] as { name: string; args: Row }[],
  /** Answer of a database function; default is plain success. */
  rpc: {} as Record<string, (args: Row) => Answer>,
  /** Tables whose next access fails, to imitate an outage. */
  broken: new Set<string>(),
  user: null as { id: string } | null,
};

const path = (row: Row, key: string) => key.split(/->>?/).reduce((value: any, part) => value?.[part], row);

class Query implements PromiseLike<Answer> {
  private filters: ((row: Row) => boolean)[] = [];
  private action: 'select' | 'insert' | 'update' | 'upsert' = 'select';
  private values: Row = {};
  private one = false;
  constructor(private table: string) {}
  private get rows() { return (db.tables[this.table] ??= []); }
  private where(test: (row: Row) => boolean) { this.filters.push(test); return this; }
  select() { return this; }
  order() { return this; }
  limit() { return this; }
  insert(values: Row) { this.action = 'insert'; this.values = values; return this; }
  upsert(values: Row) { this.action = 'upsert'; this.values = values; return this; }
  update(values: Row) { this.action = 'update'; this.values = values; return this; }
  eq(key: string, value: unknown) { return this.where((row) => path(row, key) === value); }
  neq(key: string, value: unknown) { return this.where((row) => path(row, key) !== value); }
  in(key: string, values: unknown[]) { return this.where((row) => values.includes(path(row, key))); }
  or(filter: string) {
    const tests = filter.split(',').map((part) => part.split('.'));
    return this.where((row) => tests.some(([key, op, value]) => (op === 'is' ? row[key] == null : row[key] === value)));
  }
  maybeSingle() { this.one = true; return this; }
  single() { return this.maybeSingle(); }
  private run(): Answer {
    if (db.broken.has(this.table)) return { data: null, error: { message: 'connection lost' } };
    const key = UNIQUE[this.table];
    if (this.action === 'insert' || this.action === 'upsert') {
      const taken = key && this.values[key] != null && this.rows.find((row) => row[key] === this.values[key]);
      if (taken) return this.action === 'upsert' ? { data: null, error: null } : { data: null, error: { message: 'duplicate key', code: '23505' } };
      const row = { id: `row-${this.rows.length + 1}`, ...this.values };
      this.rows.push(row);
      return { data: this.one ? row : [row], error: null };
    }
    const found = this.rows.filter((row) => this.filters.every((test) => test(row)));
    if (this.action === 'update') found.forEach((row) => Object.assign(row, this.values));
    return { data: this.one ? found[0] ?? null : found, error: null };
  }
  then<A, B>(done?: ((answer: Answer) => A | PromiseLike<A>) | null, failed?: ((reason: unknown) => B | PromiseLike<B>) | null) {
    return Promise.resolve(this.run()).then(done, failed);
  }
}

export const supabaseModule = {
  createClient: () => ({
    from: (table: string) => new Query(table),
    rpc: async (name: string, args: Row = {}): Promise<Answer> => {
      db.calls.push({ name, args });
      return db.rpc[name]?.(args) ?? { data: null, error: null };
    },
    auth: { getUser: async () => (db.user ? { data: { user: db.user }, error: null } : { data: { user: null }, error: { message: 'invalid session' } }) },
    functions: { invoke: async () => ({ data: null, error: null }) },
  }),
};

/** Answers for outgoing requests, first match wins. An unexpected request fails the test. */
export let routes: [RegExp, () => Response][] = [];
export const setRoutes = (next: [RegExp, () => Response][]) => { routes = next; };
export const requests: string[] = [];
export const reply = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status });

export const calls = (name: string) => db.calls.filter((call) => call.name === name).map((call) => call.args);
export const grants = () => calls('process_google_play_payment');

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });

/** Test-only values, valid nowhere. */
export const ENV: Record<string, string> = {
  SUPABASE_URL: 'https://backend.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
  GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'play@test', private_key: privateKey }),
  GOOGLE_PLAY_WEBHOOK_TOKEN: 'google-hook',
  RAZORPAY_KEY_ID: 'rzp_live_unit', RAZORPAY_KEY_SECRET: 'key-secret', RAZORPAY_WEBHOOK_SECRET: 'hook-secret',
  RAZORPAY_PLAN_299: 'plan_pro',
  APPLE_BUNDLE_ID: 'com.algo.insight',
};

const served: Handler[] = [];
vi.stubGlobal('Deno', { env: { get: (name: string) => ENV[name] }, serve: (handler: Handler) => { served.push(handler); } });
vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
  const url = String(input);
  requests.push(url);
  const route = routes.find(([pattern]) => pattern.test(url));
  if (!route) throw new Error(`unexpected request to ${url}`);
  return route[1]();
});

/** The handler a function registers with Deno.serve. */
export async function loadFunction(name: string): Promise<Handler> {
  await import(`../../../supabase/functions/${name}/index.ts`);
  return served.pop()!;
}

export function resetBackend() {
  db.tables = {};
  db.calls = [];
  db.broken.clear();
  db.user = null;
  requests.length = 0;
  routes = [];
  // Like the real function: one grant per purchase token, later calls say so.
  const granted = new Set<string>();
  db.rpc = {
    process_google_play_payment: (args) => {
      const again = granted.has(args._purchase_token);
      granted.add(args._purchase_token);
      const credits = again ? 0 : args._credits;
      return { data: { success: true, alreadyProcessed: again, creditsAdded: credits, credits_added: credits }, error: null };
    },
    reverse_topup_purchase: () => ({ data: { success: true }, error: null }),
    mark_google_play_entitlement_state: () => ({ data: { status: 'active', kept_premium: true }, error: null }),
  };
}

export const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://backend.test/fn', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers });
export const hmac = (secret: string, message: string) => createHmac('sha256', secret).update(message).digest('hex');
export const inDays = (days: number) => new Date(Date.now() + days * 864e5);
