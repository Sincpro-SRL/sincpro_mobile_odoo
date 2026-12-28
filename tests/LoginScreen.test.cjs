const assert = require("node:assert/strict");
const { afterEach, mock, test } = require("node:test");
const React = require("react");
const { createRoot } = require("test-renderer");

const { createSourceLoader } = require("./load-source.cjs");

const { act } = React;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const mounted = [];

afterEach(async () => {
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
});

function setup(serverParams = null) {
  const actions = {
    onConfigureServer: mock.fn(),
    onResetAccount: mock.fn(),
    onBack: mock.fn(),
  };
  const odoo = {
    session: null,
    serverParams,
    authIsLoading: false,
    authError: null,
    login: mock.fn(),
    setServerParams: mock.fn(async (server) => {
      odoo.serverParams = server;
    }),
  };
  const toast = { danger: mock.fn(), success: mock.fn() };
  const load = createSourceLoader({
    "@sincpro/mobile-odoo/entrypoints/ui/context": { useOdoo: () => odoo },
    "@sincpro/mobile-odoo/ui/components/organisms": {
      get LoginForm() {
        return load("sincpro_mobile_odoo/ui/components/organisms/LoginForm.tsx")
          .default;
      },
    },
    "@sincpro/mobile-ui/Actions": {
      Actions: { Button: "Button" },
    },
    "@sincpro/mobile-ui/Form": {
      Form: {
        Input: "Input",
        Button: "Button",
      },
    },
    "@sincpro/mobile-ui/Typography": { Typography: { Text: "Text" } },
    "@sincpro/mobile-ui/Feedback": {
      Feedback: { Banner: "Banner" },
      useToast: () => toast,
    },
    "@sincpro/mobile-ui/views/AuthFormView": (props) =>
      React.createElement("AuthFormView", props, props.FormNode),
    "react-native": {
      View: "View",
      TouchableOpacity: "TouchableOpacity",
      Alert: { alert: mock.fn() },
    },
  });
  return {
    odoo,
    toast,
    actions,
    LoginScreen: load("sincpro_mobile_odoo/ui/screens/login/login.tsx")
      .LoginScreen,
    ServerScreen: load("sincpro_mobile_odoo/ui/screens/server/server.tsx")
      .default,
    ResetAccount: load(
      "sincpro_mobile_odoo/ui/components/organisms/ResetAccount.tsx",
    ).default,
    LoginForm: load("sincpro_mobile_odoo/ui/components/organisms/LoginForm.tsx")
      .default,
  };
}

async function mount(Component, props = {}) {
  const renderer = createRoot();
  await act(async () => {
    renderer.render(React.createElement(Component, props));
  });
  mounted.push(renderer);
  return renderer;
}

function nodes(renderer, type) {
  return renderer.container.queryAll((instance) => instance.type === type);
}

function node(renderer, type) {
  const matches = nodes(renderer, type);
  assert.equal(matches.length, 1, `Expected one ${type}`);
  return matches[0];
}

// Login fields are Form.Input, told apart by their label.
const FIELDS = ["Usuario", "Contraseña"];

function field(renderer, label) {
  const matches = nodes(renderer, "Input").filter(
    (input) => input.props.label === label,
  );
  assert.equal(matches.length, 1, `Expected one ${label} input`);
  return matches[0];
}

test("without a server, login inputs are disabled and informational; configuration is the primary action", async () => {
  const fixture = setup();
  fixture.odoo.authError = "Old authentication error";
  fixture.odoo.authIsLoading = true;
  const renderer = await mount(fixture.LoginScreen, fixture.actions);
  for (const label of FIELDS) {
    const input = field(renderer, label);
    assert.equal(input.props.editable, false);
    assert.deepEqual(input.props.accessibilityState, { disabled: true });
    assert.equal(input.props.error, undefined);
    await act(async () => input.props.onBlur());
    assert.equal(field(renderer, label).props.error, undefined);
  }
  const fieldGroup = nodes(renderer, "View").find(
    (view) => view.props.pointerEvents === "none",
  );
  assert.equal(fieldGroup.props.className, "opacity-50");
  assert.equal(node(renderer, "Banner").props.tone, "info");
  assert.equal(nodes(renderer, "TouchableOpacity").length, 0);
  assert.ok(
    !nodes(renderer, "Text").some(
      (text) => text.props.children === "Old authentication error",
    ),
  );
  const button = node(renderer, "Button");
  assert.equal(button.props.title, "Configurar servidor");
  assert.equal(button.props.loading, false);
  assert.ok(!button.props.disabled);
  await act(async () => button.props.onPress());
  assert.equal(fixture.actions.onConfigureServer.mock.callCount(), 1);
  assert.equal(fixture.odoo.login.mock.callCount(), 0);
});

