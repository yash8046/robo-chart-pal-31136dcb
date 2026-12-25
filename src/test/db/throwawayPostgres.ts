// Starts an empty Postgres for database tests and deletes it afterwards. The two packages it
// needs are not part of the project (see docs/DATABASE.md, "Database tests"): install them in any
// other folder and name that folder in THROWAWAY_PG_DIR.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const THROWAWAY_PG_DIR = process.env.THROWAWAY_PG_DIR;

export interface Client {
  query: (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[]; rowCount?: number | null }>; // eslint-disable-line @typescript-eslint/no-explicit-any
  end: () => Promise<void>;
}
export interface ThrowawayPostgres { connect: (database?: string) => Promise<Client>; stop: () => Promise<void> }

const freePort = () => new Promise<number>((resolve, reject) => {
  const server = createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address() as { port: number };
    server.close(() => resolve(port));
  });
});

export async function startPostgres(): Promise<ThrowawayPostgres> {
  const load = (file: string) => import(/* @vite-ignore */ pathToFileURL(join(THROWAWAY_PG_DIR!, 'node_modules', file)).href);
  const [{ default: EmbeddedPostgres }, { default: pg }] = await Promise.all([load('embedded-postgres/dist/index.js'), load('pg/lib/index.js')]);
  pg.types.setTypeParser(1700, Number); // numeric
  const folder = mkdtempSync(join(tmpdir(), 'algo-db-test-'));
  const port = await freePort();
  const login = { host: '127.0.0.1', port, user: 'postgres', password: 'throwaway' };
  const server = new EmbeddedPostgres({ databaseDir: join(folder, 'data'), user: login.user, password: login.password, port, persistent: true, // the folder is deleted below, once Windows has let go of it
   
    onLog: () => {}, initdbFlags: ['--encoding=UTF8', '--locale=C', '--no-sync'], postgresFlags: ['-c', 'fsync=off', '-c', 'deadlock_timeout=200ms'] });
  await server.initialise();
  await server.start();
  const open = new Set<Client>();
  return {
    connect: async (database = 'postgres') => {
      const client = new pg.Client({ ...login, database });
      await client.connect();
      open.add(client);
      return client;
    },
    stop: async () => {
      await Promise.all([...open].map(c => c.end().catch(() => {})));
      await server.stop();
      rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
    },
  };
}
