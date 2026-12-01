# ungrant

**Live:** [https://xbtmelchizedek.github.io/ungrant/](https://xbtmelchizedek.github.io/ungrant/)

A read-only inventory of the spend permissions an **agent address** still has open, plus **unsigned revoke drafts** for a human to sign. It is revoke.cash's job, pointed at agents: session keys, modules, allowances, and FLOP payment channels.

It never holds a key, never signs, and never broadcasts a transaction.

Unaffiliated with Flop Labs and with [Revoke.cash](https://revoke.cash). We studied revoke.cash's public method (collect approval events, then re-read live `allowance()` / Permit2 state) and wrote our own code; we did not copy theirs. Their MIT license would have allowed a fork. A fork is the wrong product.

## Quick start

```bash
npm test                # offline unit tests, no network
node src/run.js --chain flop-testnet --address 5H6tPDowufPbNwLNQfwpbvQK9D9dEf6T8JRQYivQztmRCSQ6 --json
node src/run.js --chain flop-testnet --address 5H6tPDowufPbNwLNQfwpbvQK9D9dEf6T8JRQYivQztmRCSQ6 \
  --channels examples/flop-channels.jsonl --json
node src/run.js --chain base --address 0xYourAgent
```

FLOP live reads need `@polkadot/api` (`npm install`). Genesis is pinned to `0x918abd58…cfd800` and the CLI exits 2 on a mismatch. Base and Ethereum refuse a chain-id mismatch the same way.

## What it shows

For a FLOP testnet address:

- `FlopSessionKeys` granted by the account, and sessions where it is the delegate
- `AgentWallet` and sponsored-payment rows when present
- Asset-pallet approvals on known voucher instruments
- Open or `PendingAck` compute channels for the agent: looked up from `https://testnet.flopscan.io/api/compute-channels?agent=` when that API is healthy, then re-read on chain. `--channels` (jsonl or a bare hex list) is still accepted and is unioned with anything discovered. If the explorer is 503 (or otherwise unusable), the report fails closed on discovery and prints a caveat. Plus reserved escrow.
- Closed channels in a history section (stored escrow is historical, not locked funds)

For a Base (or Ethereum) address:

- ERC-20 allowances and ERC-721/1155 approval-for-all, from Blockscout when it answers, confirmed with `eth_call`
- Permit2 sub-approvals, confirmed live, expired rows dropped
- ERC-7579 modules, if you pass `--from-block` so install/uninstall logs can be read
- Coinbase spend permissions only from a fixture in this release (the contract indexes the hash, not the account; a default full-chain scan is out of scope)

Risk flags: unlimited, Permit2 master approval, stale (14 days), unverified spender, approval to an EOA, unscoped FLOP session, cap at or above free balance, escrow past its deadline.

Each live row can carry an **unsigned** draft: a `flop tx …` line, or EVM calldata (`approve(spender, 0)`, `setApprovalForAll(false)`, Permit2 zero-approve, `uninstallModule`, or `SpendPermissionManager.revoke` with the full permission struct). Drafts say what they do **not** undo.

## What it will not do

- Sign, send, or store keys
- Scan every FLOP `Channels` entry (there is no by-agent index). Channel discovery uses the explorer's `?agent=` lookup only; a 503 fails closed with a caveat.
- Recover stolen funds
- Inventory MCP OAuth tokens or unsigned x402 nonces (see caveats and starter issues)

## Layout

| file | job |
|---|---|
| `src/run.js` | CLI |
| `src/report.js`, `src/flags.js`, `src/drafts.js`, `src/pins.js` | assembly, rules, unsigned payloads, pins |
| `src/flop-discover.js` | FLOP explorer channel-id lookup (`?agent=` only; never scans `Channels`) |
| `src/adapters/` | one file per permission kind |
| `index.html`, `styles.css`, `app.js` | the page (Arc-inspired free tokens; no wallet connect) |
| `test/` | offline tests |
| `examples/` | public FLOP channel ids and a demo report |

MIT. See [SECURITY.md](SECURITY.md).
