const assert = require("node:assert/strict");
const { beforeEach, test } = require("node:test");

const {
  BoundedContext,
  configureProcess,
  EventHandler,
  Feature,
  Subscriber,
  valuesOf,
} = require("@sincpro/client-framework");
const { memoryLogger } = require("@sincpro/client-framework/testing");

const { createSourceLoader } = require("./load-source.cjs");

beforeEach(() => configureProcess({ logger: { engine: memoryLogger() } }));

/** Odoo's bounded context over dependencies of the test's: what each use case did, in order. */
function odooWith({ keptSession = null, secret = "test-secret" } = {}) {
  const calls = [];
  const published = [];
  const odooBoundedContext = new BoundedContext("odoo");
  const dependencies = {
    odoo: {
      database: "db",
      isConfigured: false,
      setServer: () => calls.push("setServer"),
      setUser: () => calls.push("setUser"),
      setUserContext: () => calls.push("setUserContext"),
      cleanCredentials: () => calls.push("cleanCredentials"),
    },
    credentials: {
      save: async (identity, password) => {
        assert.equal(identity.user, "ana@example.com");
        assert.equal(password, "s3cret");
        calls.push("storeSecret");
      },
      read: async () => secret,
      clear: async () => calls.push("clearSecret"),
    },
    accounts: { login: async () => 7 },
    profiles: {
      getProfile: async () => ({
        company_id: [1, "Sincpro"],
        company_ids: [1, 2],
        lang: "es_BO",
        email: "ana@example.com",
        name: "Ana",
        tz: "America/La_Paz",
      }),
    },
    sessions: {
      save: async (session) => {
        assert.ok(!("password" in session));
        calls.push("save");
      },
      clear: async () => calls.push("clearSession"),
      findById: async () => keptSession,
    },
    servers: {
      find: async () => ({ server: "odoo.example.com", database: "db" }),
      save: async () => calls.push("saveServer"),
      update: async () => calls.push("updateServer"),
      delete: async () => calls.push("deleteServer"),
    },
    appSession: {
      authenticateSession: async () => calls.push("authenticated"),
      restoreSession: async () => calls.push("restored"),
      unauthenticateSession: async () => calls.push("unauthenticated"),
    },
    publisher: { publish: async (event) => void published.push(event) },
  };
  for (const [name, dependency] of Object.entries(dependencies))
    odooBoundedContext.addDependency(name, dependency);
  const load = createSourceLoader({
    "@sincpro/mobile-odoo/infrastructure/framework": {
      Feature,
      EventHandler,
      odooBoundedContext,
    },
    "@sincpro/mobile/domain/events": {
      newEvent: (EventClass, values) => Object.assign(new EventClass(), values),
    },
    "@sincpro/mobile/domain/entity": {
      Entity: class {
        static obj(values) {
          return Object.assign(new this(), values);
        }
      },
    },
  });
  return { odooBoundedContext, load, calls, published, dependencies };
}

test("signing in keeps the session, starts the app's and tells who signed in — never the password", async () => {
  const odoo = odooWith();
  const { CommandLogin } = odoo.load(
    "sincpro_mobile_odoo/services/session/login.feature.ts",
  );
  const session = await odoo.odooBoundedContext.execute(
    new CommandLogin("ana@example.com", "s3cret"),
  );
  assert.equal(session.uid, 7);
  assert.ok(!("password" in session));
  assert.doesNotMatch(
    JSON.stringify(new CommandLogin("ana", "secret-value")),
    /secret-value/,
  );
  assert.deepEqual(odoo.calls, [
    "setServer",
    "setUserContext",
    "storeSecret",
    "save",
    "authenticated",
  ]);
  const [loggedIn] = odoo.published;
  assert.equal(loggedIn.name, "odoo.auth.v3.logged_in");
  assert.equal(loggedIn.companyId, 1);
  assert.ok(!("password" in loggedIn));
  assert.doesNotMatch(JSON.stringify(valuesOf(loggedIn)), /s3cret/);
});

