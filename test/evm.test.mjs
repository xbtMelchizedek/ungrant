import assert from "node:assert/strict";
import { test } from "node:test";
import {
  rowsFromLiveAllowances,
  uniqueApprovalForAll,
  uniqueApprovals,
  uniquePermit2,
} from "../src/adapters/evm-allowance.js";
import { installedModules, rowsFromModules } from "../src/adapters/evm-modules.js";
import { rowsFromSpendPermissions } from "../src/adapters/evm-spendperm.js";
import { assembleEvm } from "../src/report.js";
import { MODULE_INSTALLED_TOPIC, MODULE_UNINSTALLED_TOPIC, PERMIT2, UINT256_MAX } from "../src/pins.js";

const owner = "0x00000000000000000000000000000000000000aa";
const token = "0x00000000000000000000000000000000000000bb";
const spender = "0x00000000000000000000000000000000000000cc";

function topic(addr) {
  return "0x" + addr.replace(/^0x/, "").toLowerCase().padStart(64, "0");
}

test("uniqueApprovals keeps the last (token, spender) and ignores other owners", () => {
  const logs = [
    { address: token, topics: ["0x8c5be1", topic(owner), topic(spender)], data: "0x01", blockNumber: 1 },
    { address: token, topics: ["0x8c5be1", topic(owner), topic(spender)], data: "0x00", blockNumber: 2 },
    { address: token, topics: ["0x8c5be1", topic("0x00000000000000000000000000000000000000dd"), topic(spender)], data: "0x99", blockNumber: 3 },
  ];
  const u = uniqueApprovals(logs, owner);
  assert.equal(u.length, 1);
  assert.equal(u[0].lastAmountHint, 0n);
});

test("zero live allowance is omitted; unlimited is flagged with approve(0) draft", () => {
  const rows = rowsFromLiveAllowances({
    owner,
    chainId: 8453,
    allowances: [
      { token, spender, amount: 0n },
      { token, spender: PERMIT2, amount: UINT256_MAX, symbol: "USDC", decimals: 6, hasCode: true },
    ],
  });
  assert.equal(rows.length, 1);
  assert.ok(rows[0].flags.includes("unlimited"));
  assert.ok(rows[0].flags.includes("permit2-master"));
  assert.equal(rows[0].draft.kind, "erc20.approve");
  assert.ok(rows[0].draft.calldata.data.endsWith("0".repeat(64)));
});

test("expired Permit2 sub-approval is omitted; live one is drafted", () => {
  const now = 2_000_000_000_000;
  const rows = rowsFromLiveAllowances({
    owner,
    chainId: 8453,
    nowMs: now,
    permit2: [
      { token, spender, amount: 100n, expiration: 1 }, // expired
      { token, spender: "0x00000000000000000000000000000000000000ee", amount: 50n, expiration: Math.floor(now / 1000) + 3600 },
    ],
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].draft.kind, "permit2.approve");
});

test("approval for all false is omitted", () => {
  const logs = [
    { address: token, topics: ["0x1730", topic(owner), topic(spender)], data: "0x01" },
    { address: token, topics: ["0x1730", topic(owner), topic(spender)], data: "0x00" },
  ];
  const u = uniqueApprovalForAll(logs, owner);
  assert.equal(u[0].approvedHint, false);
  const rows = rowsFromLiveAllowances({ owner, approvalForAll: [{ token, spender, approved: false }], chainId: 8453 });
  assert.equal(rows.length, 0);
});

test("Permit2 unique keys include permit2 address", () => {
  const logs = [
    {
      address: PERMIT2,
      topics: ["0xda9f", topic(owner), topic(token), topic(spender)],
      data: "0x" + "00".repeat(32) + "00".repeat(31) + "01",
    },
  ];
  const u = uniquePermit2(logs, owner);
  assert.equal(u.length, 1);
  assert.equal(u[0].token, token);
  assert.equal(u[0].spender, spender);
});

test("module uninstall then install, then uninstall, is omitted; disagreement yields no draft", () => {
  const module = "0x00000000000000000000000000000000000000ff";
  const typeHex = "0x" + "00".repeat(31) + "01";
  const moduleHex = "0x" + module.replace(/^0x/, "").padStart(64, "0");
  const data = typeHex.slice(2) + moduleHex.slice(2);
  const logs = [
    { topics: [MODULE_INSTALLED_TOPIC], data: "0x" + data, blockNumber: 1 },
    { topics: [MODULE_UNINSTALLED_TOPIC], data: "0x" + data, blockNumber: 2 },
  ];
  assert.equal(installedModules(logs).length, 0);
  const still = installedModules([{ topics: [MODULE_INSTALLED_TOPIC], data: "0x" + data, blockNumber: 3 }]);
  assert.equal(still.length, 1);
  const { rows, caveats } = rowsFromModules({
    account: owner,
    modules: still,
    confirmations: { ["1:" + module]: false },
    chainId: 8453,
  });
  assert.equal(rows.length, 0);
  assert.equal(caveats.length, 1);
});

test("revoked or expired spend permissions are omitted", () => {
  const now = 2_000_000_000_000;
  const rows = rowsFromSpendPermissions({
    manager: "0xf85210B21cC50302F477BA56686d2019dC9b67Ad",
    chainId: 8453,
    nowMs: now,
    permissions: [
      { hash: "0x" + "11".repeat(32), spender, token, allowance: 10, end: 1, period: 86400, account: owner, start: 0, salt: 0, extraData: "0x" },
      { hash: "0x" + "22".repeat(32), spender, token, allowance: 10, end: Math.floor(now / 1000) + 100, period: 86400, account: owner, start: 0, salt: 0, extraData: "0x", isRevoked: true },
      { hash: "0x" + "33".repeat(32), spender, token, allowance: 10, end: Math.floor(now / 1000) + 100, period: 86400, account: owner, start: 0, salt: 0, extraData: "0x" },
    ],
    revoked: new Set(["0x" + "33".repeat(32)]),
  });
  assert.equal(rows.length, 0);
});

test("assembleEvm collects drafts and keeps caveats", () => {
  const report = assembleEvm({
    chain: "base",
    chainId: 8453,
    address: owner,
    allowances: [{ token, spender, amount: 5n, symbol: "USDC", decimals: 6, hasCode: true }],
    caveats: ["demo"],
  });
  assert.equal(report.rows.length, 1);
  assert.equal(report.drafts.length, 1);
  assert.ok(report.caveats.includes("demo"));
  assert.equal(report.signed, false);
});
