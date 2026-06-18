import { useMemo, useState } from "react";
import { BrowserProvider, Contract, JsonRpcSigner, formatUnits, parseUnits } from "ethers";
import EthereumProvider from "@walletconnect/ethereum-provider";
import { erc20Abi, factoryAbi, pairAbi, routerAbi } from "./abi";
import { CONTRACTS, SEPOLIA_CHAIN_ID, TOKEN_LIST, walletConnectProjectId } from "./config";
import "./App.css";

type Tab = "swap" | "pool" | "assets";
type TxRow = { hash: string; action: string; status: "pending" | "confirmed" | "failed"; time: string };

type WalletState = {
  provider?: BrowserProvider;
  signer?: JsonRpcSigner;
  address?: string;
};

const defaultSwap = { amountIn: "", amountOutMin: "0", slippage: "1" };
const defaultPool = { amountA: "", amountB: "", lpAmount: "", amountAMin: "0", amountBMin: "0" };

function App() {
  const [wallet, setWallet] = useState<WalletState>({});
  const [activeTab, setActiveTab] = useState<Tab>("swap");
  const [swapForm, setSwapForm] = useState(defaultSwap);
  const [poolForm, setPoolForm] = useState(defaultPool);
  const [history, setHistory] = useState<TxRow[]>([]);
  const [status, setStatus] = useState("請先連接錢包，並確認已切到 Sepolia。");
  const [balances, setBalances] = useState({ tokenA: "0", tokenB: "0", lp: "0" });

  const hasConfig = useMemo(
    () => Boolean(CONTRACTS.router && CONTRACTS.tokenA && CONTRACTS.tokenB),
    []
  );

  const connectMetaMask = async () => {
    if (!window.ethereum) {
      setStatus("找不到 MetaMask。請安裝 MetaMask 或改用 WalletConnect。");
      return;
    }

    const provider = new BrowserProvider(window.ethereum);
    await provider.send("eth_requestAccounts", []);
    await provider.send("wallet_switchEthereumChain", [{ chainId: `0x${SEPOLIA_CHAIN_ID.toString(16)}` }]);

    const signer = await provider.getSigner();
    const address = await signer.getAddress();
    setWallet({ provider, signer, address });
    setStatus("MetaMask 已連接。");
  };

  const connectWalletConnect = async () => {
    if (!walletConnectProjectId) {
      setStatus("請在 web/.env 設定 VITE_WALLETCONNECT_PROJECT_ID。");
      return;
    }

    const wcProvider = await EthereumProvider.init({
      projectId: walletConnectProjectId,
      chains: [SEPOLIA_CHAIN_ID],
      showQrModal: true
    });

    await wcProvider.connect();
    const provider = new BrowserProvider(wcProvider);
    const signer = await provider.getSigner();
    const address = await signer.getAddress();
    setWallet({ provider, signer, address });
    setStatus("WalletConnect 已連接。");
  };

  const addHistory = (entry: TxRow) => setHistory((prev) => [entry, ...prev].slice(0, 12));

  const waitTx = async (hash: string, action: string) => {
    addHistory({ hash, action, status: "pending", time: new Date().toLocaleString() });
    try {
      const receipt = await wallet.provider?.waitForTransaction(hash);
      setHistory((prev) =>
        prev.map((tx) =>
          tx.hash === hash ? { ...tx, status: receipt?.status === 1 ? "confirmed" : "failed" } : tx
        )
      );
    } catch {
      setHistory((prev) => prev.map((tx) => (tx.hash === hash ? { ...tx, status: "failed" } : tx)));
    }
  };

  const ensureReady = () => {
    if (!wallet.signer || !wallet.address || !hasConfig) {
      setStatus("請先完成錢包連接，並設定 Router / Token 合約地址。");
      return false;
    }
    return true;
  };

  const refreshBalances = async () => {
    if (!ensureReady()) return;

    const signer = wallet.signer as JsonRpcSigner;
    const owner = wallet.address as string;
    const tokenA = new Contract(CONTRACTS.tokenA, erc20Abi, signer);
    const tokenB = new Contract(CONTRACTS.tokenB, erc20Abi, signer);
    const router = new Contract(CONTRACTS.router, routerAbi, signer);
    const factoryAddress: string = await router.factory();
    const factory = new Contract(factoryAddress, factoryAbi, signer);
    const pairAddress: string = await factory.getPair(CONTRACTS.tokenA, CONTRACTS.tokenB);

    const [tokenABalance, tokenBBalance, decimalsA, decimalsB] = await Promise.all([
      tokenA.balanceOf(owner),
      tokenB.balanceOf(owner),
      tokenA.decimals(),
      tokenB.decimals()
    ]);

    let lpBalance = 0n;
    if (pairAddress && pairAddress !== "0x0000000000000000000000000000000000000000") {
      const pair = new Contract(pairAddress, pairAbi, signer);
      lpBalance = await pair.balanceOf(owner);
    }

    setBalances({
      tokenA: formatUnits(tokenABalance, decimalsA),
      tokenB: formatUnits(tokenBBalance, decimalsB),
      lp: formatUnits(lpBalance, 18)
    });
  };

  const approveToken = async (tokenAddress: string, amount: string) => {
    if (!wallet.signer) return;
    const token = new Contract(tokenAddress, erc20Abi, wallet.signer);
    const tx = await token.approve(CONTRACTS.router, amount);
    await waitTx(tx.hash, `Approve ${tokenAddress.slice(0, 6)}...`);
  };

  const swap = async () => {
    if (!ensureReady()) return;
    if (!swapForm.amountIn) {
      setStatus("請輸入 Swap 數量。");
      return;
    }

    const signer = wallet.signer as JsonRpcSigner;
    const router = new Contract(CONTRACTS.router, routerAbi, signer);
    const amountIn = parseUnits(swapForm.amountIn, 18);

    await approveToken(CONTRACTS.tokenA, amountIn.toString());

    const tx = await router.swapExactTokensForTokens(
      amountIn,
      parseUnits(swapForm.amountOutMin || "0", 18),
      [CONTRACTS.tokenA, CONTRACTS.tokenB],
      wallet.address,
      Math.floor(Date.now() / 1000) + 60 * 10
    );

    setStatus("Swap 交易已送出。");
    await waitTx(tx.hash, "Swap TKA -> TKB");
    await refreshBalances();
  };

  const addLiquidity = async () => {
    if (!ensureReady()) return;
    if (!poolForm.amountA || !poolForm.amountB) {
      setStatus("請輸入加池數量。");
      return;
    }

    const signer = wallet.signer as JsonRpcSigner;
    const router = new Contract(CONTRACTS.router, routerAbi, signer);
    const amountA = parseUnits(poolForm.amountA, 18);
    const amountB = parseUnits(poolForm.amountB, 18);

    await approveToken(CONTRACTS.tokenA, amountA.toString());
    await approveToken(CONTRACTS.tokenB, amountB.toString());

    const tx = await router.addLiquidity(
      CONTRACTS.tokenA,
      CONTRACTS.tokenB,
      amountA,
      amountB,
      parseUnits(poolForm.amountAMin || "0", 18),
      parseUnits(poolForm.amountBMin || "0", 18),
      wallet.address,
      Math.floor(Date.now() / 1000) + 60 * 10
    );

    setStatus("Add Liquidity 交易已送出。");
    await waitTx(tx.hash, "Add Liquidity");
    await refreshBalances();
  };

  const removeLiquidity = async () => {
    if (!ensureReady()) return;
    if (!poolForm.lpAmount) {
      setStatus("請輸入要移除的 LP 數量。");
      return;
    }

    const signer = wallet.signer as JsonRpcSigner;
    const router = new Contract(CONTRACTS.router, routerAbi, signer);
    const factoryAddress: string = await router.factory();
    const factory = new Contract(factoryAddress, factoryAbi, signer);
    const pairAddress: string = await factory.getPair(CONTRACTS.tokenA, CONTRACTS.tokenB);

    const pair = new Contract(pairAddress, pairAbi, signer);
    const liquidity = parseUnits(poolForm.lpAmount, 18);
    const approveTx = await pair.approve(CONTRACTS.router, liquidity);
    await waitTx(approveTx.hash, "Approve LP");

    const tx = await router.removeLiquidity(
      CONTRACTS.tokenA,
      CONTRACTS.tokenB,
      liquidity,
      parseUnits(poolForm.amountAMin || "0", 18),
      parseUnits(poolForm.amountBMin || "0", 18),
      wallet.address,
      Math.floor(Date.now() / 1000) + 60 * 10
    );

    setStatus("Remove Liquidity 交易已送出。");
    await waitTx(tx.hash, "Remove Liquidity");
    await refreshBalances();
  };

  return (
    <main className="app-shell">
      <header>
        <h1>Monday Swap (Sepolia MVP)</h1>
        <p>單一路由 Swap + 流動性池 + 交易狀態追蹤</p>
        <div className="wallet-row">
          <button onClick={connectMetaMask}>Connect MetaMask</button>
          <button onClick={connectWalletConnect}>Connect WalletConnect</button>
          <button onClick={refreshBalances}>Refresh Assets</button>
        </div>
        <small>{wallet.address ? `Connected: ${wallet.address}` : "未連接"}</small>
      </header>

      <section className="banner">
        <p>{status}</p>
      </section>

      <nav className="tabs">
        <button className={activeTab === "swap" ? "active" : ""} onClick={() => setActiveTab("swap")}>Swap</button>
        <button className={activeTab === "pool" ? "active" : ""} onClick={() => setActiveTab("pool")}>Pool</button>
        <button className={activeTab === "assets" ? "active" : ""} onClick={() => setActiveTab("assets")}>Assets</button>
      </nav>

      {activeTab === "swap" && (
        <section className="card">
          <h2>Swap</h2>
          <label>
            Input TKA
            <input value={swapForm.amountIn} onChange={(e) => setSwapForm((s) => ({ ...s, amountIn: e.target.value }))} />
          </label>
          <label>
            Min Output TKB
            <input value={swapForm.amountOutMin} onChange={(e) => setSwapForm((s) => ({ ...s, amountOutMin: e.target.value }))} />
          </label>
          <label>
            Slippage %
            <input value={swapForm.slippage} onChange={(e) => setSwapForm((s) => ({ ...s, slippage: e.target.value }))} />
          </label>
          <button onClick={swap}>Confirm Swap</button>
        </section>
      )}

      {activeTab === "pool" && (
        <section className="card">
          <h2>Pool</h2>
          <label>
            Add TKA
            <input value={poolForm.amountA} onChange={(e) => setPoolForm((s) => ({ ...s, amountA: e.target.value }))} />
          </label>
          <label>
            Add TKB
            <input value={poolForm.amountB} onChange={(e) => setPoolForm((s) => ({ ...s, amountB: e.target.value }))} />
          </label>
          <label>
            Min TKA
            <input value={poolForm.amountAMin} onChange={(e) => setPoolForm((s) => ({ ...s, amountAMin: e.target.value }))} />
          </label>
          <label>
            Min TKB
            <input value={poolForm.amountBMin} onChange={(e) => setPoolForm((s) => ({ ...s, amountBMin: e.target.value }))} />
          </label>
          <button onClick={addLiquidity}>Add Liquidity</button>

          <hr />
          <label>
            Remove LP
            <input value={poolForm.lpAmount} onChange={(e) => setPoolForm((s) => ({ ...s, lpAmount: e.target.value }))} />
          </label>
          <button onClick={removeLiquidity}>Remove Liquidity</button>
        </section>
      )}

      {activeTab === "assets" && (
        <section className="card">
          <h2>Assets</h2>
          <p>{TOKEN_LIST[0].symbol}: {Number(balances.tokenA).toFixed(4)}</p>
          <p>{TOKEN_LIST[1].symbol}: {Number(balances.tokenB).toFixed(4)}</p>
          <p>LP: {Number(balances.lp).toFixed(4)}</p>
          <h3>Sepolia Faucet</h3>
          <ul>
            <li><a href="https://sepoliafaucet.com/" target="_blank" rel="noreferrer">sepoliafaucet.com</a></li>
            <li><a href="https://faucet.quicknode.com/ethereum/sepolia" target="_blank" rel="noreferrer">QuickNode Faucet</a></li>
          </ul>
        </section>
      )}

      <section className="card">
        <h2>Recent Transactions</h2>
        {history.length === 0 ? <p>尚無交易。</p> : (
          <ul className="history-list">
            {history.map((tx) => (
              <li key={tx.hash}>
                <span>{tx.action}</span>
                <code>{tx.hash.slice(0, 10)}...</code>
                <strong>{tx.status}</strong>
                <small>{tx.time}</small>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

export default App;