test("signing out ends the app's session, keeps the server and tells the app", async () => {
  const odoo = odooWith({ keptSession: { uid: 7 } });
  const { CommandLogout } = odoo.load(
    "sincpro_mobile_odoo/services/session/logout.feature.ts",
  );
  await odoo.odooBoundedContext.execute(new CommandLogout());
  assert.deepEqual(odoo.calls, [
    "cleanCredentials",
    "save",
    "clearSecret",
    "unauthenticated",
    "save",
  ]);
  const [loggedOut] = odoo.published;
  assert.equal(loggedOut.name, "odoo.auth.v2.logged_out");
  assert.equal(loggedOut.uid, 7);
  assert.equal(
    loggedOut.constructor.requiresSession,
    false,
    "it never waits for a session",
  );
});

test("OdooLoggedOut reaches its handler, which has Odoo's client forget the user — twice the same", async () => {
  const odoo = odooWith();
  odoo.load("sincpro_mobile_odoo/entrypoints/queue/logged_out.handler.ts");
  const { OdooLoggedOutEvent } = odoo.load(
    "sincpro_mobile_odoo/domain/auth/events.ts",
  );
  const subscriber = new Subscriber("test").addBus(odoo.odooBoundedContext);
  assert.equal(
    subscriber.eventTypeOf("odoo.auth.v2.logged_out"),
    OdooLoggedOutEvent,
  );

  const event = Object.assign(new OdooLoggedOutEvent(), { uid: 7 });
  const [handled] = await subscriber.handle(event);
  assert.equal(handled.boundedContext, "odoo/OnOdooLoggedOut");
  await subscriber.handle(event);
  assert.deepEqual(odoo.calls, ["cleanCredentials", "cleanCredentials"]);
});

test("a logout that arrives after someone signed in again forgets nobody", async () => {
  const odoo = odooWith({ keptSession: { uid: 8 } });
  odoo.load("sincpro_mobile_odoo/entrypoints/queue/logged_out.handler.ts");
  const { OdooLoggedOutEvent } = odoo.load(
    "sincpro_mobile_odoo/domain/auth/events.ts",
  );
  const [handled] = await new Subscriber("test")
    .addBus(odoo.odooBoundedContext)
    .handle(Object.assign(new OdooLoggedOutEvent(), { uid: 7 }));
  assert.ok(!("error" in handled));
  assert.deepEqual(odoo.calls, []);
});

test("without a session kept, the app's session is not restored", async () => {
  const odoo = odooWith();
  const { CommandRestoreSession } = odoo.load(
    "sincpro_mobile_odoo/services/session/restore_session.feature.ts",
  );
  assert.equal(
    await odoo.odooBoundedContext.execute(new CommandRestoreSession()),
    null,
  );
  assert.ok(!odoo.calls.includes("restored"));

  const signedIn = odooWith({
    keptSession: {
      uid: 7,
      user: "ana",
      db: "db",
      server: "https://odoo.example.com",
      companyId: 1,
      companyIds: [1],
    },
  });
  const restore = signedIn.load(
    "sincpro_mobile_odoo/services/session/restore_session.feature.ts",
  );
  const session = await signedIn.odooBoundedContext.execute(
    new restore.CommandRestoreSession(),
  );
  assert.equal(session.uid, 7);
  assert.ok(signedIn.calls.includes("restored"));
});

test("a missing credential or a different server never restores the local profile", async () => {
  for (const options of [
    {
      secret: null,
      keptSession: {
        user: "a",
        server: "https://odoo.example.com",
        db: "db",
        uid: 5,
      },
    },
    {
      keptSession: {
        user: "a",
        server: "https://elsewhere.invalid",
        db: "db",
        uid: 5,
      },
    },
    {
      keptSession: {
        user: "a",
        server: "https://odoo.example.com",
        db: "other",
        uid: 5,
      },
    },
  ]) {
    const odoo = odooWith(options);
    const { CommandRestoreSession } = odoo.load(
      "sincpro_mobile_odoo/services/session/restore_session.feature.ts",
    );
    assert.equal(
      await odoo.odooBoundedContext.execute(new CommandRestoreSession()),
      null,
    );
    assert.ok(!odoo.calls.includes("restored"));
    assert.ok(!odoo.calls.includes("setUser"));
  }
});

