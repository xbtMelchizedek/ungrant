// Pure risk flags. No network. Each rule is a named function so tests can hit it alone.

import { KNOWN_SPENDERS, STALE_MS, UINT256_MAX, UNLIMITED_FLOOR } from "./pins.js";

export const toBig = (v) => {
  if (v == null) return 0n;
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(v);
  const s = String(v).replace(/,/g, "").trim();
  if (s === "" || s === "0x") return 0n;
  if (s.startsWith("0x") || s.startsWith("0X")) return BigInt(s);
  return BigInt(s);
};

export function isUnlimited(amount) {
  const n = toBig(amount);
  return n === UINT256_MAX || n >= UNLIMITED_FLOOR;
}

export function isStale(lastActivityMs, nowMs = Date.now(), windowMs = STALE_MS) {
  if (lastActivityMs == null || !Number.isFinite(Number(lastActivityMs))) return false;
  return nowMs - Number(lastActivityMs) > windowMs;
}

export function isKnownSpender(address) {
  if (!address) return false;
  return KNOWN_SPENDERS.has(String(address).toLowerCase());
}

export function isEoaSpender({ hasCode, isContract, kind }) {
  if (kind === "ss58" && isContract === false) return true;
  if (hasCode === false) return true;
  if (isContract === false) return true;
  return false;
}

export function flagRow(row, nowMs = Date.now()) {
  const flags = [];
  if (row.unlimited === true || (row.amount != null && isUnlimited(row.amount))) flags.push("unlimited");
  if (row.permit2Master && (row.unlimited === true || (row.amount != null && isUnlimited(row.amount)))) {
    if (!flags.includes("unlimited")) flags.push("unlimited");
    flags.push("permit2-master");
  }
  if (isStale(row.lastActivityMs, nowMs, row.staleWindowMs ?? STALE_MS)) flags.push("stale");
  if (row.grantee && !isKnownSpender(row.grantee) && row.spenderVerified !== true) flags.push("unverified-spender");
  if (isEoaSpender(row)) flags.push("eoa");
  if (row.unscopedSession) flags.push("unscoped-session");
  if (row.capExceedsBalance) flags.push("cap-exceeds-balance");
  if (row.escrowExpired) flags.push("escrow-expired");
  return [...new Set(flags)];
}

export function sortFlags(flags) {
  const order = [
    "unlimited",
    "permit2-master",
    "escrow-expired",
    "unscoped-session",
    "cap-exceeds-balance",
    "eoa",
    "unverified-spender",
    "stale",
  ];
  return [...flags].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
}
