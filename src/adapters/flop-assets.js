import { flagRow, isUnlimited, toBig } from "../flags.js";

// Asset-pallet approvals. Draft path is documented; confirm cancel_approval at runtime from metadata.
export function rowsFromAssetApprovals({ approvals = [], nowMs }) {
  const rows = [];
  for (const a of approvals) {
    const amount = a.amount ?? a.approval?.amount ?? a.approval?.[0];
    if (amount == null || toBig(amount) === 0n) continue;
    const row = {
      id: `flop-asset:${a.asset}:${a.delegate ?? a.keys?.[2]}`,
      kind: "flop-asset-approval",
      subject: a.asset,
      grantee: a.delegate ?? a.keys?.[2],
      amount: String(toBig(amount)),
      unlimited: isUnlimited(amount),
      live: true,
      draft: {
        kind: "assets.cancel_approval",
        ready: false,
        args: { asset: a.asset, delegate: a.delegate ?? a.keys?.[2] },
        note: "Confirm the cancel_approval (or equivalent) call from live metadata before signing. Testnet metadata we first read returned an empty Assets call list.",
      },
    };
    row.flags = flagRow(row, nowMs);
    rows.push(row);
  }
  return rows;
}
