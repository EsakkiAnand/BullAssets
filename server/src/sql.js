/**
 * Thin async wrapper around the libSQL client (Turso in production, a local SQLite file in development).
 *
 *   db.get(sql, ...args)   first row as a plain object, or null
 *   db.all(sql, ...args)   all rows as plain objects
 *   db.run(sql, ...args)   { changes, lastInsertRowid }
 *   db.batch([[sql, ...args], ...])   several writes in one atomic step
 *   db.tx(async (t) => ...)           an interactive transaction; t has get/all/run
 */
import { createClient } from "@libsql/client";

const clean = (args) => args.map((a) => (a === undefined ? null : a));

function toObjects(rs) {
  return rs.rows.map((r) => {
    const o = {};
    rs.columns.forEach((c, i) => { o[c] = r[i]; });
    return o;
  });
}

function queries(exec) {
  return {
    async get(sql, ...args) {
      return toObjects(await exec({ sql, args: clean(args) }))[0] ?? null;
    },
    async all(sql, ...args) {
      return toObjects(await exec({ sql, args: clean(args) }));
    },
    async run(sql, ...args) {
      const rs = await exec({ sql, args: clean(args) });
      return { changes: rs.rowsAffected, lastInsertRowid: rs.lastInsertRowid != null ? Number(rs.lastInsertRowid) : null };
    }
  };
}

export function connect({ url, authToken }) {
  const client = createClient({ url, authToken, intMode: "number" });
  return {
    client,
    ...queries((stmt) => client.execute(stmt)),
    async exec(sql) {
      await client.executeMultiple(sql);
    },
    async batch(list) {
      if (!list.length) return [];
      return client.batch(list.map(([sql, ...args]) => ({ sql, args: clean(args) })), "write");
    },
    async tx(fn) {
      const t = await client.transaction("write");
      try {
        const out = await fn(queries((stmt) => t.execute(stmt)));
        await t.commit();
        return out;
      } catch (e) {
        try { await t.rollback(); } catch { /* already closed */ }
        throw e;
      } finally {
        t.close();
      }
    },
    close() { client.close(); }
  };
}
