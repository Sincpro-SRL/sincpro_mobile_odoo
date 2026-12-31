const assert = require("node:assert/strict");
const { mock, test } = require("node:test");
const axios = require("axios");

const framework = require("@sincpro/client-framework");

const { createSourceLoader } = require("./load-source.cjs");

const exceptions = createSourceLoader()(
  "node_modules/@sincpro/mobile/dist/exceptions.js",
);
const online = { isConnected: true, isInternetReachable: true, type: "WIFI" };
const offline = {
  isConnected: false,
  isInternetReachable: false,
  type: "NONE",
};
const methods = {
  http: (client) =>
    client.httpRequest({
      method: "GET",
      url: "https://server.invalid",
      timeout: 1234,
    }),
  server: (client) =>
    client.httpRequestToServer("GET", "/health", undefined, {}, 1234),
  rpc: (client) => client.call("common", "version", []),
};

function setup(statuses = [online]) {
  let statusIndex = 0;
  const getStatus = mock.fn(async () => {
    const status = statuses[Math.min(statusIndex++, statuses.length - 1)];
    if (status instanceof Error) throw status;
    return status;
  });
  const transport = mock.fn(async () => ({
    status: 200,
    data: { result: 42 },
  }));
  const emit = mock.fn();
  const warn = mock.fn();
  const logger = { warn, info: mock.fn(), debug: mock.fn() };
  const load = createSourceLoader({
    "@sincpro/client-framework": { ...framework, loggerAdapter: logger },
    "@sincpro/mobile/adapters/Network.adapter": {
      networkAdapter: { getStatus },
    },
    "@sincpro/mobile/domain/events": {
      InternetIsDownEvent: { eventName: "offline" },
      InternetIsUpEvent: { eventName: "online" },
    },
    "@sincpro/mobile/exceptions": exceptions,
    "@sincpro/mobile/infrastructure/logger": {
      errorAttributes: (error) => ({ error: String(error) }),
    },
    "@sincpro/mobile/infrastructure/ui/UIEventBus": { UIEventBus: { emit } },
    axios: {
      isAxiosError: axios.isAxiosError,
      create: () => ({ post: transport, request: transport }),
      request: transport,
    },
  });
  const { OdooClient } = load(
    "sincpro_mobile_odoo/infrastructure/OdooClient.ts",
  );
  const client = new OdooClient();
  client.setServer({ server: "https://server.invalid", database: "test" });
  client.setUser("test", "test");
  return { client, transport, getStatus, emit, warn, logger };
}

function emitted(fixture, name) {
  return fixture.emit.mock.calls.filter((call) => call.arguments[0] === name)
    .length;
}