test("failed profile persistence removes the new secret and leaves the client signed out", async () => {
  const odoo = odooWith();
  odoo.dependencies.sessions.save = async () => {
    throw Error("disk full");
  };
  const { CommandLogin } = odoo.load(
    "sincpro_mobile_odoo/services/session/login.feature.ts",
  );
  await assert.rejects(
    odoo.odooBoundedContext.execute(
      new CommandLogin("ana@example.com", "s3cret"),
    ),
    /disk full/,
  );
  assert.ok(odoo.calls.includes("clearSecret"));
  assert.ok(odoo.calls.includes("cleanCredentials"));
  assert.ok(!odoo.calls.includes("authenticated"));
  assert.equal(odoo.published.length, 0);
});

test("a failed login hook rolls back the session without resetting the app database", async () => {
  const odoo = odooWith();
  odoo.dependencies.appSession.authenticateSession = async () => {
    throw Error("hook failed");
  };
  odoo.dependencies.appSession.unauthenticateSession = async (clean) => {
    assert.equal(clean, false);
    odoo.calls.push("stopped");
  };
  const { CommandLogin } = odoo.load(
    "sincpro_mobile_odoo/services/session/login.feature.ts",
  );
  await assert.rejects(
    odoo.odooBoundedContext.execute(
      new CommandLogin("ana@example.com", "s3cret"),
    ),
    /hook failed/,
  );
  assert.ok(odoo.calls.includes("clearSession"));
  assert.ok(odoo.calls.includes("clearSecret"));
  assert.ok(odoo.calls.includes("stopped"));
  assert.equal(odoo.published.length, 0);
});
test("a retained local account blocks server replacement and deletion", async () => {
  const odoo = odooWith({ keptSession: { uid: 7 } });
  const { CommandSaveServer } = odoo.load(
    "sincpro_mobile_odoo/services/server/save_server.feature.ts",
  );
  const { CommandDeleteServer } = odoo.load(
    "sincpro_mobile_odoo/services/server/delete_server.feature.ts",
  );
  for (const command of [
    new CommandSaveServer({ server: "elsewhere.invalid", database: "other" }),
    new CommandDeleteServer(),
  ])
    await assert.rejects(
      odoo.odooBoundedContext.execute(command),
      /servidor actual/,
    );
  assert.deepEqual(odoo.calls, []);
});
test("a failed activation preserves the offline owner and clears credentials even when shutdown fails", async () => {
  const odoo = odooWith({
    keptSession: { uid: 7, db: "db", user: "ana@example.com", companyId: 1 },
  });
  const { CommandLogin } = odoo.load(
    "sincpro_mobile_odoo/services/session/login.feature.ts",
  );
  odoo.dependencies.appSession.authenticateSession = async () => {
    throw Error("activation");
  };
  odoo.dependencies.appSession.unauthenticateSession = async () => {
    throw Error("shutdown");
  };
  await assert.rejects(
    odoo.odooBoundedContext.execute(
      new CommandLogin("ana@example.com", "s3cret"),
    ),
  );
  assert.ok(odoo.calls.includes("clearSecret"));
  assert.ok(!odoo.calls.includes("clearSession"));
  assert.ok(odoo.calls.includes("cleanCredentials"));
});

test("the adapter accepts Odoo company references and refuses another user's profile", async () => {
  const { UserAdapter } = createSourceLoader()(
    "sincpro_mobile_odoo/adapters/odoo/user.adapter.ts",
  );
  const profile = (row) =>
    UserAdapter.getProfile(7, {
      queryModel: async () => ({ length: 1, records: [row] }),
    });
  const user = { id: 7, name: "Ana", login: "ana", company_ids: [1, 2] };
  for (const company_id of [
    1,
    [1, "Company"],
    { id: 1, display_name: "Company" },
  ]) {
    const result = await profile({ ...user, company_id });
    assert.equal(result.company_id[0], 1);
    assert.equal(result.name, "Ana");
  }
  for (const invalid of [
    { id: 8 },
    { company_id: false },
    { company_ids: [2] },
    { company_ids: ["1"] },
  ])
    await assert.rejects(profile({ ...user, company_id: 1, ...invalid }));
});

