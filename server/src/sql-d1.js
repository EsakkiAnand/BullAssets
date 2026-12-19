/**
 * Cloudflare D1 behind the same interface as sql.js (get, all, run, exec, batch, close).
 * D1 runs a batch as one transaction: if any statement fails, none of them is applied.
 */
const clean = (args) => args.map((a) => (a === undefined ? null : a));

export function connectD1(DB) {
  const prep = (sql, args) => (args.length ? DB.prepare(sql).bind(...clean(args)) : DB.prepare(sql));
  return {
    async get(sql, ...args) {
      return (await prep(sql, args).first()) ?? null;
    },
    async all(sql, ...args) {
      return (await prep(sql, args).all()).results;
    },
    async run(sql, ...args) {
      const r = await prep(sql, args).run();
      return { changes: r.meta.changes, lastInsertRowid: r.meta.last_row_id ?? null };
    },
    async exec(sql) {
      // D1's own exec() reads one statement per line, so split on semicolons and batch instead.
      const list = sql.split(";").map((s) => s.trim()).filter(Boolean);
      if (list.length) await DB.batch(list.map((s) => DB.prepare(s)));
    },
    async batch(list) {
      if (!list.length) return [];
      return DB.batch(list.map(([sql, ...args]) => prep(sql, args)));
    },
    close() {}
  };
}