for (const [method, request] of Object.entries(methods)) {
  for (const code of ["ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT"]) {
    test(`${method}: ${code} with Internet active rejects without forcing offline`, async () => {
      const fixture = setup();
      const original = new axios.AxiosError("Transport failed", code);
      fixture.transport.mock.mockImplementation(async () => {
        throw original;
      });
      await assert.rejects(request(fixture.client), (error) => {
        assert.ok(error instanceof exceptions.RepeatableFailure);
        assert.ok(!(error instanceof exceptions.DomainNetworkError));
        assert.equal(error.cause, original);
        assert.equal(error.code, code);
        assert.match(
          error.message,
          code === "ERR_NETWORK" ? /servidor/ : /Tiempo de espera/,
        );
        return true;
      });
      const timedOut = fixture.warn.mock.calls.filter((call) =>
        /timed out/.test(call.arguments[0]),
      );
      assert.equal(timedOut.length > 0, code !== "ERR_NETWORK");
      if (code !== "ERR_NETWORK") {
        assert.equal(
          timedOut[0].arguments[1].timeout_ms,
          method === "rpc" ? 35000 : 1234,
        );
      }
      assert.equal(emitted(fixture, "offline"), 0);
      assert.equal(fixture.transport.mock.callCount(), 1);
      assert.equal(fixture.getStatus.mock.callCount(), 2);
    });
  }

  test(`${method}: adapter-confirmed offline blocks transport`, async () => {
    for (const status of [
      offline,
      { isConnected: true, isInternetReachable: false, type: "WIFI" },
      { isConnected: false, isInternetReachable: null, type: "NONE" },
    ]) {
      const fixture = setup([status]);
      await assert.rejects(request(fixture.client), /Sin conexión a Internet/);
      assert.equal(emitted(fixture, "offline"), 1);
      assert.equal(emitted(fixture, "online"), 0);
      assert.equal(fixture.transport.mock.callCount(), 0);
    }
  });

  test(`${method}: connectivity lost during transport is confirmed before offline`, async () => {
    const fixture = setup([online, offline]);
    fixture.transport.mock.mockImplementation(async () => {
      throw new axios.AxiosError("Network Error", "ERR_NETWORK");
    });
    await assert.rejects(request(fixture.client), /Sin conexión a Internet/);
    assert.equal(fixture.getStatus.mock.callCount(), 2);
    assert.equal(emitted(fixture, "offline"), 1);
  });

  test(`${method}: unknown connectivity permits requests without inventing network events`, async () => {
    for (const status of [
      { isConnected: true, isInternetReachable: null, type: "WIFI" },
      { isConnected: false, isInternetReachable: null, type: "UNKNOWN" },
    ]) {
      const fixture = setup([status]);
      await request(fixture.client);
      assert.equal(fixture.transport.mock.callCount(), 1);
      assert.equal(fixture.emit.mock.callCount(), 0);
      fixture.transport.mock.mockImplementation(async () => {
        throw new axios.AxiosError("Network Error", "ERR_NETWORK");
      });
      await assert.rejects(
        request(fixture.client),
        /No se pudo conectar al servidor/,
      );
      assert.equal(fixture.emit.mock.callCount(), 0);
    }
  });

  test(`${method}: adapter failure is logged, but transport errors are not hidden`, async () => {
    const fixture = setup([new Error("Native network check failed")]);
    fixture.transport.mock.mockImplementation(async () => {
      throw new axios.AxiosError("Network Error", "ERR_NETWORK");
    });
    await assert.rejects(
      request(fixture.client),
      /No se pudo conectar al servidor/,
    );
    assert.equal(fixture.transport.mock.callCount(), 1);
    assert.equal(fixture.emit.mock.callCount(), 0);
    assert.ok(
      fixture.warn.mock.calls.some((call) =>
        /Could not determine/.test(call.arguments[0]),
      ),
    );
  });

  test(`${method}: HTTP API failures keep their existing error semantics and do not force offline`, async () => {
    const fixture = setup();
    const original = new axios.AxiosError(
      "Service unavailable",
      "ERR_BAD_RESPONSE",
      {},
      null,
      {
        status: 503,
        data: {},
      },
    );
    fixture.transport.mock.mockImplementation(async () => {
      throw original;
    });
    await assert.rejects(request(fixture.client), (error) => {
      if (method === "server") {
        assert.ok(error instanceof exceptions.DomainBackendError);
        assert.match(error.message, /503/);
        assert.equal(framework.failureOf(error).kind, "unavailable");
      } else {
        assert.equal(error, original);
      }
      return true;
    });
    assert.equal(emitted(fixture, "offline"), 0);
    assert.equal(fixture.getStatus.mock.callCount(), 1);
  });

  test(`${method}: non-Axios failures remain visible without forcing offline`, async () => {
    const fixture = setup();
    const original = new Error("Invalid URL");
    fixture.transport.mock.mockImplementation(async () => {
      throw original;
    });
    await assert.rejects(request(fixture.client), (error) => {
      assert.equal(error, original);
      return true;
    });
    assert.equal(emitted(fixture, "offline"), 0);
    assert.ok(fixture.warn.mock.callCount() > 0);
  });

  for (const code of ["ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT"]) {
    test(`${method}: ${code} is unavailable — the stored queue retries it — and never forces offline`, async () => {
      for (const status of [
        online,
        { isConnected: true, isInternetReachable: null, type: "WIFI" },
        { isConnected: false, isInternetReachable: null, type: "UNKNOWN" },
        new Error("Native network check failed"),
      ]) {
        const fixture = setup([status]);
        fixture.transport.mock.mockImplementation(async () => {
          throw new axios.AxiosError("Transport failed", code);
        });
        await assert.rejects(request(fixture.client), (error) => {
          const failure = framework.failureOf(error);
          assert.equal(failure.kind, "unavailable");
          assert.equal(failure.retryable, true);
          assert.notEqual(failure.reason, "NETWORK_DOWN");
          return true;
        });
        assert.equal(emitted(fixture, "offline"), 0);
        assert.equal(fixture.transport.mock.callCount(), 1);
      }
    });
  }

  test(`${method}: a confirmed offline phone fails NETWORK_DOWN, retried, and the screens hear it`, async () => {
    const fixture = setup([offline]);
    await assert.rejects(request(fixture.client), (error) => {
      const failure = framework.failureOf(error);
      assert.equal(failure.kind, "unavailable");
      assert.equal(failure.reason, "NETWORK_DOWN");
      return true;
    });
    assert.ok(emitted(fixture, "offline") > 0);
    assert.equal(fixture.transport.mock.callCount(), 0);
  });
}

