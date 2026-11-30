// Live EVM reads: Blockscout approval list when it works, then eth_call to confirm live allowances.
// Logs fallback is opt-in with --from-block. Never sends a transaction.

import { uniqueApprovalForAll, uniqueApprovals, uniquePermit2 } from "./adapters/evm-allowance.js";
import { installedModules } from "./adapters/evm-modules.js";
import { jsonRpc } from "./jsonrpc.js";
import {
  APPROVAL_FOR_ALL_TOPIC,
  APPROVAL_TOPIC,
  BASE,
  ETHEREUM,
  PERMIT2,
  PERMIT2_APPROVAL_TOPIC,
  MODULE_INSTALLED_TOPIC,
  MODULE_UNINSTALLED_TOPIC,
} from "./pins.js";
import { toBig } from "./flags.js";

const addr = (a) => String(a).toLowerCase();
const padTopic = (a) => "0x" + String(a).replace(/^0x/i, "").toLowerCase().padStart(64, "0");

export function evmChain(id) {
  if (id === "base") return BASE;
  if (id === "ethereum" || id === "eth") return ETHEREUM;
  return null;
}

export async function pickRpc(chain, { fetchImpl, rpc } = {}) {
  const candidates = [rpc, chain.rpc, ...(chain.rpcFallbacks || [])].filter(Boolean);
  const seen = new Set();
  let lastErr;
  for (const url of candidates) {
    if (seen.has(url)) continue;
    seen.add(url);
    try {
      await assertChainId(chain, { fetchImpl, rpc: url });
      return url;
    } catch (e) {
      lastErr = e;
      if (e.code === 2) throw e;
    }
  }
  throw lastErr || new Error("no working rpc for " + chain.id);
}


export async function assertChainId(chain, { fetchImpl, rpc } = {}) {
  const raw = await jsonRpc(rpc || chain.rpc, "eth_chainId", [], { fetchImpl });
  const got = Number(raw);
  if (got !== chain.chainId) {
    const err = new Error(`chain_id_mismatch: ${got} expected ${chain.chainId}`);
    err.code = 2;
    throw err;
  }
  return got;
}

export async function ethCall(chain, to, data, { fetchImpl, rpc } = {}) {
  return jsonRpc(rpc || chain.rpc, "eth_call", [{ to, data }, "latest"], { fetchImpl, timeoutMs: 20000 });
}

export async function ethGetCode(chain, address, { fetchImpl, rpc } = {}) {
  const code = await jsonRpc(rpc || chain.rpc, "eth_getCode", [address, "latest"], { fetchImpl });
  return code && code !== "0x" && code !== "0x0";
}

export async function ethBlockNumber(chain, { fetchImpl, rpc } = {}) {
  const n = await jsonRpc(rpc || chain.rpc, "eth_blockNumber", [], { fetchImpl });
  return Number(n);
}

function decodeUint(result) {
  if (!result || result === "0x") return 0n;
  return toBig(result);
}

function decodeBool(result) {
  return toBig(result || "0x0") !== 0n;
}

function decodePermit2(result) {
  const h = String(result || "0x").replace(/^0x/i, "").padStart(192, "0");
  return {
    amount: toBig("0x" + h.slice(0, 64)),
    expiration: Number(toBig("0x" + h.slice(64, 128))),
    nonce: Number(toBig("0x" + h.slice(128, 192))),
  };
}

const SEL = {
  allowance: "0xdd62ed3e",
  isApprovedForAll: "0xe985e9c5",
  permit2Allowance: "0x927da105", // allowance(address owner, address token, address spender)
  decimals: "0x313ce567",
  symbol: "0x95d89b41",
};

function encodeAddr(a) {
  return String(a).replace(/^0x/i, "").toLowerCase().padStart(64, "0");
}

export async function readAllowance(chain, token, owner, spender, opts) {
  const data = SEL.allowance + encodeAddr(owner) + encodeAddr(spender);
  return decodeUint(await ethCall(chain, token, data, opts));
}

export async function readIsApprovedForAll(chain, token, owner, spender, opts) {
  const data = SEL.isApprovedForAll + encodeAddr(owner) + encodeAddr(spender);
  return decodeBool(await ethCall(chain, token, data, opts));
}

export async function readPermit2Allowance(chain, permit2, owner, token, spender, opts) {
  const data = SEL.permit2Allowance + encodeAddr(owner) + encodeAddr(token) + encodeAddr(spender);
  return decodePermit2(await ethCall(chain, permit2, data, opts));
}

