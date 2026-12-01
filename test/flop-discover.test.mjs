import assert from "node:assert/strict";
import { test } from "node:test";
import { assembleFlop } from "../src/report.js";
import {
  CHANNELS_KEYED_CAVEAT,
  COMPUTE_CHANNELS_PATH,
  DiscoverError,
  EXPLORER_DOWN_CAVEAT,
  EXPLORER_MISMATCH_CAVEAT,
  EXPLORER_TRUNCATED_CAVEAT,
  assertAgentRows,
  discoverAgentChannels,
  idsFromRows,
  isExplorerLiveStatus,
  mergeChannelIds,
  resolveChannelIds,
} from "../src/flop-discover.js";

const AGENT = "5ExampleAgentAddressForFixtureOnlyxxxxxxxxxxxxxxx";
const OTHER = "5SomeoneElseShouldNotBeCountedxxxxxxxxxxxxxxxxxxx";
const OPEN_ID = "0x" + "11".repeat(32);
const SETTLED_ID = "0x" + "22".repeat(32);
const SETTLING_ID = "0x" + "33".repeat(32);
const PENDING_ID = "0x" + "44".repeat(32);
const FILE_ID = "0x" + "55".repeat(32);

const ok = (rows, pagination) => ({
  ok: true,
  status: 200,
  url: "https://testnet.flopscan.io" + COMPUTE_CHANNELS_PATH,
  json: async () => ({ data: rows, pagination }),
  text: async () => JSON.stringify({ data: rows, pagination }),
});

const fail = (status, body = '{"error":"Era-T reader unavailable"}') => ({
  ok: false,
  status,
  url: "https://testnet.flopscan.io" + COMPUTE_CHANNELS_PATH,
  json: async () => JSON.parse(body),
  text: async () => body,
});

test("open and pending_ack count as live explorer statuses; settled does not", () => {
  assert.equal(isExplorerLiveStatus("open"), true);
  assert.equal(isExplorerLiveStatus("pending_ack"), true);
  assert.equal(isExplorerLiveStatus("PendingAck"), true);
  assert.equal(isExplorerLiveStatus("settled"), false);
  assert.equal(isExplorerLiveStatus("timedout"), false);
  assert.equal(isExplorerLiveStatus("settling"), false);
  assert.equal(isExplorerLiveStatus("settling", { includeSettling: true }), true);
});

test("assertAgentRows refuses a mixed-in row", () => {
  assert.throws(
    () => assertAgentRows([{ agent: OTHER, channelId: OPEN_ID }], AGENT),
    (e) => e instanceof DiscoverError && e.code === "agent_filter_mismatch" && e.failClosed,
  );
});

test("idsFromRows splits live vs history and lowercases ids", () => {
  const { live, history } = idsFromRows(
    [
      { agent: AGENT, channelId: OPEN_ID.toUpperCase(), status: "open", paymentStatus: "LOCKED" },
      { agent: AGENT, channelId: PENDING_ID, status: "pending_ack", paymentStatus: "LOCKED" },
      { agent: AGENT, channelId: SETTLED_ID, status: "settled", paymentStatus: "PAID" },
      { agent: AGENT, channelId: SETTLING_ID, status: "settling", paymentStatus: "LOCKED" },
    ],
    { address: AGENT },
  );
  assert.deepEqual(
    live.map((r) => r.channel),
    [OPEN_ID, PENDING_ID],
  );
  assert.equal(history.length, 2);
  assert.ok(history.some((r) => r.channel === SETTLED_ID && r.explorerStatus === "settled"));
  assert.ok(history.some((r) => r.channel === SETTLING_ID));
});

test("mergeChannelIds unions, lowercases, and drops junk", () => {
  const ids = mergeChannelIds([FILE_ID.toUpperCase(), "not-an-id"], [OPEN_ID, FILE_ID]);
  assert.deepEqual(ids.sort(), [OPEN_ID, FILE_ID].sort());
});

test("discoverAgentChannels pages ?agent= and never uses the unfiltered map", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const u = new URL(url);
    assert.equal(u.pathname, COMPUTE_CHANNELS_PATH);
    assert.equal(u.searchParams.get("agent"), AGENT);
    assert.equal(u.searchParams.has("owner"), false);
    const offset = Number(u.searchParams.get("offset") ?? 0);
    if (offset === 0) {
      return ok([{ agent: AGENT, channelId: OPEN_ID, status: "open" }], { total: 2, limit: 1, offset: 0, hasMore: true });
    }
    return ok([{ agent: AGENT, channelId: SETTLED_ID, status: "settled" }], { total: 2, limit: 1, offset: 1, hasMore: false });
  };
  const got = await discoverAgentChannels(AGENT, { fetchImpl, limit: 1 });
  assert.equal(got.rows.length, 2);
  assert.equal(got.complete, true);
  assert.equal(got.truncated, false);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => c.includes("agent=" + AGENT)));
});

test("HTTP 503, 429 and 500 fail-close with explorer_down", async () => {
  for (const status of [503, 429, 500]) {
    await assert.rejects(
      () => discoverAgentChannels(AGENT, { fetchImpl: async () => fail(status) }),
      (e) => e instanceof DiscoverError && e.code === "explorer_down" && e.status === status && e.failClosed,
    );
  }
});