for (const [name, code, type, kind] of [
  ["odoo.exceptions.UserError", 200, exceptions.DomainUserError, "domain"],
  [
    "odoo.exceptions.ValidationError",
    200,
    exceptions.DomainValidationError,
    "invalid",
  ],
  [
    "odoo.exceptions.AccessDenied",
    200,
    exceptions.DomainBackendError,
    "unauthenticated",
  ],
  [
    "odoo.exceptions.AccessError",
    200,
    exceptions.DomainBackendError,
    "permission_denied",
  ],
  [
    "odoo.exceptions.MissingError",
    200,
    exceptions.DomainBackendError,
    "not_found",
  ],
  ["builtins.KeyError", 200, exceptions.DomainBackendError, "internal"],
  [undefined, -32601, exceptions.DomainBackendError, "not_found"],
]) {
  test(`RPC: ${name ?? `code ${code}`} fails ${kind}`, async () => {
    const fixture = setup();
    fixture.transport.mock.mockImplementation(async () => ({
      data: {
        error: {
          code,
          message: "API error",
          data: { name, message: "API detail" },
        },
      },
    }));
    await assert.rejects(methods.rpc(fixture.client), (error) => {
      assert.ok(error instanceof type);
      assert.equal(error.message, "API detail");
      assert.equal(framework.failureOf(error).kind, kind);
      return true;
    });
    assert.equal(emitted(fixture, "offline"), 0);
  });
}

test("the circuit opens after five calls Odoo did not answer, and an answered error never opens it", async () => {
  const fixture = setup();
  fixture.transport.mock.mockImplementation(async () => {
    throw new axios.AxiosError("Transport failed", "ERR_NETWORK");
  });
  for (let call = 0; call < 5; call++) {
    await assert.rejects(
      methods.rpc(fixture.client),
      exceptions.RepeatableFailure,
    );
  }
  await assert.rejects(methods.rpc(fixture.client), (error) => {
    const failure = framework.failureOf(error);
    assert.equal(failure.kind, "unavailable");
    assert.ok(failure.retryAfter > 0, "it says how long to wait");
    return true;
  });
  assert.equal(
    fixture.transport.mock.callCount(),
    5,
    "an open circuit calls nobody",
  );

  const answered = setup();
  answered.transport.mock.mockImplementation(async () => ({
    data: {
      error: { code: 200, message: "x", data: { name: "builtins.KeyError" } },
    },
  }));
  for (let call = 0; call < 7; call++) {
    await assert.rejects(
      methods.rpc(answered.client),
      exceptions.DomainBackendError,
    );
  }
  assert.equal(answered.transport.mock.callCount(), 7);
});

test("no line the client writes carries the password, nor the request's arguments", async () => {
  const fixture = setup();
  fixture.client.setUser("ana@example.com", "s3cret-pass");
  fixture.transport.mock.mockImplementation(async (_url, payload) =>
    payload?.params?.method === "login"
      ? { data: { result: 7 } }
      : {
          data: {
            error: {
              code: 200,
              message: "x",
              data: { name: "builtins.KeyError" },
            },
          },
        },
  );
  await assert.rejects(fixture.client.callModel("res.partner", "read", [[1]]));
  const lines = ["debug", "info", "warn"].flatMap((level) =>
    fixture.logger[level].mock.calls.map((call) =>
      JSON.stringify(call.arguments),
    ),
  );
  assert.ok(lines.length > 0);
  for (const line of lines) {
    assert.doesNotMatch(line, /s3cret-pass/);
    assert.doesNotMatch(line, /ana@example\.com/);
  }
});

test("queryModel never turns an Odoo error into an empty result", async () => {
  const fixture = setup();
  fixture.transport.mock.mockImplementation(async (_url, payload) =>
    payload?.params?.method === "login"
      ? { data: { result: 7 } }
      : {
          data: {
            error: {
              code: 200,
              message: "x",
              data: { name: "builtins.KeyError" },
            },
          },
        },
  );
  await assert.rejects(fixture.client.queryModel("res.partner"), (error) => {
    assert.equal(framework.failureOf(error).kind, "internal");
    return true;
  });
});

