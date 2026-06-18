import { expect } from "chai";
import hre from "hardhat";

const { ethers } = hre;

describe("Dex MVP", function () {
  async function setupFixture() {
    const [owner, trader] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    const tokenA = await MockERC20.deploy("Token A", "TKA");
    const tokenB = await MockERC20.deploy("Token B", "TKB");

    const DexFactory = await ethers.getContractFactory("DexFactory");
    const factory = await DexFactory.deploy();

    const DexRouter = await ethers.getContractFactory("DexRouter");
    const router = await DexRouter.deploy(await factory.getAddress());

    const mintAmount = ethers.parseUnits("100000", 18);
    await tokenA.mint(owner.address, mintAmount);
    await tokenB.mint(owner.address, mintAmount);
    await tokenA.mint(trader.address, mintAmount);
    await tokenB.mint(trader.address, mintAmount);

    await tokenA.approve(await router.getAddress(), mintAmount);
    await tokenB.approve(await router.getAddress(), mintAmount);
    await tokenA.connect(trader).approve(await router.getAddress(), mintAmount);
    await tokenB.connect(trader).approve(await router.getAddress(), mintAmount);

    return { owner, trader, tokenA, tokenB, factory, router };
  }

  it("adds liquidity and creates pair", async function () {
    const { owner, tokenA, tokenB, factory, router } = await setupFixture();

    await router.addLiquidity(
      await tokenA.getAddress(),
      await tokenB.getAddress(),
      ethers.parseUnits("1000", 18),
      ethers.parseUnits("1000", 18),
      0,
      0,
      owner.address,
      BigInt(Math.floor(Date.now() / 1000) + 3600)
    );

    const pairAddress = await factory.getPair(await tokenA.getAddress(), await tokenB.getAddress());
    expect(pairAddress).to.not.equal(ethers.ZeroAddress);

    const pair = await ethers.getContractAt("DexPair", pairAddress);
    const balance = await pair.balanceOf(owner.address);
    expect(balance).to.be.gt(0n);
  });

  it("swaps token A for token B", async function () {
    const { owner, trader, tokenA, tokenB, factory, router } = await setupFixture();

    await router.addLiquidity(
      await tokenA.getAddress(),
      await tokenB.getAddress(),
      ethers.parseUnits("1000", 18),
      ethers.parseUnits("1000", 18),
      0,
      0,
      owner.address,
      BigInt(Math.floor(Date.now() / 1000) + 3600)
    );

    const before = await tokenB.balanceOf(trader.address);
    await router
      .connect(trader)
      .swapExactTokensForTokens(
        ethers.parseUnits("10", 18),
        0,
        [await tokenA.getAddress(), await tokenB.getAddress()],
        trader.address,
        BigInt(Math.floor(Date.now() / 1000) + 3600)
      );

    const after = await tokenB.balanceOf(trader.address);
    expect(after).to.be.gt(before);

    const pairAddress = await factory.getPair(await tokenA.getAddress(), await tokenB.getAddress());
    const pair = await ethers.getContractAt("DexPair", pairAddress);
    const reserves = await pair.getReserves();
    expect(reserves[0]).to.be.gt(0n);
    expect(reserves[1]).to.be.gt(0n);
  });

  it("removes liquidity", async function () {
    const { owner, tokenA, tokenB, factory, router } = await setupFixture();

    await router.addLiquidity(
      await tokenA.getAddress(),
      await tokenB.getAddress(),
      ethers.parseUnits("2000", 18),
      ethers.parseUnits("2000", 18),
      0,
      0,
      owner.address,
      BigInt(Math.floor(Date.now() / 1000) + 3600)
    );

    const pairAddress = await factory.getPair(await tokenA.getAddress(), await tokenB.getAddress());
    const pair = await ethers.getContractAt("DexPair", pairAddress);
    const lpBalance = await pair.balanceOf(owner.address);

    await pair.approve(await router.getAddress(), lpBalance);
    await router.removeLiquidity(
      await tokenA.getAddress(),
      await tokenB.getAddress(),
      lpBalance,
      0,
      0,
      owner.address,
      BigInt(Math.floor(Date.now() / 1000) + 3600)
    );

    expect(await pair.balanceOf(owner.address)).to.equal(0n);
  });

  it("reverts on expired transaction", async function () {
    const { owner, tokenA, tokenB, router } = await setupFixture();

    await expect(
      router.addLiquidity(
        await tokenA.getAddress(),
        await tokenB.getAddress(),
        ethers.parseUnits("100", 18),
        ethers.parseUnits("100", 18),
        0,
        0,
        owner.address,
        1
      )
    ).to.be.revertedWith("DexRouter: EXPIRED");
  });
});
