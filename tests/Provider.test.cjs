const { test } = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { createRoot } = require("test-renderer");
const { createSourceLoader } = require("./load-source.cjs");
const { act } = React;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
class LogoutPendingError extends Error {}
async function mount(t, handle) {
  const calls = [];
  const commandNames = [
    "CommandLogin",
    "CommandLogout",
    "CommandSaveServer",
    "CommandDeleteServer",
    "CommandServerParams",
    "CommandRestoreSession",
  ];
  const commands = Object.fromEntries(
    commandNames.map((name) => [
      name,
      class {
        name = name;
      },
    ]),
  );
  const load = createSourceLoader({
    "@sincpro/mobile-odoo/domain/auth/credentials": { LogoutPendingError },
    "@sincpro/mobile-odoo/services": {
      ...commands,
      odooBoundedContext: {
        execute: async (command) => {
          calls.push(command.name);
          if (command.name === "CommandServerParams")
            return { server: "https://a.invalid", database: "db" };
          return handle(command.name);
        },
      },
    },
  });
  const { OdooProvider, useOdoo } = load(
    "sincpro_mobile_odoo/entrypoints/ui/context.tsx",
  );
  let current;
  function Probe() {
    current = useOdoo();
    return null;
  }
  const root = createRoot();
  await act(async () =>
    root.render(
      React.createElement(OdooProvider, {}, React.createElement(Probe)),
    ),
  );
  t.after(async () => act(async () => root.unmount()));
  return {
    calls,
    get state() {
      return current;
    },
  };
}
test("startup is separate from login progress and a failed restoration can be retried", async (t) => {
  const result = Promise.withResolvers();
  let first = true;
  const fixture = await mount(t, async () => {
    if (first) {
      first = false;
      return result.promise;
    }
    return { uid: 4 };
  });
  assert.equal(fixture.state.restoration, "restoring");
  assert.equal(fixture.state.authIsLoading, false);
  await act(async () => result.reject(Error("database unavailable")));
  assert.equal(fixture.state.restoration, "failed");
  assert.ok(fixture.state.authError);
  await act(async () => fixture.state.retryRestore());
  assert.equal(fixture.state.restoration, "ready");
  assert.equal(fixture.state.session.uid, 4);
  assert.equal(fixture.state.authError, null);
});
test("a second gesture cannot race a login or switch its server", async (t) => {
  const result = Promise.withResolvers();
  const fixture = await mount(t, async (name) =>
    name === "CommandLogin" ? result.promise : null,
  );
  assert.equal(fixture.state.restoration, "ready");
  let pending;
  await act(async () => {
    pending = fixture.state.login("ana", "pass");
    assert.equal(await fixture.state.login("other", "pass"), false);
    await assert.rejects(
      fixture.state.setServerParams({
        server: "other.invalid",
        database: "db",
      }),
    );
  });
  assert.equal(fixture.state.authIsLoading, true);
  await act(async () => {
    result.resolve({ uid: 1 });
    await pending;
  });
  assert.equal(fixture.state.session.uid, 1);
  assert.equal(
    fixture.calls.filter((name) => name === "CommandLogin").length,
    1,
  );
  await act(async () => {
    await fixture.state.logout();
  });
  assert.equal(fixture.state.session, null);
});
test("a partial logout never leaves a protected session on screen", async (t) => {
  const fixture = await mount(t, async (name) => {
    if (name === "CommandLogout") throw Error("failed to publish logout");
    return { uid: 4 };
  });
  await act(async () => {
    assert.equal(await fixture.state.logout(), false);
  });
  assert.equal(fixture.state.session, null);
  assert.equal(fixture.state.restoration, "failed");
  assert.ok(fixture.state.authError);
});
test("a standalone profile asks before signing out without losing offline work without an extra provider", async (t) => {
  let accept = false;
  let calls = 0;
  const load = createSourceLoader({
    "@sincpro/mobile/entrypoints/ui/common_provider": { useCommon: () => ({}) },
    "@sincpro/mobile-odoo/entrypoints/ui/context": {
      useOdoo: () => ({
        session: { uid: 7 },
        logout: async () => {
          calls++;
        },
      }),
    },
    "@sincpro/mobile-ui/Dialog/Confirmation.context": {
      useConfirmationContext: () => {
        throw new Error("No confirmation provider in AppShell");
      },
    },
    "@sincpro/mobile-ui/Dialog": {
      requestConfirmation: async (options) => {
        assert.equal(options.destructive, false);
        assert.match(options.message, /sin enviar/);
        return accept;
      },
    },
  });
  const { ProfileProvider, useProfile } = load(
    "sincpro_mobile_odoo/ui/screens/profile/profile.context.tsx",
  );
  let profile;
  function Probe() {
    profile = useProfile();
    return null;
  }
  const root = createRoot();
  t.after(async () => act(async () => root.unmount()));
  await act(async () =>
    root.render(
      React.createElement(ProfileProvider, {}, React.createElement(Probe)),
    ),
  );
  await profile.handleLogout();
  assert.equal(calls, 0);
  accept = true;
  await profile.handleLogout();
  assert.equal(calls, 1);
});

test("retry after a failed logout finishes logout instead of restoring the previous account", async (t) => {
  let attempts = 0;
  const fixture = await mount(t, async (name) => {
    if (name === "CommandLogout" && ++attempts === 1) throw Error("locked");
    if (name === "CommandRestoreSession") return { uid: 7 };
  });
  await act(async () => {
    assert.equal(await fixture.state.logout(), false);
  });
  await act(async () => fixture.state.retryRestore());
  assert.equal(attempts, 2);
  assert.equal(fixture.state.session, null);
  assert.equal(fixture.state.restoration, "ready");
  assert.equal(
    fixture.calls.filter((name) => name === "CommandRestoreSession").length,
    1,
  );
});

test("startup retry finishes a logout interrupted by a previous process", async (t) => {
  const fixture = await mount(t, async (name) => {
    if (name === "CommandRestoreSession") throw new LogoutPendingError();
  });
  assert.equal(fixture.state.restoration, "failed");
  await act(async () => fixture.state.retryRestore());
  assert.equal(fixture.state.restoration, "ready");
  assert.equal(fixture.state.session, null);
  assert.equal(fixture.state.serverParams.database, "db");
  assert.equal(fixture.calls.at(-1), "CommandLogout");
});
