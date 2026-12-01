// Look up an agent's compute-channel ids from the FLOP explorer. Read-only: never signs,
// never holds a key, and never scans ComputeChannel.Channels.entries().
// The ?agent= filter is treated as undocumented: every row must name the requested address.

import { FLOP_TESTNET } from "./pins.js";

export const COMPUTE_CHANNELS_PATH = "/api/compute-channels";
export const DEFAULT_CHANNEL_PAGE = 100;
export const DEFAULT_CHANNEL_MAX_ROWS = 1000;
export const CHANNEL_ID_RE = /^0x[0-9a-fA-F]{64}$/i;
const UA = { "user-agent": "ungrant (+https://github.com/xbtMelchizedek/ungrant)", accept: "application/json" };

export const EXPLORER_DOWN_CAVEAT =
  "The FLOP explorer was down or returned an unusable compute-channels page, so open channels were not discovered. Pass --channels if you have ids, or retry when https://testnet.flopscan.io is healthy.";

export const EXPLORER_MISMATCH_CAVEAT =
  "The explorer returned a compute channel for a different agent than requested; those results were discarded. Pass --channels if you have ids.";

export const EXPLORER_TRUNCATED_CAVEAT =
  "The explorer listed more compute channels for this agent than the lookup cap; some ids may be omitted. Pass --channels for any missing id.";

export const CHANNELS_KEYED_CAVEAT =
  "ComputeChannel.Channels is keyed by channel id only. Open channels not in --channels / the ledger file are omitted.";

const normalizeStatus = (s) => String(s ?? "").replace(/[_-]/g, "").toLowerCase();

export class DiscoverError extends Error {
  constructor(message, { status, code, failClosed = true } = {}) {
    super(message);
    this.name = "DiscoverError";
    this.status = status;
    this.code = code;
    this.failClosed = failClosed;
  }
}

export function isExplorerLiveStatus(status, { includeSettling = false } = {}) {
  const n = normalizeStatus(status);
  if (n === "settling") return includeSettling;
  return n === "open" || n === "pendingack";
}

export function isChannelId(id) {
  return typeof id === "string" && CHANNEL_ID_RE.test(id);
}

/** Refuse a page that mixed in another agent's row. */
export function assertAgentRows(rows, address) {
  for (const row of rows) {
    if (row?.agent !== address) {
      throw new DiscoverError(
        `explorer returned a compute channel for ${row?.agent} when asked for ${address}; refusing to use it`,
        { code: "agent_filter_mismatch" },
      );
    }
  }
}

export function idsFromRows(rows, { address } = {}) {
  if (address) assertAgentRows(rows, address);
  const live = [];
  const history = [];
  for (const row of rows) {
    const id = row?.channelId;
    if (!isChannelId(id)) continue;
    const rec = {
      channel: id.toLowerCase(),
      explorerStatus: row.status,
      paymentStatus: row.paymentStatus,
    };
    if (isExplorerLiveStatus(row.status)) live.push(rec);
    else history.push(rec);
  }
  return { live, history };
}

export function mergeChannelIds(...lists) {
  const ids = new Set();
  for (const list of lists) {
    for (const id of list || []) {
      if (isChannelId(id)) ids.add(id.toLowerCase());
    }
  }
  return [...ids];
}

/**
 * Page /api/compute-channels?agent= for one address. fetchImpl is injected so tests stay offline.
 * Never requests the unfiltered map. Throws DiscoverError (failClosed) on 503 / 5xx / 429 / bad shape.
 */
export async function discoverAgentChannels(
  address,
  {
    explorer = FLOP_TESTNET.explorer,
    fetchImpl = globalThis.fetch,
    limit = DEFAULT_CHANNEL_PAGE,
    maxRows = DEFAULT_CHANNEL_MAX_ROWS,
  } = {},
) {
  if (!address) throw new DiscoverError("address required", { code: "bad_input", failClosed: false });
  const base = String(explorer).replace(/\/$/, "");
  const expectedHost = new URL(base).host;
  const rows = [];
  let total = null;
  for (let offset = 0, pages = 0; rows.length < maxRows; pages++) {
    if (pages > 50) throw new DiscoverError("compute-channels: too many pages", { code: "too_many_pages" });
    const url = `${base}${COMPUTE_CHANNELS_PATH}?limit=${limit}&offset=${offset}&agent=${encodeURIComponent(address)}`;
    let r;
    try {
      r = await fetchImpl(url, { headers: UA, signal: AbortSignal.timeout(30_000), redirect: "follow" });
    } catch (e) {
      throw new DiscoverError(`explorer compute-channels: ${e.message || e}`, { code: "explorer_down" });
    }
    const finalUrl = r.url || url;
    if (new URL(finalUrl).host !== expectedHost) {
      throw new DiscoverError("explorer redirected to a different host; refusing the page", { code: "explorer_redirect" });
    }
    if (r.status === 429 || r.status === 503 || r.status >= 500) {
      let body = "";
      try {
        body = (await r.text()).slice(0, 160);
      } catch {
        /* ignore */
      }
      throw new DiscoverError(`explorer compute-channels HTTP ${r.status}${body ? `: ${body}` : ""}`, {
        status: r.status,
        code: "explorer_down",
      });
    }
    if (!r.ok) {
      throw new DiscoverError(`explorer compute-channels HTTP ${r.status}`, { status: r.status, code: "explorer_error" });
    }
    let j;
    try {
      j = await r.json();
    } catch {
      throw new DiscoverError("compute-channels: body was not JSON", { code: "bad_shape" });
    }
    const page = Array.isArray(j?.data) ? j.data : null;
    if (!page) throw new DiscoverError("compute-channels: no data array", { code: "bad_shape" });
    assertAgentRows(page, address);
    for (const row of page) {
      if (rows.length < maxRows) rows.push(row);
    }
    offset += page.length;
    total = Number.isSafeInteger(j.pagination?.total) ? j.pagination.total : total;
    if (page.length === 0 || !j.pagination?.hasMore) {
      return { rows, total, complete: true, truncated: false };
    }
  }
  return { rows, total, complete: total !== null && rows.length >= total, truncated: total === null || rows.length < total };
}

/**
 * Union --channels file ids with explorer discovery. On a fail-closed explorer error,
 * returns the file ids only and caveats to print on the report. Does not throw for 503.
 */
export async function resolveChannelIds(
  address,
  { fileIds = [], explorer, fetchImpl, limit, maxRows } = {},
) {
  const caveats = [];
  let discovered = [];
  let discovery = "down";
  try {
    const got = await discoverAgentChannels(address, { explorer, fetchImpl, limit, maxRows });
    const split = idsFromRows(got.rows, { address });
    discovered = [...split.live, ...split.history].map((r) => r.channel);
    if (got.truncated) {
      caveats.push(EXPLORER_TRUNCATED_CAVEAT);
      discovery = "truncated";
    } else {
      discovery = "ok";
    }
  } catch (e) {
    if (e instanceof DiscoverError && e.failClosed) {
      caveats.push(e.code === "agent_filter_mismatch" ? EXPLORER_MISMATCH_CAVEAT : EXPLORER_DOWN_CAVEAT);
      caveats.push(CHANNELS_KEYED_CAVEAT);
      discovery = "down";
    } else {
      throw e;
    }
  }
  return {
    ids: mergeChannelIds(fileIds, discovered),
    caveats,
    discovery,
    discoveredCount: discovered.length,
  };
}