test("queryModel does not silently turn authentication network failures into an empty result and can retry", async () => {
  const fixture = setup();
  let attempt = 0;
  const result = { length: 1, records: [{ id: 7 }] };
  fixture.transport.mock.mockImplementation(async () => {
    attempt++;
    if (attempt === 1)
      throw new axios.AxiosError("Network Error", "ERR_NETWORK");
    return { data: { result: attempt === 2 ? 7 : result } };
  });
  await assert.rejects(
    fixture.client.queryModel("res.partner"),
    exceptions.RepeatableFailure,
  );
  assert.deepEqual(await fixture.client.queryModel("res.partner"), result);
  assert.equal(fixture.transport.mock.callCount(), 3);
  assert.equal(emitted(fixture, "offline"), 0);
});

test("cached identities and company context never cross users, databases or servers", async () => {
  const { client, transport } = setup();
  client.setUserContext(4, [4], "es");
  await client.authenticate();
  client.setUser("second", "changed");
  assert.equal(client.defaultCompanyId, null);
  await client.authenticate();
  assert.equal(transport.mock.callCount(), 2);
  client.setServer({ server: "https://server.invalid", database: "other" });
  assert.equal(client.isConfigured, false);
  client.setUser("second", "changed");
  await client.authenticate();
  client.setServer({ server: "next.invalid/", database: "other" });
  assert.equal(client.urlOdoo, "https://next.invalid/jsonrpc");
  assert.equal(client.isConfigured, false);
  await assert.rejects(client.authenticate(), /not configured/);
});

test("a server change during connectivity checking stops the old login before IO", async () => {
  const { client, transport } = setup();
  const pending = client.authenticate();
  client.setServer({ server: "elsewhere.invalid", database: "test" });
  await assert.rejects(pending);
  assert.equal(transport.mock.callCount(), 0);
});

test("late authentication cannot restore credentials after logout", async () => {
  const { client, transport } = setup();
  const started = Promise.withResolvers();
  const reply = Promise.withResolvers();
  transport.mock.mockImplementationOnce(() => {
    started.resolve();
    return reply.promise;
  });
  const pending = client.authenticate();
  await started.promise;
  client.cleanCredentials();
  reply.resolve({ data: { result: 71 } });
  await assert.rejects(pending);
  await assert.rejects(client.authenticate(), /not configured/);
});

test("a rejected search expires the session for the next call", async () => {
  const { client, transport } = setup();
  await client.authenticate();
  transport.mock.mockImplementationOnce(async () => ({
    data: { error: { code: 100, message: "Expired" } },
  }));
  await assert.rejects(client.queryModel("res.partner"));
  await client.authenticate();
  assert.equal(transport.mock.callCount(), 3);
});
test("only positive integer user IDs can establish a session", async () => {
  const { client, transport } = setup();
  for (const result of [false, true, -1, 1.5, "4", {}]) {
    transport.mock.mockImplementationOnce(async () => ({ data: { result } }));
    await assert.rejects(client.authenticate());
  }
  assert.equal(await client.authenticate(), 42);
});
for (const request of [methods.http, methods.server]) {
  test(
    request.name + " drops responses from the previous account",
    async () => {
      const { client, transport } = setup();
      transport.mock.mockImplementationOnce(async () => {
        client.cleanCredentials();
        return { status: 200, data: "old" };
      });
      await assert.rejects(request(client));
    },
  );
}

test("malformed searches cannot be used as record sets", async () => {
  const { client, transport } = setup();
  await client.authenticate();
  for (const result of [
    null,
    {},
    { length: -1, records: [] },
    { length: 0, records: false },
  ]) {
    transport.mock.mockImplementationOnce(async () => ({ data: { result } }));
    await assert.rejects(client.queryModel("res.users"));
  }
});

test("a restored login cannot continue as another Odoo user after reconnecting", async () => {
  const { client, transport } = setup();
  client.setUser("ana", "private-value", 7);
  assert.doesNotMatch(JSON.stringify(client), /private-value/);
  await assert.rejects(client.callModel("stock.picking", "write", [[5], {}]));
  assert.equal(transport.mock.callCount(), 1);
  assert.equal(client.isConfigured, false);
});

test("cancel during login prevents a subsequent model write", async () => {
  const { client, transport } = setup();
  const controller = new AbortController();
  transport.mock.mockImplementationOnce(async () => {
    controller.abort();
    return { data: { result: 7 } };
  });
  await assert.rejects(
    client.callModel(
      "stock.picking",
      "write",
      [[7], {}],
      {},
      {},
      controller.signal,
    ),
    { name: "AbortError" },
  );
  assert.equal(transport.mock.callCount(), 1);
});

