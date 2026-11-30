// Coinbase SpendPermissionManager: decode Approved/Revoked logs when we have them.
// Listing every permission for an account from chain alone is expensive (only the hash is indexed).
// v1 accepts decoded permissions and confirms isRevoked when provided. No default full-chain scan.

import { draftSpendPermissionRevoke } from "../drafts.js";
import { flagRow, isUnlimited, toBig } from "../flags.js";

export function applyRevocations(approved, revokedHashes) {
  const gone = new Set([...revokedHashes].map((h) => String(h).toLowerCase()));
  return approved.filter((p) => !gone.has(String(p.hash).toLowerCase()));
}

export function rowsFromSpendPermissions({ manager, permissions = [], revoked = new Set(), chainId, nowMs }) {
  const rows = [];
  for (const p of applyRevocations(permissions, revoked)) {
    if (p.isRevoked) continue;
    const end = Number(p.end ?? 0);
    if (end && end * 1000 <= nowMs) continue;
    const amount = toBig(p.allowance);
    const row = {
      id: `spendperm:${p.hash}`,
      kind: "spend-permission",
      subject: p.token,
      token: p.token,
      grantee: p.spender,
      amount: amount.toString(),
      amountLabel: isUnlimited(amount) ? "unlimited spend permission" : `allowance ${amount} / period ${p.period}s`,
      unlimited: isUnlimited(amount),
      expires: end || null,
      live: true,
      hasCode: true,
      draft: draftSpendPermissionRevoke({ manager, permission: p, chainId }),
    };
    row.flags = flagRow(row, nowMs);
    rows.push(row);
  }
  return rows;
}
