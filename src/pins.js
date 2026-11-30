// Chain pins and well-known addresses. Refuse a report if a live node does not match.

export const FLOP_TESTNET = {
  id: "flop-testnet",
  name: "FLOP testnet",
  rpc: "https://testnet.flop.network/",
  genesis: "0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800",
  ss58: 42,
  decimals: 18,
  symbol: "FLOP",
  explorer: "https://testnet.flopscan.io",
};

export const BASE = {
  id: "base",
  name: "Base",
  chainId: 8453,
  rpc: "https://mainnet.base.org",
  rpcFallbacks: ["https://base.gateway.tenderly.co", "https://base.publicnode.com"],
  blockscout: "https://base.blockscout.com",
  explorer: "https://basescan.org",
  symbol: "ETH",
};

export const ETHEREUM = {
  id: "ethereum",
  name: "Ethereum",
  chainId: 1,
  rpc: "https://ethereum-rpc.publicnode.com",
  rpcFallbacks: ["https://ethereum.publicnode.com", "https://cloudflare-eth.com"],
  blockscout: "https://eth.blockscout.com",
  explorer: "https://etherscan.io",
  symbol: "ETH",
};

/** Uniswap Permit2, same address on Ethereum, Base, and most EVM chains. */
export const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3";

/** Coinbase SpendPermissionManager on Base, from coinbase/spend-permissions. Confirm on-chain at build. */
export const SPEND_PERMISSION_MANAGER_BASE = "0xf85210B21cC50302F477BA56686d2019dC9b67Ad";

export const STALE_MS = 14 * 24 * 60 * 60 * 1000;
export const UINT256_MAX = (1n << 256n) - 1n;
export const UNLIMITED_FLOOR = 1n << 255n;
export const CHANNEL_TIMEOUT_GRACE_BLOCKS = 300;

export const APPROVAL_TOPIC =
  "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
export const APPROVAL_FOR_ALL_TOPIC =
  "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31";

// Permit2 Approval(address indexed owner, address indexed token, address indexed spender, uint160 amount, uint48 expiration)
export const PERMIT2_APPROVAL_TOPIC =
  "0xda9fa7c1b00402c17d0161b249b1ab8bbec047c5a52207b9c112deffd817036b";

// ERC-7579 ModuleInstalled(uint256 moduleTypeId, address module)
export const MODULE_INSTALLED_TOPIC =
  "0xd21d0b289f126c4b473ea641963e766833c2f13866e4ff480abd787c100ef123";
export const MODULE_UNINSTALLED_TOPIC =
  "0x341347516a9de374859dfda710fa4828b2d48cb57d4fbe4c1149612b8e02276e";

// SpendPermissionApproved(bytes32, SpendPermission) — SpendPermission is
// (address,address,address,uint160,uint48,uint48,uint48,uint256,bytes)
export const SPEND_PERMISSION_APPROVED_TOPIC =
  "0x40a18f36db551498d122b5bfe203819b4c710502e7401e2bd6d2ccc6d2ceb558";
export const SPEND_PERMISSION_REVOKED_TOPIC =
  "0xff59e520513907d7deffc74c82b5492b06b2988d7d03dacfd4995de47fe94c95";
export const SPEND_PERMISSION_REVOKE_SELECTOR = "0x78792f76";

/** Spenders we treat as "known" for the unverified-spender flag. Small, explicit list. */
export const KNOWN_SPENDERS = new Set(
  [
    PERMIT2,
    "0x000000000022d473030f116ddee9f6b43ac78ba3",
    // Uniswap Universal Router (Base / ETH common deployments — flagged unknown if a chain uses another)
    "0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad",
    "0x66a9893cc07d91d95644aedd05d03f95e1dba8af",
    SPEND_PERMISSION_MANAGER_BASE,
  ].map((a) => a.toLowerCase()),
);

export function chainById(id) {
  if (id === "flop-testnet" || id === "flop") return FLOP_TESTNET;
  if (id === "base") return BASE;
  if (id === "ethereum" || id === "eth") return ETHEREUM;
  return null;
}