test("server configuration saves and returns to login with enabled inputs, preserving layout and routes", async () => {
  const fixture = setup();
  const logoSource = { uri: "test-logo" };
  const background = { surface: "brand" };
  const props = { logoSource, background, ...fixture.actions };
  const loginRenderer = await mount(fixture.LoginScreen, props);
  const layout = node(loginRenderer, "AuthFormView");
  assert.equal(layout.props.logoSource, logoSource);
  assert.equal(layout.props.background, background);
  assert.equal(nodes(loginRenderer, "AuthFormView").length, 1);
  await act(async () => node(loginRenderer, "Button").props.onPress());
  assert.equal(fixture.actions.onConfigureServer.mock.callCount(), 1);

  const serverRenderer = await mount(fixture.ServerScreen, props);
  const serverFields = nodes(serverRenderer, "Input");
  await act(async () => {
    serverFields[0].props.onChangeText("https://server.invalid");
    serverFields[1].props.onChangeText("test");
  });
  await act(async () => node(serverRenderer, "Button").props.onPress());
  assert.deepEqual(fixture.odoo.setServerParams.mock.calls[0].arguments, [
    { server: "https://server.invalid", database: "test" },
  ]);
  assert.equal(fixture.actions.onBack.mock.callCount(), 1);

  await act(async () =>
    loginRenderer.render(React.createElement(fixture.LoginScreen, props)),
  );
  assert.equal(nodes(loginRenderer, "Banner").length, 0);
  for (const label of FIELDS) {
    const input = field(loginRenderer, label);
    assert.equal(input.props.editable, true);
    assert.equal(input.props.look, "outline");
    assert.equal(input.props.error, undefined);
  }
  // The password keeps PasswordInput's behavior: hidden text and no autofill.
  const password = field(loginRenderer, "Contraseña");
  assert.equal(password.props.secure, true);
  assert.equal(password.props.autoComplete, "off");
  assert.equal(password.props.importantForAutofill, "no");
  assert.equal(node(loginRenderer, "Button").props.title, "Ingresar");
  const links = nodes(loginRenderer, "TouchableOpacity");
  await act(async () => {
    links[0].props.onPress();
    links[1].props.onPress();
  });
  assert.equal(fixture.actions.onConfigureServer.mock.callCount(), 2);
  assert.equal(fixture.actions.onResetAccount.mock.callCount(), 1);
});

test("required errors appear only after touching each field and revalidate on change", async () => {
  const fixture = setup({ server: "https://server.invalid", database: "test" });
  const renderer = await mount(fixture.LoginScreen, fixture.actions);
  const email = () => field(renderer, "Usuario");
  const password = () => field(renderer, "Contraseña");
  assert.equal(email().props.error, undefined);
  assert.equal(password().props.error, undefined);
  await act(async () => email().props.onChangeText(""));
  assert.equal(email().props.error, undefined);
  await act(async () => email().props.onBlur());
  assert.equal(email().props.error, "El correo es requerido");
  assert.equal(password().props.error, undefined);
  await act(async () => email().props.onChangeText("test-user"));
  assert.equal(email().props.error, undefined);
  await act(async () => password().props.onBlur());
  assert.equal(password().props.error, "La contraseña es requerida");
  await act(async () => password().props.onChangeText("test-password"));
  assert.equal(password().props.error, undefined);
  await act(async () => node(renderer, "Button").props.onPress());
  assert.deepEqual(fixture.odoo.login.mock.calls[0].arguments, [
    "test-user",
    "test-password",
  ]);
});

