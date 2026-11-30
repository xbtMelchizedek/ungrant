// Live FLOP compute channels from known ids + reserved balance. Never scans Channels.entries().

import { draftFlopExpireForceOpen, draftFlopTimeout } from "../drafts.js";
import { flagRow } from "../flags.js";
import { CHANNEL_TIMEOUT_GRACE_BLOCKS } from "../pins.js";

const num = (v) => Number(String(v ?? "").replace(/,/g, ""));

export function stateName(state) {
  if (state == null) return "unknown";
  if (typeof state === "string") return state;
  if (typeof state === "object") return Object.keys(state)[0] || "unknown";
  return String(state);
}

export function isLiveState(name) {
  return /^(open|pendingack)$/i.test(String(name).replace(/_/g, ""));
}

export function rowsFromChannels({
  reservedPlanck,
  finalized,
  channels = [],
  grace = CHANNEL_TIMEOUT_GRACE_BLOCKS,
  nowMs,
}) {
  const live = [];
  const history = [];
  let reservedUnexplained = false;
  const reserved = BigInt(reservedPlanck ?? 0);

  for (const ch of channels) {
    if (ch.onChain === "absent") {
      history.push({ ...ch, state: "absent" });
      continue;
    }
    const name = stateName(ch.state);
    const openedAt = num(ch.openedAt);
    const maxDuration = num(ch.sla?.maxDuration ?? ch.sla?.max_duration ?? 0);
    const record = {
      id: `flop-channel:${ch.channel}`,
      kind: "flop-channel",
      subject: "computeChannel",
      grantee: ch.miner,
      amount: ch.escrowPlanck != null ? String(ch.escrowPlanck) : null,
      amountLabel: ch.escrowFlop != null ? `${ch.escrowFlop} FLOP escrow` : "escrow",
      channel: ch.channel,
      state: name,
      openedAt,
      sla: ch.sla,
      lastLedgerStatus: ch.lastLedgerStatus,
    };
    if (!isLiveState(name)) {
      history.push({ ...record, live: false, note: "Closed or absent. Stored escrow is historical, not locked funds." });
      continue;
    }
    let draft = null;
    let escrowExpired = false;
    if (/pendingack/i.test(name)) {
      const ackDeadline = num(ch.state?.PendingAck?.ackDeadline ?? ch.state?.pendingAck?.ackDeadline ?? ch.ackDeadline);
      draft = draftFlopExpireForceOpen(ch.channel, { finalized, ackDeadline });
      escrowExpired = draft.ready === true;
    } else if (/open/i.test(name)) {
      draft = draftFlopTimeout(ch.channel, { finalized, openedAt, maxDuration, grace });
      escrowExpired = draft.ready === true;
    }
    const row = {
      ...record,
      live: true,
      escrowExpired,
      spenderVerified: Boolean(ch.miner),
      draft,
    };
    row.flags = flagRow(row, nowMs);
    live.push(row);
  }

  if (reserved > 0n && live.length === 0) reservedUnexplained = true;
  return { live, history, reservedPlanck: reserved.toString(), reservedUnexplained };
}

export function loadChannelIds(text) {
  if (!text || !String(text).trim()) return [];
  const ids = new Set();
  for (const line of String(text).split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith("#")) continue;
    try {
      const o = JSON.parse(s);
      const id = o.result?.channel || o.channel || o.id;
      if (id && /^0x[0-9a-fA-F]{64}$/.test(id)) ids.add(id.toLowerCase());
    } catch {
      if (/^0x[0-9a-fA-F]{64}$/.test(s)) ids.add(s.toLowerCase());
    }
  }
  return [...ids];
}
