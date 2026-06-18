export const SEPOLIA_CHAIN_ID = 11155111;

export const CONTRACTS = {
  router: import.meta.env.VITE_ROUTER_ADDRESS ?? "",
  tokenA: import.meta.env.VITE_TOKEN_A_ADDRESS ?? "",
  tokenB: import.meta.env.VITE_TOKEN_B_ADDRESS ?? ""
};

export const TOKEN_LIST = [
  { symbol: "TKA", address: CONTRACTS.tokenA },
  { symbol: "TKB", address: CONTRACTS.tokenB }
];

export const walletConnectProjectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID ?? "";