test("submitting an untouched configured form validates both fields without logging in", async () => {
  const fixture = setup({ server: "https://server.invalid", database: "test" });
  const renderer = await mount(fixture.LoginScreen, fixture.actions);
  await act(async () => node(renderer, "Button").props.onPress());
  assert.equal(
    field(renderer, "Usuario").props.error,
    "El correo es requerido",
  );
  assert.equal(
    field(renderer, "Contraseña").props.error,
    "La contraseña es requerida",
  );
  assert.equal(fixture.odoo.login.mock.callCount(), 0);
});

test("configured login preserves authentication errors and loading feedback", async () => {
  const fixture = setup({ server: "https://server.invalid", database: "test" });
  fixture.odoo.authError = "Invalid credentials";
  fixture.odoo.authIsLoading = true;
  const renderer = await mount(fixture.LoginScreen, fixture.actions);
  assert.equal(node(renderer, "Button").props.loading, true);
  assert.ok(
    nodes(renderer, "Text").some(
      (text) => text.props.children === "Invalid credentials",
    ),
  );
});

test("a host without recovery shows only the configured server link", async () => {
  const fixture = setup({
    server: "https://example.invalid",
    database: "test",
  });
  const view = await mount(fixture.LoginScreen, {
    onConfigureServer: fixture.actions.onConfigureServer,
  });
  const link = node(view, "TouchableOpacity");
  await act(async () => link.props.onPress());
  assert.equal(fixture.actions.onConfigureServer.mock.callCount(), 1);
});

test("a rejected server change keeps the form open", async () => {
  const fixture = setup();
  fixture.odoo.setServerParams.mock.mockImplementation(async () => {
    throw Error("disk full");
  });
  const view = await mount(fixture.ServerScreen, fixture.actions);
  const fields = nodes(view, "Input");
  await act(async () => {
    fields[0].props.onChangeText("https://example.invalid");
    fields[1].props.onChangeText("db");
  });
  await act(async () => node(view, "Button").props.onPress());
  assert.equal(fixture.odoo.setServerParams.mock.callCount(), 1);
  assert.equal(fixture.actions.onBack.mock.callCount(), 0);
});
test("recovery requires a valid address and allows retry before declaring success", async () => {
  const { ResetAccount, actions } = setup();
  const send = mock.fn(async () => {
    throw Error("network");
  });
  const view = await mount(ResetAccount, {
    onRequestReset: send,
    onBack: actions.onBack,
  });
  const submit = () => act(async () => node(view, "Button").props.onPress());
  await submit();
  assert.equal(send.mock.callCount(), 0);
  await act(async () =>
    field(view, "Correo").props.onChangeText(" ana@example.com "),
  );
  await submit();
  assert.deepEqual(send.mock.calls[0].arguments, ["ana@example.com"]);
  assert.equal(node(view, "Button").props.title, "Restablecer");
  send.mock.mockImplementation(async () => {});
  await submit();
  assert.equal(nodes(view, "Input").length, 0);
  assert.equal(actions.onBack.mock.callCount(), 0);
  await submit();
  assert.equal(actions.onBack.mock.callCount(), 1);
});
test("onSaved receives the same canonical server as the client", async () => {
  const { ServerScreen } = setup();
  const onSaved = mock.fn();
  const view = await mount(ServerScreen, { onSaved });
  await act(async () => {
    field(view, "Servidor").props.onChangeText(" example.invalid/ ");
    field(view, "Base de datos").props.onChangeText(" db ");
  });
  await act(async () => node(view, "Button").props.onPress());
  assert.deepEqual(onSaved.mock.calls[0].arguments, [
    { server: "https://example.invalid", database: "db" },
  ]);
});

test("invalid URLs explain how to correct them before storage", async () => {
  const { ServerScreen, toast, odoo } = setup();
  const view = await mount(ServerScreen);
  await act(async () => {
    field(view, "Servidor").props.onChangeText("ftp://example.invalid");
    field(view, "Base de datos").props.onChangeText("demo");
  });
  await act(async () => node(view, "Button").props.onPress());
  assert.match(toast.danger.mock.calls[0].arguments[0], /HTTP/);
  assert.equal(odoo.setServerParams.mock.callCount(), 0);
});
