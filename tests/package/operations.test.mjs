import assert from "node:assert/strict";
import { test } from "node:test";

import {
  apiOf,
  changeFeed,
  failureOf,
  operation,
} from "@sincpro/client-framework";
import {
  composeOperations,
  localOperation,
  localOperations,
} from "@sincpro/mobile/operations";
import { odooOperation } from "@sincpro/mobile-odoo/operations";

const confirm = operation({
  identity: "shipping.Confirm",
  role: "command",
  query: false,
  entities: ["Shipment"],
  targets: { Shipment: "id" },
});
const detail = operation({
  identity: "shipping.Detail",
  role: "get",
  query: true,
  entities: ["Shipment"],
  targets: {},
});
function setup(answer) {
  const calls = [],
    changes = [];
  const feed = changeFeed();
  feed.follow((change) => changes.push(change));
  const adapter = {
    async callModel(...parameters) {
      calls.push(parameters);
      return answer;
    },
  };
  const provider = odooOperation(
    adapter,
    confirm,
    {
      model: "stock.picking",
      method: "confirm_from_device",
      request: ({ id }, { idempotencyKey }) => ({
        args: [[id]],
        kwargs: { request_id: idempotencyKey },
      }),
      decode: (raw) => {
        if (raw !== true) throw Error("Unexpected answer");
        return raw;
      },
    },
    feed,
  );
  const local = localOperations([
    localOperation(detail, ({ id }) => "local-" + id),
  ]);
  const client = apiOf(
    { confirm, detail },
    composeOperations([provider, { transport: local, operations: [detail] }]),
  );
  return { calls, changes, client };
}
test("Mobile 4 composes offline reads and a single mapped Odoo command with a stable key", async () => {
  const { calls, client, changes } = setup(true);
  assert.equal(await client.detail({ id: 3 }), "local-3");
  assert.equal(
    await client.confirm({ id: 3 }, { idempotencyKey: "gesture-1" }),
    true,
  );
  assert.deepEqual(calls, [
    [
      "stock.picking",
      "confirm_from_device",
      [[3]],
      { request_id: "gesture-1" },
      {},
      undefined,
    ],
  ]);
  assert.equal(changes.length, 1);
});
test("no IO on cancellation, unknown outcome after an invalid write response", async () => {
  const { client, calls } = setup(null);
  await assert.rejects(
    client.confirm({ id: 3 }, { signal: AbortSignal.abort() }),
    { name: "AbortError" },
  );
  assert.equal(calls.length, 0);
  await assert.rejects(
    client.confirm({ id: 3 }),
    (error) => failureOf(error).kind === "unknown_outcome",
  );
  assert.equal(calls.length, 1);
});

test("the adapter forwards cancellation separately from the RPC arguments", async () => {
  const { client, calls } = setup(true);
  const controller = new AbortController();
  await client.confirm({ id: 3 }, { signal: controller.signal });
  assert.equal(calls[0][5], controller.signal);
  assert.deepEqual(calls[0][4], {});
});
