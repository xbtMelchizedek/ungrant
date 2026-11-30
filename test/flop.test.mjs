import assert from "node:assert/strict";
import { test } from "node:test";
import { loadChannelIds, rowsFromChannels } from "../src/adapters/flop-channel.js";
import { rowsFromSessions } from "../src/adapters/flop-session.js";
import { rowsFromWallet } from "../src/adapters/flop-wallet.js";
import { assembleFlop } from "../src/report.js";

test("empty agent: no live rows, closed channels are history, reserved=0, no drafts", () => {
  const report = assembleFlop({
    chain: "flop-testnet",
    address: "5H6tPDowufPbNwLNQfwpbvQK9D9dEf6T8JRQYivQztmRCSQ6",
    finalized: 483510,
    balances: { free: "339564181071152238", reserved: "0", free_flop: "0.33", reserved_flop: "0.0", nonce: 18 },
    sessions: [],
    channels: [
      {
        channel: "0xcbeb3234375e1195973ff11011cb42f043c6d1f0a7c131084d2c70cf21a80791",
        onChain: "present",
        miner: "5EXcecqikox6xaWTAwQzi8A98o7GY1Ks37qtEaHgbgbGH2x7",
        state: "Closed",
        escrowPlanck: "8580000000000000000",
        escrowFlop: "8.58",
        openedAt: 481979,
        sla: { maxDuration: "1200" },
        lastLedgerStatus: "completed",
      },
    ],
  });
  assert.equal(report.rows.length, 0);
  assert.equal(report.drafts.length, 0);
  assert.equal(report.history.length, 1);
  assert.match(report.history[0].note, /historical/);
});

test("active session with empty allowlist and huge cap is flagged and drafted", () => {
  const { rows } = rowsFromSessions({
    owner: "5Owner",
    freePlanck: 10n ** 18n,
    sessions: [
      {
        delegate: "5Delegate",
        token: { active: true, spendingCap: (10n ** 18n * 50n).toString(), allowedPallets: [] },
      },
    ],
  });
  assert.equal(rows.length, 1);
  assert.ok(rows[0].flags.includes("unscoped-session"));
  assert.ok(rows[0].flags.includes("cap-exceeds-balance"));
  assert.equal(rows[0].draft.kind, "flopSessionKeys.revoke_session");
});

test("inactive or expired sessions are omitted", () => {
  const now = 2_000_000_000_000;
  const { rows } = rowsFromSessions({
    owner: "5Owner",
    sessions: [
      { delegate: "5A", token: { active: false, spendingCap: "1" } },
      { delegate: "5B", token: { active: true, spendingCap: "1", expiresAt: 1_000 } },
    ],
    nowMs: now,
  });
  assert.equal(rows.length, 0);
});

test("PendingAck past deadline drafts expireForceOpen ready; Open drafts timeout", () => {
  const pending = rowsFromChannels({
    reservedPlanck: 10n ** 18n,
    finalized: 2000,
    channels: [
      {
        channel: "0x" + "aa".repeat(32),
        onChain: "present",
        miner: "5Miner",
        state: { PendingAck: { ackDeadline: 1500 } },
        escrowPlanck: (10n ** 18n).toString(),
        openedAt: 1000,
        sla: { maxDuration: 1200 },
      },
    ],
  });
  assert.equal(pending.live.length, 1);
  assert.equal(pending.live[0].draft.kind, "computeChannel.expire_force_open");
  assert.equal(pending.live[0].draft.ready, true);
  assert.ok(pending.live[0].flags.includes("escrow-expired"));

  const open = rowsFromChannels({
    reservedPlanck: "1",
    finalized: 500,
    channels: [
      {
        channel: "0x" + "bb".repeat(32),
        onChain: "present",
        miner: "5Miner",
        state: "Open",
        openedAt: 100,
        sla: { maxDuration: 200 },
      },
    ],
  });
  assert.equal(open.live[0].draft.kind, "computeChannel.timeout");
  assert.equal(open.live[0].draft.ready, false);
});

test("reserved > 0 with no live known channel is a caveat", () => {
  const report = assembleFlop({
    chain: "flop-testnet",
    address: "5X",
    finalized: 10,
    balances: { reserved: "1000", free: "0" },
    channels: [],
  });
  assert.ok(report.caveats.some((c) => /incomplete/i.test(c)));
});

test("loadChannelIds reads jsonl, bare hex, and skips junk", () => {
  const text = [
    '{"result":{"channel":"0x' + "ab".repeat(32) + '"}}',
    "0x" + "cd".repeat(32),
    "not-an-id",
    "# comment",
  ].join("\n");
  const ids = loadChannelIds(text);
  assert.equal(ids.length, 2);
});

test("active AgentWallet produces a deactivate draft", () => {
  const rows = rowsFromWallet({ wallet: { active: true }, walletFunds: "123" });
  assert.equal(rows[0].draft.kind, "agentWallet.deactivate_wallet");
});
