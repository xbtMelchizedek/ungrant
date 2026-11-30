// Discover ERC-20 / ERC-721 / Permit2 approvals from logs or a Blockscout list, then re-read live state.
// Clean-room: same method as public revoke.cash behavior (events, then allowance()), no copied source.

import {
  draftErc20ApproveZero,
  draftPermit2Zero,
  draftSetApprovalForAll,
} from "../drafts.js";
import { flagRow, isUnlimited, toBig } from "../flags.js";
import { PERMIT2 } from "../pins.js";

const addr = (a) => String(a || "").toLowerCase();

export function topicAddress(topic) {
  if (!topic) return null;
  const h = String(topic).replace(/^0x/i, "").slice(-40);
  return "0x" + h.toLowerCase();
}

/** Deduplicate Approval logs to unique (token, owner, spender). Last log wins as a hint only. */
export function uniqueApprovals(logs, owner) {
  const want = addr(owner);
  const map = new Map();
  for (const log of logs) {
    const token = addr(log.address);
    const ownerAddr = topicAddress(log.topics?.[1]);
    const spender = topicAddress(log.topics?.[2]);
    if (!token || !spender || ownerAddr !== want) continue;
    const key = `${token}:${spender}`;
    map.set(key, {
      token,
      owner: ownerAddr,
      spender,
      lastAmountHint: log.data ? toBig(log.data) : null,
      blockNumber: log.blockNumber != null ? Number(log.blockNumber) : null,
    });
  }
  return [...map.values()];
}

export function uniqueApprovalForAll(logs, owner) {
  const want = addr(owner);
  const map = new Map();
  for (const log of logs) {
    const token = addr(log.address);
    const ownerAddr = topicAddress(log.topics?.[1]);
    const spender = topicAddress(log.topics?.[2]);
    if (!token || !spender || ownerAddr !== want) continue;
    const approved = toBig(log.data ?? "0x0") !== 0n;
    map.set(`${token}:${spender}`, { token, owner: ownerAddr, spender, approvedHint: approved });
  }
  return [...map.values()];
}

export function uniquePermit2(logs, owner, permit2 = PERMIT2) {
  const want = addr(owner);
  const map = new Map();
  for (const log of logs) {
    const ownerAddr = topicAddress(log.topics?.[1]);
    const token = topicAddress(log.topics?.[2]);
    const spender = topicAddress(log.topics?.[3]);
    if (!token || !spender || ownerAddr !== want) continue;
    // data: uint160 amount, uint48 expiration (and maybe more)
    const data = String(log.data || "0x").replace(/^0x/i, "").padStart(128, "0");
    const amount = toBig("0x" + data.slice(0, 64));
    const expiration = Number(toBig("0x" + data.slice(64, 128)));
    map.set(`${addr(token)}:${addr(spender)}:${addr(log.address || permit2)}`, {
      token: addr(token),
      spender: addr(spender),
      permit2: addr(log.address || permit2),
      amountHint: amount,
      expirationHint: expiration,
    });
  }
  return [...map.values()];
}

export function rowsFromLiveAllowances({
  owner,
  allowances = [], // {token, spender, amount, lastActivityMs, symbol, decimals, hasCode}
  approvalForAll = [], // {token, spender, approved, hasCode}
  permit2 = [], // {token, spender, amount, expiration, permit2, hasCode}
  chainId,
  nowMs = Date.now(),
}) {
  const rows = [];
  for (const a of allowances) {
    const amount = toBig(a.amount);
    if (amount === 0n) continue;
    const permit2Master = addr(a.spender) === addr(PERMIT2);
    const row = {
      id: `erc20:${a.token}:${a.spender}`,
      kind: "erc20",
      subject: a.symbol ? `${a.symbol} (${a.token})` : a.token,
      token: a.token,
      grantee: a.spender,
      amount: amount.toString(),
      amountLabel: formatToken(amount, a.decimals, a.symbol),
      unlimited: isUnlimited(amount),
      permit2Master,
      lastActivityMs: a.lastActivityMs ?? null,
      hasCode: a.hasCode,
      live: true,
      draft: draftErc20ApproveZero({ token: a.token, spender: a.spender, chainId }),
    };
    row.flags = flagRow(row, nowMs);
    rows.push(row);
  }
  for (const a of approvalForAll) {
    if (!a.approved) continue;
    const row = {
      id: `erc721-forall:${a.token}:${a.spender}`,
      kind: "erc721-forall",
      subject: a.token,
      token: a.token,
      grantee: a.spender,
      amountLabel: "approval for all",
      lastActivityMs: a.lastActivityMs ?? null,
      hasCode: a.hasCode,
      live: true,
      draft: draftSetApprovalForAll({ token: a.token, spender: a.spender, chainId }),
    };
    row.flags = flagRow(row, nowMs);
    rows.push(row);
  }
  for (const a of permit2) {
    const amount = toBig(a.amount);
    const expiration = Number(a.expiration ?? 0);
    if (amount === 0n) continue;
    if (expiration && expiration * 1000 <= nowMs) continue;
    const row = {
      id: `permit2:${a.token}:${a.spender}`,
      kind: "permit2",
      subject: a.symbol ? `${a.symbol} (${a.token})` : a.token,
      token: a.token,
      grantee: a.spender,
      amount: amount.toString(),
      amountLabel: formatToken(amount, a.decimals, a.symbol) + (expiration ? ` exp ${expiration}` : ""),
      unlimited: isUnlimited(amount),
      expires: expiration || null,
      lastActivityMs: a.lastActivityMs ?? null,
      hasCode: a.hasCode,
      live: true,
      draft: draftPermit2Zero({ token: a.token, spender: a.spender, permit2: a.permit2 || PERMIT2, chainId }),
    };
    row.flags = flagRow(row, nowMs);
    rows.push(row);
  }
  return rows;
}

export function formatToken(amount, decimals, symbol) {
  if (isUnlimited(amount)) return symbol ? `unlimited ${symbol}` : "unlimited";
  if (decimals == null) return amount.toString();
  const d = Number(decimals);
  const s = amount.toString().padStart(d + 1, "0");
  const whole = s.slice(0, -d) || "0";
  const frac = s.slice(-d).replace(/0+$/, "");
  return `${whole}${frac ? "." + frac : ""}${symbol ? " " + symbol : ""}`;
}