test("restoration binds the cached uid to the next online authentication", async () => {
  const odoo = odooWith({
    keptSession: {
      user: "ana",
      server: "https://odoo.example.com",
      uid: 7,
      db: "db",
      companyId: 2,
      companyIds: [2],
    },
  });
  let restored;
  odoo.dependencies.odoo.setUser = (...args) => {
    restored = args;
  };
  const { CommandRestoreSession } = odoo.load(
    "sincpro_mobile_odoo/services/session/restore_session.feature.ts",
  );
  await odoo.odooBoundedContext.execute(new CommandRestoreSession());
  assert.deepEqual(restored, ["ana", "test-secret", 7]);
});

test("logout still stops the app session if deleting the device secret fails", async () => {
  const odoo = odooWith({ keptSession: { uid: 7 } });
  const { CommandLogout } = odoo.load(
    "sincpro_mobile_odoo/services/session/logout.feature.ts",
  );
  odoo.dependencies.credentials.clear = async () => {
    throw new Error("secure store unavailable");
  };
  await assert.rejects(
    odoo.odooBoundedContext.execute(new CommandLogout()),
    /secure store unavailable/,
  );
  assert.deepEqual(odoo.calls, ["cleanCredentials", "save", "unauthenticated"]);
  assert.equal(odoo.published.length, 0);
});

test("a repeated logout without an Odoo profile never resets the host or emits a fictitious user", async () => {
  const odoo = odooWith();
  const { CommandLogout } = odoo.load(
    "sincpro_mobile_odoo/services/session/logout.feature.ts",
  );
  await odoo.odooBoundedContext.execute(new CommandLogout());
  assert.deepEqual(odoo.calls, ["cleanCredentials", "clearSecret"]);
  assert.equal(odoo.published.length, 0);
});

test("a malformed legacy server is repairable without unlocking the account or deleting pending work", async () => {
  const odoo = odooWith({
    keptSession: { uid: 7, db: "db", user: "ana@example.com" },
  });
  odoo.dependencies.servers.find = async () => ({
    server: "ftp://legacy.invalid",
    database: "db",
  });
  odoo.dependencies.odoo.clearServer = () => odoo.calls.push("clearServer");
  const { CommandServerParams } = odoo.load(
    "sincpro_mobile_odoo/services/server/server_params.feature.ts",
  );
  const { CommandRestoreSession } = odoo.load(
    "sincpro_mobile_odoo/services/session/restore_session.feature.ts",
  );
  const { CommandSaveServer } = odoo.load(
    "sincpro_mobile_odoo/services/server/save_server.feature.ts",
  );
  const run = (command) => odoo.odooBoundedContext.execute(command);
  assert.equal(await run(new CommandServerParams()), null);
  assert.equal(await run(new CommandRestoreSession()), null);
  await assert.rejects(
    run(
      new CommandSaveServer({ server: "example.invalid", database: "other" }),
    ),
  );
  await run(
    new CommandSaveServer({ server: "example.invalid", database: "db" }),
  );
  assert.deepEqual(odoo.calls, ["clearServer", "updateServer", "setServer"]);
});

test("server repair cannot replace a known origin or bypass a storage failure", async () => {
  const odoo = odooWith({
    keptSession: { uid: 7, db: "db", server: "https://original.invalid" },
  });
  const { CommandSaveServer } = odoo.load(
    "sincpro_mobile_odoo/services/server/save_server.feature.ts",
  );
  const run = (server) =>
    odoo.odooBoundedContext.execute(
      new CommandSaveServer({ server, database: "db" }),
    );
  odoo.dependencies.servers.find = async () => null;
  await assert.rejects(run("other.invalid"));
  odoo.dependencies.servers.find = async () => {
    throw Error("disk unavailable");
  };
  await assert.rejects(run("original.invalid"), /disk unavailable/);
  assert.deepEqual(odoo.calls, []);
});

