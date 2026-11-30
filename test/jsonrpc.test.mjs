import assert from "node:assert/strict";
import { test } from "node:test";
import { jsonRpc } from "../src/jsonrpc.js";
import { chainById } from "../src/pins.js";

test("banned send/sign methods never reach the transport", async () => {
  let called = 0;
  const fetchImpl = async () => {
    called += 1;
    return { ok: true, json: async () => ({ result: "0x" }) };
  };
  await assert.rejects(() => jsonRpc("https://example.invalid", "eth_sendTransaction", [], { fetchImpl }), /refused/);
  await assert.rejects(() => jsonRpc("https://example.invalid", "author_submitExtrinsic", [], { fetchImpl }), /refused/);
  await assert.rejects(() => jsonRpc("https://example.invalid", "eth_sign", [], { fetchImpl }), /refused/);
  assert.equal(called, 0);
});

test("allowed methods POST a json-rpc body", async () => {
  let body;
  const fetchImpl = async (url, init) => {
    body = JSON.parse(init.body);
    return { ok: true, json: async () => ({ result: "0x1" }) };
  };
  const result = await jsonRpc("https://example.invalid", "eth_chainId", [], { fetchImpl });
  assert.equal(result, "0x1");
  assert.equal(body.method, "eth_chainId");
});

test("chain pins", () => {
  assert.equal(chainById("flop").genesis.startsWith("0x918abd58"), true);
  assert.equal(chainById("base").chainId, 8453);
  assert.equal(chainById("ethereum").chainId, 1);
  assert.equal(chainById("nope"), null);
});
