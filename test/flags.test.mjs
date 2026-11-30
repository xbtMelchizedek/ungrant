import assert from "node:assert/strict";
import { test } from "node:test";
import { flagRow, isStale, isUnlimited, sortFlags, toBig } from "../src/flags.js";
import { PERMIT2, UINT256_MAX } from "../src/pins.js";

test("unlimited detects max uint256 and the 2^255 floor", () => {
  assert.equal(isUnlimited(UINT256_MAX), true);
  assert.equal(isUnlimited(1n << 255n), true);
  assert.equal(isUnlimited(10n ** 18n), false);
  assert.equal(isUnlimited("0"), false);
});

test("stale is false when last activity is missing, true after the window", () => {
  const now = 1_700_000_000_000;
  assert.equal(isStale(null, now), false);
  assert.equal(isStale(now - 1000, now), false);
  assert.equal(isStale(now - 15 * 24 * 60 * 60 * 1000, now), true);
});

test("flagRow composes unlimited, stale, eoa, unverified, escrow, unscoped", () => {
  const now = 1_700_000_000_000;
  const flags = flagRow(
    {
      amount: UINT256_MAX,
      grantee: "0x1111111111111111111111111111111111111111",
      hasCode: false,
      lastActivityMs: now - 20 * 24 * 60 * 60 * 1000,
      unscopedSession: true,
      escrowExpired: true,
    },
    now,
  );
  assert.deepEqual(sortFlags(flags), [
    "unlimited",
    "escrow-expired",
    "unscoped-session",
    "eoa",
    "unverified-spender",
    "stale",
  ]);
});

test("known spender Permit2 is not unverified; still flags unlimited master approval", () => {
  const flags = flagRow({
    amount: UINT256_MAX,
    grantee: PERMIT2,
    permit2Master: true,
    hasCode: true,
  });
  assert.ok(flags.includes("unlimited"));
  assert.ok(flags.includes("permit2-master"));
  assert.ok(!flags.includes("unverified-spender"));
});

test("toBig accepts comma-separated and hex", () => {
  assert.equal(toBig("1,200"), 1200n);
  assert.equal(toBig("0x10"), 16n);
});