export async function readTokenMeta(chain, token, opts) {
  let decimals = 18;
  let symbol = null;
  try {
    decimals = Number(decodeUint(await ethCall(chain, token, SEL.decimals, opts)));
  } catch {
    decimals = 18;
  }
  try {
    symbol = decodeString(await ethCall(chain, token, SEL.symbol, opts));
  } catch {
    symbol = null;
  }
  return { decimals, symbol };
}

function decodeString(result) {
  if (!result || result === "0x") return null;
  const h = String(result).replace(/^0x/i, "");
  // string or bytes32
  if (h.length === 64) {
    const buf = Buffer.from(h, "hex");
    const z = buf.indexOf(0);
    return buf.slice(0, z < 0 ? buf.length : z).toString("utf8") || null;
  }
  if (h.length >= 128) {
    const len = Number(toBig("0x" + h.slice(64, 128)));
    const data = Buffer.from(h.slice(128, 128 + len * 2), "hex");
    return data.toString("utf8") || null;
  }
  return null;
}

export async function fetchBlockscoutApprovals(chain, owner, { fetchImpl = fetch } = {}) {
  const url = `${chain.blockscout}/api/v2/addresses/${owner}/allowances`;
  const res = await fetchImpl(url, { headers: { accept: "application/json" } });
  if (res.status === 404) return { ok: false, reason: "blockscout_allowances_404", items: [] };
  if (!res.ok) return { ok: false, reason: `blockscout_http_${res.status}`, items: [] };
  const body = await res.json();
  const items = body.items || body.allowances || body || [];
  if (!Array.isArray(items)) return { ok: false, reason: "blockscout_shape", items: [] };
  return { ok: true, items };
}

export function normalizeBlockscoutItems(items, owner) {
  const allowances = [];
  const approvalForAll = [];
  const permit2 = [];
  for (const it of items) {
    const token = it.token?.address || it.token_address || it.address || it.token;
    const spender = it.spender?.hash || it.spender?.address || it.spender || it.spender_address;
    const typ = String(it.type || it.token?.type || it.allowance_type || "").toLowerCase();
    const value = it.value ?? it.allowance ?? it.amount;
    if (!token || !spender) continue;
    if (typ.includes("permit2") || addr(spender) === addr(PERMIT2) && typ.includes("permit")) {
      permit2.push({
        token: addr(token),
        spender: addr(it.permit2_spender || it.spender_address || spender),
        amount: value,
        expiration: it.expiration,
      });
      continue;
    }
    if (typ.includes("nft") || typ.includes("erc-721") || typ.includes("erc721") || typ.includes("erc-1155") || it.approval_for_all) {
      approvalForAll.push({ token: addr(token), spender: addr(spender), approved: true });
      continue;
    }
    allowances.push({
      token: addr(token),
      spender: addr(spender),
      amountHint: value,
      symbol: it.token?.symbol,
      decimals: it.token?.decimals,
    });
  }
  return { owner, allowances, approvalForAll, permit2 };
}

export async function getLogs(chain, filter, { fetchImpl, rpc } = {}) {
  return jsonRpc(rpc || chain.rpc, "eth_getLogs", [filter], { fetchImpl, timeoutMs: 30000 });
}

export async function discoverFromLogs(chain, owner, { fromBlock, toBlock = "latest", fetchImpl, rpc } = {}) {
  const from = typeof fromBlock === "number" ? "0x" + fromBlock.toString(16) : fromBlock;
  const ownerTopic = padTopic(owner);
  const one = (filter, name) => getLogs(chain, filter, { fetchImpl, rpc }).catch((e) => ({ error: String(e), name }));
  const erc20 = await one({ fromBlock: from, toBlock, topics: [APPROVAL_TOPIC, ownerTopic] }, "erc20");
  const forall = await one({ fromBlock: from, toBlock, topics: [APPROVAL_FOR_ALL_TOPIC, ownerTopic] }, "approvalForAll");
  const p2 = await one({ fromBlock: from, toBlock, address: PERMIT2, topics: [PERMIT2_APPROVAL_TOPIC, ownerTopic] }, "permit2");
  const mods = await one({ fromBlock: from, toBlock, address: owner, topics: [[MODULE_INSTALLED_TOPIC, MODULE_UNINSTALLED_TOPIC]] }, "modules");
  const caveats = [];
  const take = (v, name) => {
    if (v && v.error) {
      caveats.push(`${name} logs failed: ${v.error}`);
      return [];
    }
    return Array.isArray(v) ? v : [];
  };
  return {
    approvals: uniqueApprovals(take(erc20, "erc20"), owner),
    approvalForAll: uniqueApprovalForAll(take(forall, "approvalForAll"), owner),
    permit2: uniquePermit2(take(p2, "permit2"), owner),
    modules: installedModules(take(mods, "modules")),
    caveats,
  };
}

