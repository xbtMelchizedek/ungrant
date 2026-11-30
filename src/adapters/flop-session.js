// FLOP FlopSessionKeys: Sessions(owner, delegate). Read-only. Never signs.

import { draftFlopRevokeSession } from "../drafts.js";
import { flagRow, toBig } from "../flags.js";

const num = (v) => Number(String(v ?? 0).replace(/,/g, ""));

export function rowsFromSessions({ owner, freePlanck, sessions = [], asDelegate = [], nowMs }) {
  const rows = [];
  for (const s of sessions) {
    const token = s.token ?? s;
    const active = token.active === true || token.active === "true" || token.active === "Yes";
    if (!active) continue;
    const cap = token.spendingCap ?? token.spending_cap ?? token.cap;
    const allowed = token.allowedPallets ?? token.allowed_pallets ?? [];
    const unscoped = !allowed || (Array.isArray(allowed) && allowed.length === 0);
    const capExceedsBalance = freePlanck != null && toBig(cap) > 0n && toBig(cap) >= toBig(freePlanck);
    const expiresAt = token.expiresAt ?? token.expiry ?? null;
    const expired = expiresAt != null && num(expiresAt) > 0 && nowMs != null && num(expiresAt) * 1000 < nowMs;
    if (expired) continue;
    const row = {
      id: `flop-session:${owner}:${s.delegate}`,
      kind: "flop-session",
      subject: "FlopSessionKeys",
      grantee: s.delegate,
      amount: cap != null ? String(toBig(cap)) : null,
      amountLabel: cap != null ? `${cap} cap` : "session",
      expires: expiresAt,
      lastActivityMs: token.lastUsedAt ? num(token.lastUsedAt) * 1000 : null,
      unscopedSession: unscoped,
      capExceedsBalance,
      spenderVerified: false,
      kindSpender: "ss58",
      isContract: false,
      live: true,
    };
    row.flags = flagRow(row, nowMs);
    row.draft = draftFlopRevokeSession(s.delegate);
    rows.push(row);
  }
  return { rows, asDelegateCount: Array.isArray(asDelegate) ? asDelegate.length : 0 };
}
