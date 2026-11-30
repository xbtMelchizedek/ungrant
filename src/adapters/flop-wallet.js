import { draftFlopDeactivateWallet, draftFlopRevokeSponsoredPayment } from "../drafts.js";
import { flagRow, toBig } from "../flags.js";

export function rowsFromWallet({ wallet, walletFunds, sponsored = [], nowMs }) {
  const rows = [];
  const funds = toBig(walletFunds ?? 0);
  const active =
    wallet &&
    (wallet.active === true || wallet.active === "true" || wallet.status === "Active" || wallet.status === "active");
  if (wallet && active) {
    const row = {
      id: "flop-wallet:self",
      kind: "flop-wallet",
      subject: "AgentWallet",
      grantee: wallet.agent ?? wallet.account ?? null,
      amount: funds.toString(),
      amountLabel: `${walletFunds ?? "0"} wallet funds`,
      live: true,
      spenderVerified: true,
      draft: draftFlopDeactivateWallet(),
    };
    row.flags = flagRow(row, nowMs);
    rows.push(row);
  }
  for (const p of sponsored) {
    if (p.revoked) continue;
    const row = {
      id: `flop-sponsored:${p.id ?? p.paymentId}`,
      kind: "flop-sponsored-payment",
      subject: "AgentWallet.sponsored",
      grantee: p.spender ?? p.payee,
      amount: p.amount != null ? String(p.amount) : null,
      live: true,
      draft: draftFlopRevokeSponsoredPayment(p.id ?? p.paymentId),
    };
    row.flags = flagRow(row, nowMs);
    rows.push(row);
  }
  return rows;
}