test("an interrupted logout survives a restart even when both cleanup steps fail", async () => {
  const profile = {
    uid: 7,
    user: "ana@example.com",
    db: "db",
    server: "https://odoo.example.com",
  };
  const odoo = odooWith({ keptSession: profile });
  let persisted = JSON.stringify(profile);
  odoo.dependencies.sessions.save = async (session) => {
    persisted = JSON.stringify(session);
  };
  odoo.dependencies.credentials.clear = async () => {
    throw Error("keychain");
  };
  odoo.dependencies.appSession.unauthenticateSession = async () => {
    throw Error("shutdown");
  };
  const { CommandLogout } = odoo.load(
    "sincpro_mobile_odoo/services/session/logout.feature.ts",
  );
  await assert.rejects(
    odoo.odooBoundedContext.execute(new CommandLogout()),
    (error) =>
      error instanceof AggregateError &&
      error.errors.map((e) => e.message).join(",") === "keychain,shutdown",
  );
  const restart = odooWith({ keptSession: JSON.parse(persisted) });
  const { CommandRestoreSession } = restart.load(
    "sincpro_mobile_odoo/services/session/restore_session.feature.ts",
  );
  await assert.rejects(
    restart.odooBoundedContext.execute(new CommandRestoreSession()),
    /cierre de sesión/,
  );
  assert.ok(!restart.calls.includes("restored"));
  assert.ok(!restart.calls.includes("setUser"));
});

test("a legacy profile without a verified origin cannot be claimed by a different login with the same numeric id", async () => {
  const odoo = odooWith({
    keptSession: { uid: 7, db: "db", user: "original@example.com" },
  });
  const { CommandLogin } = odoo.load(
    "sincpro_mobile_odoo/services/session/login.feature.ts",
  );
  await assert.rejects(
    odoo.odooBoundedContext.execute(
      new CommandLogin("ana@example.com", "s3cret"),
    ),
    /cuenta/,
  );
  assert.ok(!odoo.calls.includes("storeSecret"));
  assert.ok(!odoo.calls.includes("authenticated"));
});

test("logout preserves pending work and binds the installation to its original company", async () => {
  const profile = {
    uid: 7,
    server: "https://odoo.example.com",
    user: "ana@example.com",
    companyId: 2,
    db: "db",
  };
  const odoo = odooWith({ keptSession: profile });
  const { CommandLogout } = odoo.load(
    "sincpro_mobile_odoo/services/session/logout.feature.ts",
  );
  const { CommandLogin } = odoo.load(
    "sincpro_mobile_odoo/services/session/login.feature.ts",
  );
  const { CommandRestoreSession } = odoo.load(
    "sincpro_mobile_odoo/services/session/restore_session.feature.ts",
  );
  const resets = [];
  odoo.dependencies.appSession.unauthenticateSession = async (clean = true) =>
    resets.push(clean);
  await odoo.odooBoundedContext.execute(new CommandLogout());
  assert.deepEqual(resets, [false]);
  assert.equal(profile.signedOut, true);
  assert.equal(
    await odoo.odooBoundedContext.execute(new CommandRestoreSession()),
    null,
  );
  await assert.rejects(
    odoo.odooBoundedContext.execute(new CommandLogin(profile.user, "s3cret")),
    /empresa/,
  );
  assert.ok(!odoo.calls.includes("authenticated"));
  assert.ok(!odoo.calls.includes("restored"));
});

test("a retained profile without a verified company cannot start another company's queue", async () => {
  for (const companyId of [0, undefined]) {
    const odoo = odooWith({
      keptSession: {
        uid: 7,
        db: "db",
        server: "https://odoo.example.com",
        user: "ana@example.com",
        companyId,
        companyIds: [1],
      },
    });
    const { CommandRestoreSession } = odoo.load(
      "sincpro_mobile_odoo/services/session/restore_session.feature.ts",
    );
    const { CommandLogin } = odoo.load(
      "sincpro_mobile_odoo/services/session/login.feature.ts",
    );
    assert.equal(
      await odoo.odooBoundedContext.execute(new CommandRestoreSession()),
      null,
    );
    await assert.rejects(
      odoo.odooBoundedContext.execute(
        new CommandLogin("ana@example.com", "s3cret"),
      ),
      /empresa/,
    );
    assert.ok(!odoo.calls.includes("restored"));
    assert.ok(!odoo.calls.includes("authenticated"));
  }
});
