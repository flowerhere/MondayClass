# MondayClass - Uniswap-style MVP (Sepolia)

本專案提供一個可部署到測試鏈的 DEX MVP：

- 錢包連接：MetaMask / WalletConnect
- 單一路由 Swap（TKA ↔ TKB）
- 流動性池：新增 / 移除流動性
- 交易狀態與簡易歷史
- Sepolia Faucet 指引

## 專案結構

- `/contracts`：Hardhat 合約專案（Factory / Pair / Router / MockERC20）
- `/web`：Vite + React 前端

## 快速開始

```bash
npm install
```

### 1) 合約測試

```bash
npm run test -w contracts
```

### 2) 部署到 Sepolia

將根目錄 `.env.example` 內容拆分到 `contracts/.env`、`web/.env` 後：

```bash
npm run deploy:sepolia -w contracts
```

部署完成後，將 Router / Token 地址填入 `web/.env`：

- `VITE_ROUTER_ADDRESS`
- `VITE_TOKEN_A_ADDRESS`
- `VITE_TOKEN_B_ADDRESS`
- `VITE_WALLETCONNECT_PROJECT_ID`（可選，若要 WalletConnect 必填）

### 3) 啟動前端

```bash
npm run dev -w web
```

## 驗證流程

1. 連接 MetaMask 或 WalletConnect，確認網路為 Sepolia
2. 到 Faucet 取得測試 ETH
3. 使用部署時拿到的 TKA/TKB 做 Swap
4. 新增與移除流動性
5. 在 Assets 與 Recent Transactions 觀察狀態

## 安全控制（MVP）

- Router deadline 檢查（過期交易阻擋）
- 最低輸出 / 最低流動性（滑點保護）
- Pair 使用 reentrancy guard
