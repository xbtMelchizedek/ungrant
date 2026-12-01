// Live FLOP testnet reads via @polkadot/api when installed. Genesis is pinned. Never signs.

import { flopFromPlanck } from "./report.js";
import { FLOP_TESTNET } from "./pins.js";

export async function connectFlop({ rpc = FLOP_TESTNET.rpc, genesis = FLOP_TESTNET.genesis, apiFactory } = {}) {
  const { ApiPromise, HttpProvider } = apiFactory || (await importPolkadot());
  const api = await ApiPromise.create({ provider: new HttpProvider(rpc), noInitWarn: true });
  const got = api.genesisHash.toHex();
  if (got.toLowerCase() !== genesis.toLowerCase()) {
    await api.disconnect();
    const err = new Error(`genesis_mismatch: ${got}`);
    err.code = 2;
    err.genesis = got;
    err.expected = genesis;
    throw err;
  }
  return api;
}

async function importPolkadot() {
  try {
    return await import("@polkadot/api");
  } catch (e) {
    const err = new Error(
      "FLOP live reads need @polkadot/api. Install it with npm install @polkadot/api (optionalDependency).",
    );
    err.cause = e;
    throw err;
  }
}

const human = (v) => {
  if (v == null) return null;
  if (typeof v.isNone === "boolean") return v.isNone ? null : v.unwrap?.().toHuman?.() ?? v.toHuman?.() ?? v.toJSON();
  return v.toHuman?.() ?? v.toJSON?.() ?? v;
};

export async function readFlopAccount(api, address, channelIds = [], { caveats } = {}) {
  const header = await api.rpc.chain.getHeader();
  const finalized = await api.rpc.chain.getFinalizedHead();
  const finHeader = await api.rpc.chain.getHeader(finalized);
  const acct = await api.query.system.account(address);
  const free = acct.data.free.toString();
  const reserved = acct.data.reserved.toString();
  const frozen = acct.data.frozen.toString();

  const sessions = [];
  if (api.query.flopSessionKeys?.sessions) {
    for (const [k, v] of await api.query.flopSessionKeys.sessions.entries(address)) {
      sessions.push({ owner: k.args[0].toString(), delegate: k.args[1].toString(), token: v.toHuman(), json: v.toJSON() });
    }
  }
  const asDelegate = human(await api.query.flopSessionKeys?.delegateSessions?.(address));
  const sessionCount = human(await api.query.flopSessionKeys?.sessionCount?.(address));

  const wallet = human(await api.query.agentWallet?.wallets?.(address));
  const walletFunds = human(await api.query.agentWallet?.walletFunds?.(address));
  const agentsByOwner = human(await api.query.agentIdentity?.agentsByOwner?.(address)) || [];

  const assetApprovals = [];
  if (api.query.ledger?.instruments && api.query.assets?.approvals) {
    for (const [k] of await api.query.ledger.instruments.entries()) {
      const id = k.args[0].toHex();
      let rows = [];
      try {
        rows = await api.query.assets.approvals.entries(id, address);
      } catch {
        rows = [];
      }
      for (const [kk, vv] of rows) {
        assetApprovals.push({ asset: id, keys: kk.args.map((a) => a.toString()), approval: vv.toHuman(), amount: vv.toJSON()?.amount ?? vv.toJSON()?.[0] });
      }
    }
  }

  const channels = [];
  for (const id of channelIds) {
    const c = await api.query.computeChannel.channels(id);
    if (!c || c.isNone) {
      channels.push({ channel: id, onChain: "absent" });
      continue;
    }
    const ch = c.unwrap();
    const h = ch.toHuman();
    const j = ch.toJSON();
    const state = typeof h.state === "object" && h.state !== null ? Object.keys(h.state)[0] : String(h.state);
    channels.push({
      channel: id,
      onChain: "present",
      agent: h.agent,
      miner: h.miner,
      state: h.state,
      stateName: state,
      escrowPlanck: j.escrow != null ? (typeof j.escrow === "string" ? BigInt(j.escrow).toString() : String(j.escrow)) : undefined,
      escrowFlop: j.escrow != null ? flopFromPlanck(typeof j.escrow === "string" && j.escrow.startsWith("0x") ? BigInt(j.escrow) : j.escrow) : undefined,
      openedAt: h.openedAt,
      sla: h.sla,
      ackDeadline: h.state?.PendingAck?.ackDeadline ?? h.state?.pendingAck?.ackDeadline,
    });
  }

  return {
    chain: "flop-testnet",
    address,
    at: {
      head: header.number.toNumber(),
      finalized: finHeader.number.toNumber(),
      genesis: api.genesisHash.toHex(),
      spec: api.runtimeVersion.specVersion.toNumber(),
    },
    finalized: finHeader.number.toNumber(),
    balances: {
      free,
      reserved,
      frozen,
      free_flop: flopFromPlanck(free),
      reserved_flop: flopFromPlanck(reserved),
      frozen_flop: flopFromPlanck(frozen),
      nonce: acct.nonce.toNumber(),
    },
    sessions,
    asDelegate: asDelegate || [],
    sessionCount,
    wallet,
    walletFunds,
    agentsByOwner,
    assetApprovals,
    channels,
    caveats: caveats ?? [
      "ComputeChannel.Channels is keyed by channel id only. Open channels not in --channels / the ledger file are omitted.",
    ],
  };
}