export async function confirmLive(chain, owner, discovered, { fetchImpl, rpc } = {}) {
  const allowances = [];
  for (const a of discovered.approvals || discovered.allowances || []) {
    const amount = await readAllowance(chain, a.token, owner, a.spender, { fetchImpl, rpc });
    const hasCode = await ethGetCode(chain, a.spender, { fetchImpl, rpc }).catch(() => null);
    const meta = a.symbol ? { symbol: a.symbol, decimals: a.decimals } : await readTokenMeta(chain, a.token, { fetchImpl, rpc }).catch(() => ({ decimals: 18, symbol: a.symbol }));
    allowances.push({
      token: a.token,
      spender: a.spender,
      amount,
      symbol: meta.symbol,
      decimals: meta.decimals,
      hasCode,
      lastActivityMs: a.lastActivityMs ?? null,
    });
  }
  const approvalForAll = [];
  for (const a of discovered.approvalForAll || []) {
    const approved = await readIsApprovedForAll(chain, a.token, owner, a.spender, { fetchImpl, rpc });
    const hasCode = await ethGetCode(chain, a.spender, { fetchImpl, rpc }).catch(() => null);
    approvalForAll.push({ token: a.token, spender: a.spender, approved, hasCode });
  }
  const permit2 = [];
  for (const a of discovered.permit2 || []) {
    const live = await readPermit2Allowance(chain, a.permit2 || PERMIT2, owner, a.token, a.spender, { fetchImpl, rpc });
    const hasCode = await ethGetCode(chain, a.spender, { fetchImpl, rpc }).catch(() => null);
    const meta = await readTokenMeta(chain, a.token, { fetchImpl, rpc }).catch(() => ({ decimals: 18, symbol: null }));
    permit2.push({
      token: a.token,
      spender: a.spender,
      amount: live.amount,
      expiration: live.expiration,
      permit2: a.permit2 || PERMIT2,
      symbol: meta.symbol,
      decimals: meta.decimals,
      hasCode,
    });
  }
  return { allowances, approvalForAll, permit2, modules: discovered.modules || [] };
}

export async function readEvmInventory(chain, owner, { fromBlock, fetchImpl, rpc } = {}) {
  rpc = await pickRpc(chain, { fetchImpl, rpc });
  const block = await ethBlockNumber(chain, { fetchImpl, rpc });
  const caveats = [];
  let discovered = { approvals: [], approvalForAll: [], permit2: [], modules: [] };

  const bs = await fetchBlockscoutApprovals(chain, owner, { fetchImpl }).catch((e) => ({ ok: false, reason: String(e), items: [] }));
  if (bs.ok && bs.items.length) {
    const n = normalizeBlockscoutItems(bs.items, owner);
    discovered = {
      approvals: n.allowances,
      approvalForAll: n.approvalForAll,
      permit2: n.permit2,
      modules: [],
    };
  } else {
    caveats.push(`Blockscout allowances unavailable (${bs.reason || "empty"}).`);
    if (fromBlock == null) {
      caveats.push(
        "No --from-block given, so eth_getLogs was not used (a full-history filter is too wide). Pass --from-block to scan logs, or rely on an explorer list.",
      );
    }
  }
  if (fromBlock != null) {
    const fromLogs = await discoverFromLogs(chain, owner, { fromBlock, fetchImpl, rpc });
    caveats.push(...fromLogs.caveats);
    const merge = (a, b, key) => {
      const m = new Map();
      for (const x of [...a, ...b]) m.set(key(x), x);
      return [...m.values()];
    };
    discovered.approvals = merge(discovered.approvals, fromLogs.approvals, (x) => x.token + x.spender);
    discovered.approvalForAll = merge(discovered.approvalForAll, fromLogs.approvalForAll, (x) => x.token + x.spender);
    discovered.permit2 = merge(discovered.permit2, fromLogs.permit2, (x) => x.token + x.spender);
    discovered.modules = fromLogs.modules;
  }

  const live = await confirmLive(chain, owner, discovered, { fetchImpl, rpc });
  return {
    chain: chain.id,
    chainId: chain.chainId,
    address: owner,
    at: { block },
    allowances: live.allowances,
    approvalForAll: live.approvalForAll,
    permit2: live.permit2,
    modules: live.modules,
    spendPermissions: [],
    caveats: [
      ...caveats,
      "Coinbase spend permissions are not listed unless supplied as a fixture: only the permission hash is indexed, so a default full-chain scan is out of scope for v1.",
    ],
  };
}
