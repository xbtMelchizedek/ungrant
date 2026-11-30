# ungrant notes (checkpoint log)

Work happens in small commits. If a run is cut off, start here.

## 2026-11-30 5:20 PM ET — start v0.1.0

- Spec: `/home/box/agent-data/0xmelchizdek/specs/agent_revoke_spec.md`
- Building the local tree first, then `xbtMelchizedek/ungrant` (public, MIT).
- Hard rules: read-only, unsigned drafts only, no keys, no X/Technocore posts.
- Demo targets: FLOP testnet `5H6tPDowufPbNwLNQfwpbvQK9D9dEf6T8JRQYivQztmRCSQ6` plus one public Base address with live approvals.

## 2026-11-30 5:35 PM ET — tests green, docs and page in place

- 33 offline tests pass (`node --test`).
- Next: live FLOP report, one public Base address, then push, Pages, tag v0.1.0, three starter issues.

## 2026-11-30 5:45 PM ET — live demos

- FLOP testnet `5H6tPDowufPbNwLNQfwpbvQK9D9dEf6T8JRQYivQztmRCSQ6` at head 483,778 / finalized 483,773, spec 1014042, genesis pin matched. free 0.3396 FLOP, reserved 0, 0 live rows, 0 drafts, 10 closed channels from the local ledger. Report: `examples/flop-demo.json`.
- Base `0x0e75914f2602b1e5a1e06f4611b7257d195c8074` at block 64,433,155. Official `mainnet.base.org` and Blockscout returned 403 from this network; used `https://base.gateway.tenderly.co` (now a fallback). `--from-block 64432527`. One live row: unlimited USDC to `0x365e345df9b1a25e90ac7c5892f3e62fe4cd6f86`, flags unlimited + unverified-spender, unsigned `approve(spender, 0)` draft. Report: `examples/base-demo.json`.
- 33 tests pass. Next: secret-scan, commits, public repo, Pages, tag v0.1.0, three starter issues.

## 2026-11-30 5:50 PM ET — shipped v0.1.0

- Repo https://github.com/xbtMelchizedek/ungrant, Pages built, tag v0.1.0, issues #1–#3.
- SHIPLOG updated. No X or Technocore post.
