// Assemble a read-only inventory. Pure given adapter outputs. Never signs.

import { rowsFromAssetApprovals } from "./adapters/flop-assets.js";
import { rowsFromChannels } from "./adapters/flop-channel.js";
import { rowsFromSessions } from "./adapters/flop-session.js";
import { rowsFromWallet } from "./adapters/flop-wallet.js";
import { rowsFromLiveAllowances } from "./adapters/evm-allowance.js";
import { rowsFromModules } from "./adapters/evm-modules.js";
import { rowsFromSpendPermissions } from "./adapters/evm-spendperm.js";
import { sortFlags } from "./flags.js";

export function flopFromPlanck(raw) {
  const s = BigInt(raw ?? 0).toString();
  if (s.length <= 18) return "0." + s.padStart(18, "0");
  return s.slice(0, -18) + "." + s.slice(-18);
}

export function assembleFlop(input, nowMs = Date.now()) {
  const sessions = rowsFromSessions({
    owner: input.address,
    freePlanck: input.balances?.free,
    sessions: input.sessions ?? [],
    asDelegate: input.asDelegate ?? [],
    nowMs,
  });
  const channels = rowsFromChannels({
    reservedPlanck: input.balances?.reserved,
    finalized: input.finalized,
    channels: input.channels ?? [],
    nowMs,
  });
  const wallet = rowsFromWallet({
    wallet: input.wallet,
    walletFunds: input.walletFunds,
    sponsored: input.sponsored ?? [],
    nowMs,
  });
  const assets = rowsFromAssetApprovals({ approvals: input.assetApprovals ?? [], nowMs });
  const rows = [...sessions.rows, ...channels.live, ...wallet, ...assets].map(normalizeRow);
  const caveats = [...(input.caveats ?? [])];
  if (channels.reservedUnexplained) {
    caveats.push(
      "reserved balance is greater than zero but no live channel was found among the known ids. The Channels map is not indexed by agent, so the listing may be incomplete.",
    );
  }
  return {
    ok: true,
    readOnly: true,
    signed: false,
    chain: input.chain,
    address: input.address,
    at: input.at,
    balances: input.balances,
    rows,
    history: channels.history,
    drafts: rows.filter((r) => r.draft).map((r) => ({ id: r.id, ...r.draft })),
    caveats,
    sessionAsDelegate: sessions.asDelegateCount,
  };
}

export function assembleEvm(input, nowMs = Date.now()) {
  const allowanceRows = rowsFromLiveAllowances({
    owner: input.address,
    allowances: input.allowances ?? [],
    approvalForAll: input.approvalForAll ?? [],
    permit2: input.permit2 ?? [],
    chainId: input.chainId,
    nowMs,
  });
  const mods = rowsFromModules({
    account: input.address,
    modules: input.modules ?? [],
    confirmations: input.moduleConfirmations ?? {},
    chainId: input.chainId,
    nowMs,
  });
  const spend = rowsFromSpendPermissions({
    manager: input.spendManager,
    permissions: input.spendPermissions ?? [],
    revoked: input.revokedPermissions ?? new Set(),
    chainId: input.chainId,
    nowMs,
  });
  const rows = [...allowanceRows, ...mods.rows, ...spend].map(normalizeRow);
  return {
    ok: true,
    readOnly: true,
    signed: false,
    chain: input.chain,
    address: input.address,
    at: input.at,
    rows,
    history: [],
    drafts: rows.filter((r) => r.draft).map((r) => ({ id: r.id, ...r.draft })),
    caveats: [...(input.caveats ?? []), ...mods.caveats],
  };
}

function normalizeRow(row) {
  return { ...row, flags: sortFlags(row.flags ?? []) };
}
