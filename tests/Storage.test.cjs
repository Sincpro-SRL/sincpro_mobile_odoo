const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { test } = require("node:test");
const { createSourceLoader } = require("./load-source.cjs");

test("the upgrade removes legacy passwords without dropping pending work, servers or profile data", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const load = createSourceLoader({
    "@sincpro/mobile/infrastructure/database": {
      DBCursor: {
        execAsync: async (sql) => db.exec(sql),
        getFirstAsync: async (sql) => db.prepare(sql).get(),
      },
    },
  });
  const migrations = load(
    "sincpro_mobile_odoo/entrypoints/db/migrations.ts",
  ).default;
  for (const migration of migrations) await migration.migrationFn();
  db.exec(`INSERT INTO servers(server,database) VALUES ('example.invalid','db');
 INSERT INTO odoo_auth VALUES('SESSION','{"uid":7,"password":"legacy"}',7,'ana','db');
 CREATE TABLE stored_events(name TEXT,payload TEXT);
 INSERT INTO stored_events VALUES('odoo.auth.v2.logged_in','{"password":"legacy","uid":7}'),('example.pending','{"id":1}');`);
  for (const migration of migrations) await migration.migrationFn();
  assert.deepEqual(
    JSON.parse(db.prepare("SELECT data FROM odoo_auth").get().data),
    { uid: 7 },
  );
  assert.equal(
    db.prepare("SELECT server FROM servers").get().server,
    "example.invalid",
  );
  assert.deepEqual(
    db
      .prepare("SELECT payload FROM stored_events")
      .all()
      .map((r) => JSON.parse(r.payload)),
    [{ uid: 7 }, { id: 1 }],
  );
});

test("the native credential is bound to the original server, database, uid and account", async () => {
  const values = new Map();
  const load = createSourceLoader({
    "expo-secure-store": {
      isAvailableAsync: async () => true,
      setItemAsync: async (k, v) => values.set(k, v),
      getItemAsync: async (k) => values.get(k) ?? null,
      deleteItemAsync: async (k) => values.delete(k),
    },
  });
  const { sessionCredentials } = load(
    "sincpro_mobile_odoo/adapters/session_credentials.ts",
  );
  const identity = {
    server: "https://example.invalid",
    db: "db",
    uid: 1,
    companyId: 5,
    user: "ana",
  };
  await sessionCredentials.save(identity, "secret");
  assert.equal(await sessionCredentials.read(identity), "secret");
  for (const changed of [
    { server: "https://other.invalid" },
    { db: "other" },
    { uid: 2 },
    { companyId: 6 },
    { user: "other" },
  ])
    assert.equal(
      await sessionCredentials.read({ ...identity, ...changed }),
      null,
    );
  await sessionCredentials.clear();
  assert.equal(await sessionCredentials.read(identity), null);
});

test("a malformed device credential does not trap startup or expose its contents", async () => {
  const load = createSourceLoader({
    "expo-secure-store": { getItemAsync: async () => "damaged-private-data" },
  });
  const { sessionCredentials } = load(
    "sincpro_mobile_odoo/adapters/session_credentials.ts",
  );
  const identity = {
    server: "https://example.invalid",
    db: "db",
    uid: 7,
    user: "ana",
  };
  assert.equal(await sessionCredentials.read(identity), null);
});