test("missing data array and invalid JSON fail-close as bad_shape", async () => {
  await assert.rejects(
    () => discoverAgentChannels(AGENT, { fetchImpl: async () => ok() }),
    (e) => e instanceof DiscoverError && e.code === "bad_shape" && e.failClosed,
  );
  await assert.rejects(
    () =>
      discoverAgentChannels(AGENT, {
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          url: "https://testnet.flopscan.io" + COMPUTE_CHANNELS_PATH,
          json: async () => {
            throw new SyntaxError("bad");
          },
          text: async () => "not-json",
        }),
      }),
    (e) => e instanceof DiscoverError && e.code === "bad_shape" && e.failClosed,
  );
});

test("a network error fail-closes and does not throw past resolveChannelIds", async () => {
  const fetchImpl = async () => {
    throw new Error("fetch failed");
  };
  const resolved = await resolveChannelIds(AGENT, { fileIds: [FILE_ID], fetchImpl });
  assert.deepEqual(resolved.ids, [FILE_ID]);
  assert.equal(resolved.discovery, "down");
  assert.ok(resolved.caveats.includes(EXPLORER_DOWN_CAVEAT));
  assert.ok(resolved.caveats.includes(CHANNELS_KEYED_CAVEAT));
});

test("a different-host redirect is refused", async () => {
  await assert.rejects(
    () =>
      discoverAgentChannels(AGENT, {
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          url: "https://evil.example/api/compute-channels",
          json: async () => ({ data: [], pagination: { hasMore: false } }),
          text: async () => "{}",
        }),
      }),
    (e) => e instanceof DiscoverError && e.code === "explorer_redirect" && e.failClosed,
  );
});

test("resolveChannelIds unions --channels with discovered ids and drops the keyed caveat on success", async () => {
  const fetchImpl = async () =>
    ok(
      [
        { agent: AGENT, channelId: OPEN_ID, status: "open" },
        { agent: AGENT, channelId: SETTLED_ID, status: "settled" },
      ],
      { total: 2, limit: 100, offset: 0, hasMore: false },
    );
  const resolved = await resolveChannelIds(AGENT, { fileIds: [FILE_ID], fetchImpl });
  assert.equal(resolved.discovery, "ok");
  assert.deepEqual(resolved.ids.sort(), [OPEN_ID, SETTLED_ID, FILE_ID].sort());
  assert.equal(resolved.caveats.length, 0);
});

test("a mismatched agent page is discarded; --channels ids are kept", async () => {
  const fetchImpl = async () =>
    ok([{ agent: OTHER, channelId: OPEN_ID, status: "open" }], { total: 1, limit: 1, offset: 0, hasMore: false });
  const resolved = await resolveChannelIds(AGENT, { fileIds: [FILE_ID], fetchImpl });
  assert.equal(resolved.discovery, "down");
  assert.deepEqual(resolved.ids, [FILE_ID]);
  assert.ok(resolved.caveats.includes(EXPLORER_MISMATCH_CAVEAT));
  assert.ok(resolved.caveats.includes(CHANNELS_KEYED_CAVEAT));
  assert.ok(!resolved.caveats.includes(EXPLORER_DOWN_CAVEAT));
});

test("maxRows truncation sets a caveat and keeps the ids already read", async () => {
  const fetchImpl = async (url) => {
    const offset = Number(new URL(url).searchParams.get("offset") ?? 0);
    return ok([{ agent: AGENT, channelId: offset === 0 ? OPEN_ID : SETTLED_ID, status: "open" }], {
      total: 3,
      limit: 1,
      offset,
      hasMore: true,
    });
  };
  const resolved = await resolveChannelIds(AGENT, { fetchImpl, limit: 1, maxRows: 2 });
  assert.equal(resolved.discovery, "truncated");
  assert.equal(resolved.discoveredCount, 2);
  assert.ok(resolved.caveats.includes(EXPLORER_TRUNCATED_CAVEAT));
  assert.ok(!resolved.caveats.includes(CHANNELS_KEYED_CAVEAT));
});

test("assembleFlop: a discovered open channel is named without --channels, and reserved is explained", () => {
  const report = assembleFlop({
    chain: "flop-testnet",
    address: "5X",
    finalized: 2000,
    balances: { reserved: (10n ** 18n).toString(), free: "0", reserved_flop: "1.0", free_flop: "0", nonce: 1 },
    channels: [
      {
        channel: OPEN_ID,
        onChain: "present",
        miner: "5Miner",
        state: "Open",
        escrowPlanck: (10n ** 18n).toString(),
        escrowFlop: "1.0",
        openedAt: 1000,
        sla: { maxDuration: 1200 },
      },
    ],
    caveats: [],
  });
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0].channel, OPEN_ID);
  assert.ok(!report.caveats.some((c) => /incomplete/i.test(c)));
});

test("assembleFlop: explorer-down keeps the reserved-unexplained caveat plus the discovery caveat", () => {
  const report = assembleFlop({
    chain: "flop-testnet",
    address: "5X",
    finalized: 10,
    balances: { reserved: "1000", free: "0" },
    channels: [],
    caveats: [EXPLORER_DOWN_CAVEAT, CHANNELS_KEYED_CAVEAT],
  });
  assert.equal(report.rows.length, 0);
  assert.ok(report.caveats.some((c) => /incomplete/i.test(c)));
  assert.ok(report.caveats.includes(EXPLORER_DOWN_CAVEAT));
  assert.ok(report.caveats.includes(CHANNELS_KEYED_CAVEAT));
});
