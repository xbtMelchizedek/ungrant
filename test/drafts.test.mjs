import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertNoSignerImports,
  draftErc20ApproveZero,
  draftFlopExpireForceOpen,
  draftFlopRevokeSession,
  draftFlopTimeout,
  draftPermit2Zero,
  draftSetApprovalForAll,
  draftSpendPermissionRevoke,
  encodeApprove,
  encodePermit2Approve,
  encodeSetApprovalForAll,
  encodeSpendPermissionRevoke,
  encodeUninstallModule,
} from "../src/drafts.js";

test("approve(spender, 0) selector and padding", () => {
  const data = encodeApprove("0x0000000000000000000000000000000000000001", 0n);
  assert.equal(data.slice(0, 10), "0x095ea7b3");
  assert.equal(data.length, 2 + 8 + 64 + 64);
  assert.ok(data.endsWith("0".repeat(64)));
  assert.ok(data.includes("0".repeat(24) + "0000000000000000000000000000000000000001"));
});

test("setApprovalForAll false and Permit2 zero-approve selectors", () => {
  assert.equal(encodeSetApprovalForAll("0x0000000000000000000000000000000000000002", false).slice(0, 10), "0xa22cb465");
  assert.equal(encodePermit2Approve("0x0000000000000000000000000000000000000003", "0x0000000000000000000000000000000000000004", 0n, 0).slice(0, 10), "0x87517c45");
  assert.equal(encodeUninstallModule(1, "0x0000000000000000000000000000000000000005").slice(0, 10), "0xa71763a8");
});

test("expireForceOpen and timeout ready flags", () => {
  const exp = draftFlopExpireForceOpen("0x" + "11".repeat(32), { finalized: 100, ackDeadline: 90 });
  assert.equal(exp.ready, true);
  const notYet = draftFlopExpireForceOpen("0x" + "11".repeat(32), { finalized: 80, ackDeadline: 90 });
  assert.equal(notYet.ready, false);
  const to = draftFlopTimeout("0x" + "22".repeat(32), { finalized: 1500, openedAt: 100, maxDuration: 200, grace: 300 });
  assert.equal(to.ready, true); // 100+200+300=600, 1500>600
  const early = draftFlopTimeout("0x" + "22".repeat(32), { finalized: 500, openedAt: 100, maxDuration: 200, grace: 300 });
  assert.equal(early.ready, false);
});

test("revoke_session draft names the delegate and does not claim to close channels", () => {
  const d = draftFlopRevokeSession("5SomeDelegate");
  assert.equal(d.kind, "flopSessionKeys.revoke_session");
  assert.match(d.note, /Does not close channels/);
});

test("spend permission revoke uses the struct selector, not revoke(bytes32)", () => {
  const data = encodeSpendPermissionRevoke({
    account: "0x0000000000000000000000000000000000000001",
    spender: "0x0000000000000000000000000000000000000002",
    token: "0x0000000000000000000000000000000000000003",
    allowance: 100n,
    period: 86400,
    start: 1,
    end: 2,
    salt: 0n,
    extraData: "0x",
  });
  assert.equal(data.slice(0, 10), "0x78792f76");
  assert.ok(!data.startsWith("0xb75c7dc6"));
  const d = draftSpendPermissionRevoke({
    manager: "0xf85210B21cC50302F477BA56686d2019dC9b67Ad",
    permission: {
      account: "0x0000000000000000000000000000000000000001",
      spender: "0x0000000000000000000000000000000000000002",
      token: "0x0000000000000000000000000000000000000003",
      allowance: 100n,
      period: 86400,
      start: 1,
      end: 2,
      salt: 0n,
      extraData: "0x",
    },
    chainId: 8453,
  });
  assert.equal(d.calldata.to, "0xf85210B21cC50302F477BA56686d2019dC9b67Ad");
});

test("draftErc20ApproveZero and setApprovalForAll and permit2 produce unsigned calldata only", () => {
  const a = draftErc20ApproveZero({ token: "0x" + "aa".repeat(20), spender: "0x" + "bb".repeat(20), chainId: 8453 });
  assert.equal(a.calldata.value, "0x0");
  assert.ok(a.calldata.data.startsWith("0x095ea7b3"));
  const b = draftSetApprovalForAll({ token: "0x" + "aa".repeat(20), spender: "0x" + "bb".repeat(20), chainId: 1 });
  assert.ok(b.calldata.data.startsWith("0xa22cb465"));
  const c = draftPermit2Zero({ token: "0x" + "aa".repeat(20), spender: "0x" + "bb".repeat(20), chainId: 8453 });
  assert.ok(c.calldata.data.startsWith("0x87517c45"));
});

test("no source file imports a signer", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
  const files = walk(root).filter((f) => f.endsWith(".js"));
  assert.ok(files.length >= 8);
  const importHit = /(?:import|from)\s+['"][^'"]*(?:keyring|viem\/accounts|ethers\/wallet|private-key|mnemonic)[^'"]*/i;
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    const hits = assertNoSignerImports(src).filter((h) => {
      // Denylist string literals in jsonrpc / drafts helpers are the guard, not a signer.
      if (f.endsWith("jsonrpc.js") || f.endsWith("drafts.js")) return false;
      return true;
    });
    const badImport = importHit.test(src);
    assert.equal(badImport, false, f);
    assert.deepEqual(hits, [], f);
  }
});

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name);
    if (name.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}
