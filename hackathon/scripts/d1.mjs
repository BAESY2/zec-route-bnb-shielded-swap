// The slice of the Cloudflare D1 API that the maker uses, over SQLite.
import { DatabaseSync } from 'node:sqlite';
export function d1(file = ':memory:') {
  const db = new DatabaseSync(file);
  const prepare = (sql, args = []) => { const st = () => db.prepare(sql); return { bind: (...a) => prepare(sql, a), first: async () => st().get(...args) ?? null, all: async () => ({ results: st().all(...args) }), run: async () => st().run(...args) }; };
  return { prepare, batch: async list => { db.exec('BEGIN'); try { for (const s of list) await s.run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
