// Unsigned revoke drafts only. This file must never import a signer, a key ring, or a wallet client.
// A draft is a description plus calldata / an extrinsic name the human takes to their own wallet.

import { CHANNEL_TIMEOUT_GRACE_BLOCKS, PERMIT2 } from "./pins.js";

const NOTE = {
  session:
    "Owner-signed. Stops future execute_via_session. Does not close channels already opened, refund settled escrow, or clear asset approvals.",
  expire:
    "Permissionless. Refunds escrow if the miner never acked. Ready only after the ack deadline.",
  timeout:
    "Permissionless after maxDuration plus a 300-block grace. Refunds leftover escrow. Does not undo a cooperative settle.",
  wallet:
    "Owner-signed. Revokes a sponsored payment or deactivates the agent wallet. Does not move funds by itself unless you also withdraw.",
  approve0:
    "Same function as approve, with amount 0. Does not recover tokens already transferred. Does not clear Permit2 sub-approvals or session keys.",
  approvalForAll:
    "Calls setApprovalForAll(spender, false). Does not transfer NFTs back.",
  permit2:
    "Zeros the Permit2 sub-approval. The unlimited ERC-20 approval to Permit2 itself is a separate row.",
  module:
    "ERC-7579 uninstallModule calldata. Confirm the module type and context before signing. Does not clear token allowances the module already used.",
  spendperm:
    "Calls SpendPermissionManager.revoke with the permission hash. Does not cancel already-settled spends or EIP-3009 signatures.",
};

export function draftFlopRevokeSession(delegate) {
  return {
    kind: "flopSessionKeys.revoke_session",
    ready: true,
    args: { delegate },
    cli: `flop tx flopSessionKeys revokeSession ${delegate}`,
    note: NOTE.session,
  };
}

export function draftFlopExpireForceOpen(channel, { finalized, ackDeadline }) {
  const ready = finalized != null && ackDeadline != null && Number(finalized) > Number(ackDeadline);
  return {
    kind: "computeChannel.expire_force_open",
    ready,
    args: { channel, ackDeadline, finalized },
    cli: `flop tx computeChannel expireForceOpen ${channel}`,
    note: NOTE.expire,
  };
}

export function draftFlopTimeout(channel, { finalized, openedAt, maxDuration, grace = CHANNEL_TIMEOUT_GRACE_BLOCKS }) {
  const readyAt = Number(openedAt) + Number(maxDuration) + Number(grace);
  const ready = finalized != null && Number.isFinite(readyAt) && Number(finalized) > readyAt;
  return {
    kind: "computeChannel.timeout",
    ready,
    args: { channel, openedAt, maxDuration, grace, readyAt, finalized },
    cli: `flop tx computeChannel timeout ${channel}`,
    note: NOTE.timeout,
  };
}

export function draftFlopRevokeSponsoredPayment(paymentId) {
  return {
    kind: "agentWallet.revoke_sponsored_payment",
    ready: true,
    args: { paymentId },
    cli: `flop tx agentWallet revokeSponsoredPayment ${paymentId}`,
    note: NOTE.wallet,
  };
}

export function draftFlopDeactivateWallet() {
  return {
    kind: "agentWallet.deactivate_wallet",
    ready: true,
    args: {},
    cli: "flop tx agentWallet deactivateWallet",
    note: NOTE.wallet,
  };
}

export function draftErc20ApproveZero({ token, spender, chainId }) {
  return {
    kind: "erc20.approve",
    ready: true,
    args: { token, spender, amount: "0", chainId },
    calldata: {
      to: token,
      data: encodeApprove(spender, 0n),
      value: "0x0",
      chainId,
    },
    note: NOTE.approve0,
  };
}

export function draftSetApprovalForAll({ token, spender, chainId }) {
  return {
    kind: "erc721.setApprovalForAll",
    ready: true,
    args: { token, spender, approved: false, chainId },
    calldata: {
      to: token,
      data: encodeSetApprovalForAll(spender, false),
      value: "0x0",
      chainId,
    },
    note: NOTE.approvalForAll,
  };
}

export function draftPermit2Zero({ token, spender, permit2 = PERMIT2, chainId }) {
  // approve(token, spender, 0, 0) — amount and expiration both zero
  return {
    kind: "permit2.approve",
    ready: true,
    args: { permit2, token, spender, amount: "0", expiration: 0, chainId },
    calldata: {
      to: permit2,
      data: encodePermit2Approve(token, spender, 0n, 0),
      value: "0x0",
      chainId,
    },
    note: NOTE.permit2,
  };
}

