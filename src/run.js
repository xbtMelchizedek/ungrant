#!/usr/bin/env node
// ungrant CLI: read-only inventory + unsigned revoke drafts. Never holds a key, never signs.

import { readFileSync } from "node:fs";
import { loadChannelIds } from "./adapters/flop-channel.js";
import { evmChain, readEvmInventory } from "./evm-live.js";
import { resolveChannelIds } from "./flop-discover.js";
import { connectFlop, readFlopAccount } from "./flop-live.js";
import { chainById, FLOP_TESTNET } from "./pins.js";
import { assembleEvm, assembleFlop } from "./report.js";

const usage = `ungrant — read-only agent permission inventory (never signs)

Usage:
  node src/run.js --chain flop-testnet --address <SS58> [--channels file.jsonl]
       # --channels is optional when the explorer can list the agent's channels
  node src/run.js --chain base --address <0x...> [--from-block N]
  node src/run.js --json ...            # machine-readable report
  node src/run.js --help

Exit: 0 ok, 1 error, 2 genesis/chain-id mismatch
`;

function parseArgs(argv) {
  const out = { json: false, chain: null, address: null, channels: null, fromBlock: null, rpc: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") out.help = true;
    else if (a === "--json") out.json = true;
    else if (a === "--chain") out.chain = argv[++i];
    else if (a === "--address" || a === "--addr") out.address = argv[++i];
    else if (a === "--channels") out.channels = argv[++i];
    else if (a === "--from-block") out.fromBlock = Number(argv[++i]);
    else if (a === "--rpc") out.rpc = argv[++i];
    else if (!a.startsWith("-") && !out.address) out.address = a;
    else throw new Error(`unknown argument ${a}`);
  }
  return out;
}

function fail(msg, code = 1, extra) {
  const body = { ok: false, error: msg, ...extra };
  console.error(JSON.stringify(body));
  process.exit(code);
}

function printHuman(report) {
  const lines = [];
  lines.push(`ungrant  ${report.chain}  ${report.address}`);
  lines.push(`read-only  signed=${report.signed}`);
  if (report.at) lines.push(`at  ${JSON.stringify(report.at)}`);
  if (report.balances) {
    lines.push(`free ${report.balances.free_flop}  reserved ${report.balances.reserved_flop}  nonce ${report.balances.nonce}`);
  }
  lines.push(`live rows  ${report.rows.length}   drafts ${report.drafts.length}`);
  if (!report.rows.length) lines.push("nothing live to revoke");
  for (const r of report.rows) {
    const flags = r.flags?.length ? `  [${r.flags.join(", ")}]` : "";
    lines.push(`- ${r.kind}  ${r.subject}  → ${r.grantee}  ${r.amountLabel || r.amount || ""}${flags}`);
    if (r.draft) {
      lines.push(`    draft  ${r.draft.kind}  ready=${r.draft.ready}`);
      if (r.draft.cli) lines.push(`    ${r.draft.cli}`);
      if (r.draft.calldata) lines.push(`    to ${r.draft.calldata.to}  data ${r.draft.calldata.data}`);
      if (r.draft.note) lines.push(`    note  ${r.draft.note}`);
    }
  }
  if (report.history?.length) {
    lines.push(`history  ${report.history.length} closed/absent channels`);
  }
  for (const c of report.caveats || []) lines.push(`caveat  ${c}`);
  console.log(lines.join("\n"));
}

const args = parseArgs(process.argv);
if (args.help || !args.chain || !args.address) {
  console.log(usage);
  process.exit(args.help ? 0 : 1);
}

try {
  const pin = chainById(args.chain);
  if (!pin) fail(`unknown chain ${args.chain}`);

  if (pin.id === "flop-testnet") {
    let fileIds = [];
    if (args.channels) fileIds = loadChannelIds(readFileSync(args.channels, "utf8"));
    const api = await connectFlop({ rpc: args.rpc || FLOP_TESTNET.rpc, genesis: FLOP_TESTNET.genesis });
    try {
      const resolved = await resolveChannelIds(args.address, { fileIds, explorer: FLOP_TESTNET.explorer });
      const raw = await readFlopAccount(api, args.address, resolved.ids, { caveats: resolved.caveats });
      const report = assembleFlop(raw);
      if (args.json) console.log(JSON.stringify(report, null, 2));
      else printHuman(report);
    } finally {
      await api.disconnect();
    }
    process.exit(0);
  }

  const chain = evmChain(args.chain);
  const raw = await readEvmInventory(chain, args.address, { fromBlock: args.fromBlock, rpc: args.rpc });
  const report = assembleEvm(raw);
  if (args.json) console.log(JSON.stringify(report, null, 2));
  else printHuman(report);
  process.exit(0);
} catch (e) {
  fail(String(e.message || e), e.code === 2 ? 2 : 1, e.genesis ? { genesis: e.genesis, expected: e.expected } : undefined);
}