test("cancel during the final connectivity check prevents dispatch of an authenticated write", async () => {
  const { client, transport, getStatus } = setup();
  await client.authenticate();
  const controller = new AbortController();
  getStatus.mock.mockImplementationOnce(async () => {
    controller.abort();
    return online;
  });
  await assert.rejects(
    client.callModel(
      "stock.picking",
      "write",
      [[7], {}],
      {},
      {},
      controller.signal,
    ),
    { name: "AbortError" },
  );
  assert.equal(transport.mock.callCount(), 1);
});

test("a Feature injects the model client directly and never retries an unconfirmed write", async () => {
  const { client, transport } = setup();
  await client.authenticate();
  const shippingBoundedContext = new framework.BoundedContext("shipping");
  shippingBoundedContext.addDependency("odoo", client);
  class Confirm extends framework.Command {
    constructor(id, key) {
      super();
      this.id = id;
      this.key = key;
    }
  }
  const { Feature } = framework.servicesWith();
  shippingBoundedContext.feature(Confirm)(
    class ConfirmDelivery extends Feature {
      execute({ id, key }) {
        return this.odoo.callModel(
          "stock.picking",
          "confirm_from_device",
          [[id]],
          { request_id: key },
        );
      }
    },
  );
  transport.mock.mockImplementationOnce(async (_, payload) => {
    const args = payload.params.args;
    assert.deepEqual(args.slice(3, 6), [
      "stock.picking",
      "confirm_from_device",
      [[7]],
    ]);
    assert.equal(args[6].request_id, "shipment-7");
    return { data: { jsonrpc: "2.0", id: payload.id, result: true } };
  });
  assert.equal(
    await shippingBoundedContext.execute(new Confirm(7, "shipment-7")),
    true,
  );
  for (const data of [null, {}, { id: -1, result: true }]) {
    transport.mock.mockImplementationOnce(async () => ({ data }));
    await assert.rejects(
      shippingBoundedContext.execute(new Confirm(8, "shipment-8")),
      (error) => framework.failureOf(error).kind === "unknown_outcome",
    );
  }
  assert.equal(transport.mock.callCount(), 5);
});

test("a matching Odoo JSON-RPC response can omit the result for None", async () => {
  const { client, transport } = setup();
  await client.authenticate();
  transport.mock.mockImplementationOnce(async (_, payload) => ({
    data: { jsonrpc: "2.0", id: payload.id },
  }));
  assert.equal(
    await client.callModel("stock.picking", "confirm_from_device", [[7]]),
    undefined,
  );
  assert.equal(transport.mock.callCount(), 2);
});

test("a dispatched mutation with a lost or uncorrelated answer requires reconciliation", async () => {
  const { client, transport } = setup();
  await client.authenticate();
  for (const reply of [
    async () => {
      throw new axios.AxiosError("timeout", "ETIMEDOUT");
    },
    async () => ({ data: { result: true } }),
    async (_, p) => ({
      data: { jsonrpc: "2.0", id: p.id, result: true, error: { code: 200 } },
    }),
    async (_, p) => ({ data: { jsonrpc: "2.0", id: p.id, error: null } }),
  ]) {
    transport.mock.mockImplementationOnce(reply);
    await assert.rejects(
      client.callModel("pos.order", "charge", [[1]]),
      (error) => {
        const failure = framework.failureOf(error);
        assert.equal(failure.kind, "unknown_outcome");
        assert.equal(
          failure.reason,
          exceptions.InvalidOperationResponse.reason,
        );
        return true;
      },
    );
  }
  assert.equal(transport.mock.callCount(), 5);
});

test("concurrent writes use distinct request ids even during the same clock tick", async () => {
  const { client, transport } = setup();
  await client.authenticate();
  const ids = [];
  transport.mock.mockImplementation(async (_, p) => {
    ids.push(p.id);
    return { data: { jsonrpc: "2.0", id: p.id, result: true } };
  });
  await Promise.all(
    [1, 2].map((id) => client.callModel("pos.order", "charge", [[id]])),
  );
  assert.equal(new Set(ids).size, 2);
});

test("malformed login and reads never require write reconciliation", async () => {
  const { client, transport } = setup();
  const rejectRead = (error) => {
    assert.equal(framework.failureOf(error).kind, "unavailable");
    return true;
  };
  transport.mock.mockImplementationOnce(async () => ({ data: {} }));
  await assert.rejects(client.authenticate(), rejectRead);
  await client.authenticate();
  transport.mock.mockImplementationOnce(async () => ({ data: {} }));
  await assert.rejects(
    client.callModel("res.partner", "read", [[1]]),
    rejectRead,
  );
});