export function draftUninstallModule({ account, moduleTypeId, module, deInitData = "0x", chainId }) {
  return {
    kind: "erc7579.uninstallModule",
    ready: true,
    args: { account, moduleTypeId, module, deInitData, chainId },
    calldata: {
      to: account,
      data: encodeUninstallModule(moduleTypeId, module, deInitData),
      value: "0x0",
      chainId,
    },
    note: NOTE.module,
  };
}

export function draftSpendPermissionRevoke({ manager, permission, chainId }) {
  return {
    kind: "spendPermission.revoke",
    ready: true,
    args: { manager, permission, chainId },
    calldata: {
      to: manager,
      data: encodeSpendPermissionRevoke(permission),
      value: "0x0",
      chainId,
    },
    note: NOTE.spendperm,
  };
}

// --- minimal ABI encoding (no viem / ethers, so we never pull in a wallet client) ---

export function padAddr(address) {
  const hex = String(address).replace(/^0x/i, "").toLowerCase().padStart(64, "0");
  if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error("bad address");
  return hex;
}

export function padUint(n, bytes = 32) {
  const hex = toBigInt(n).toString(16).padStart(bytes * 2, "0");
  if (hex.length > bytes * 2) throw new Error("uint overflow");
  return hex;
}

function toBigInt(n) {
  if (typeof n === "bigint") return n;
  if (typeof n === "number") return BigInt(n);
  const s = String(n).replace(/,/g, "");
  return s.startsWith("0x") || s.startsWith("0X") ? BigInt(s) : BigInt(s);
}

export function encodeApprove(spender, amount) {
  // approve(address,uint256) 0x095ea7b3
  return "0x095ea7b3" + padAddr(spender) + padUint(amount);
}

export function encodeSetApprovalForAll(spender, approved) {
  // setApprovalForAll(address,bool) 0xa22cb465
  return "0xa22cb465" + padAddr(spender) + padUint(approved ? 1n : 0n);
}

export function encodePermit2Approve(token, spender, amount, expiration) {
  // approve(address token, address spender, uint160 amount, uint48 expiration) 0x87517c45
  return "0x87517c45" + padAddr(token) + padAddr(spender) + padUint(amount) + padUint(expiration);
}

export function encodeUninstallModule(moduleTypeId, module, deInitData = "0x") {
  // uninstallModule(uint256,address,bytes) 0x8a91b0e3 — standard ERC-7579 selector
  const data = String(deInitData).replace(/^0x/i, "");
  if (data.length % 2) throw new Error("odd hex");
  const head = padUint(moduleTypeId) + padAddr(module) + padUint(96n); // offset of bytes
  const tail = padUint(data.length / 2) + data + "0".repeat((64 - (data.length % 64)) % 64);
  return "0xa71763a8" + head + tail;
}

export function encodeSpendPermissionRevoke(permission) {
  // revoke((address,address,address,uint160,uint48,uint48,uint48,uint256,bytes)) 0x78792f76
  const extra = String(permission.extraData ?? "0x").replace(/^0x/i, "");
  if (extra.length % 2) throw new Error("odd hex");
  const head =
    padUint(32n) + // offset of the tuple (single argument)
    padAddr(permission.account) +
    padAddr(permission.spender) +
    padAddr(permission.token) +
    padUint(permission.allowance) +
    padUint(permission.period) +
    padUint(permission.start) +
    padUint(permission.end) +
    padUint(permission.salt) +
    padUint(9 * 32); // offset of extraData inside the tuple
  const tail = padUint(extra.length / 2) + extra + "0".repeat((64 - (extra.length % 64)) % 64);
  return "0x78792f76" + head + tail;
}

export function assertNoSignerImports(sourceText) {
  const banned = [
    /Keyring/,
    /signAndSend/,
    /decodePkcs8/,
    /eth_sendTransaction/,
    /signTransaction/,
    /walletClient/,
    /privateKeyToAccount/,
    /fromSeed/,
    /addFromMnemonic/,
    /readFileSync\([^)]*keystore/i,
  ];
  return banned.filter((rx) => rx.test(sourceText)).map((rx) => String(rx));
}
