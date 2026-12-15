// core.ts 純邏輯的離線測試：不連 RPC、不送交易、不讀錢包。
// 市場和部位都是手寫的假資料，數字只用來驗算式，不代表任何真實行情。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Address } from "viem";

// core.ts 載入時會讀 bot/.env 和環境變數組出 CFG；這裡先把測試會用到的值釘住，
// 這樣不管跑測試的機器上有沒有自己的 bot/.env，結果都一樣（已經在環境變數裡的不會被 .env 蓋掉）
Object.assign(process.env, {
  BOT_LANG: "en",
  OPEN_PREMIUM_BPS: "300",
  TARGET_HF: "1.3",
  EMERGENCY_HF: "1.1",
  EMERGENCY_TARGET_HF: "1.3",
  MIN_POOL_WETH: "5",
  ACTION_FAIL_ALERT: "5",
});

const core = await import("../core.ts");
const { CFG, checkConfig, emergencyBuyback, errMsg, findings, fmtHf, frozen, gasFloor, livePools, pct, stableFor } = core;
type Market = import("../core.ts").Market;
type Position = import("../core.ts").Position;
type Quote = import("../core.ts").Quote;
type Ctx = import("../core.ts").Ctx;

const WAD = 10n ** 18n;
const USD = 10n ** 8n; // Aave base currency 是 8 位小數
const USDC = "0x00000000000000000000000000000000000000a1" as Address;
const USDT = "0x00000000000000000000000000000000000000a2" as Address;
const ctx = { chain: { key: "mainnet", name: "Ethereum" } } as unknown as Ctx;

const quote = (premiumBps: bigint, poolWeth = 100n * WAD, stable = USDC): Quote => ({
  address: "0x00000000000000000000000000000000000000b1",
  kind: "uni",
  name: "USDC 0.05%",
  fee: 500,
  stable,
  stableName: "USDC",
  stableDecimals: 6,
  wethIsToken0: false,
  premiumBps,
  poolWeth,
});

const market = (over: Partial<Market> = {}): Market => ({
  block: 1n,
  wethPrice: 2000n * USD,
  wethFrozen: false,
  wethLiquidity: 1000n * WAD,
  wethBorrowable: 1000n * WAD,
  stableOk: new Map([[USDC, true]]),
  stableRoom: new Map([[USDC, 10n ** 30n]]),
  stablePrice: new Map([
    [USDC, USD],
    [USDT, USD],
  ]),
  quotes: [quote(0n)],
  ...over,
});

const position = (over: Partial<Position> = {}): Position => ({
  debt: 10n * WAD,
  hf: (13n * WAD) / 10n,
  collateral: new Map([[USDC, 30_000n * 10n ** 6n]]),
  collateralBase: 30_000n * USD,
  debtBase: 20_000n * USD,
  lt: 7800n,
  ...over,
});

const codes = (...args: Parameters<typeof findings>) => findings(...args).map((f) => f.code);

test("pct、fmtHf、frozen、gasFloor 的格式和邊界", () => {
  assert.equal(pct(300n), "+3.00%");
  assert.equal(pct(0n), "+0.00%");
  assert.equal(pct(-25n), "-0.25%");
  assert.equal(fmtHf((13n * WAD) / 10n), "1.300");
  assert.equal(fmtHf(2n ** 256n - 1n), "∞"); // 沒有債的時候 Aave 回傳 uint256 最大值
  assert.equal(frozen(1n << 57n), true);
  assert.equal(frozen((1n << 56n) | (1n << 58n)), false);
  assert.equal(gasFloor("mainnet"), 2n * 10n ** 16n);
  assert.equal(gasFloor("base"), 2n * 10n ** 15n);
});

test("stableFor：照預言機價換算，位數跟著穩定幣走", () => {
  const m = market();
  assert.equal(stableFor(m, USDC, 6, WAD, 10_000n), 2000n * 10n ** 6n);
  assert.equal(stableFor(m, USDC, 6, WAD, 10_300n), 2060n * 10n ** 6n); // 加 3% 溢價
  assert.equal(stableFor(m, USDC, 18, WAD / 2n, 10_000n), 1000n * WAD); // 18 位小數的穩定幣
  // 穩定幣脫鉤到 0.98：同樣的 WETH 要換到比較多顆
  const depeg = market({ stablePrice: new Map([[USDC, (98n * USD) / 100n]]) });
  assert.equal(stableFor(depeg, USDC, 6, WAD, 10_000n), (2000n * 10n ** 6n * 100n) / 98n);
});

test("emergencyBuyback：買回這麼多之後健康因子回到目標以上", () => {
  // 抵押 20,000、債 10 WETH @ 2000 → HF = 20000 × 0.78 ÷ 20000 = 0.78... 太低，改成抵押 27,000：HF = 1.053
  const p = position({ collateralBase: 27_000n * USD, debtBase: 20_000n * USD, debt: 10n * WAD });
  const price = 2000n * USD;
  const target = (13n * WAD) / 10n;
  const w = emergencyBuyback(p, price, 1000n, target);
  assert.ok(w > 0n && w < p.debt, `買回量要在 0 和全部債之間，得到 ${w}`);
  // 照函式註解的算式驗算：每顆付 Pb，抵押少 W·Pb、債少 W·Po
  const pb = (price * 11_000n * 1_000_000n) / (10_000n * 997_000n);
  const collAfter = p.collateralBase * WAD - w * pb;
  const debtAfter = p.debtBase * WAD - w * price;
  assert.ok(debtAfter > 0n);
  const hfAfter = (collAfter * p.lt * WAD) / (debtAfter * 10_000n);
  assert.ok(hfAfter >= target, `買回後 HF ${hfAfter} 要 ≥ ${target}`);
  // 多買的 5% 不該讓 HF 超過目標太多（上限抓 1.5）
  assert.ok(hfAfter < (15n * WAD) / 10n);
});

test("emergencyBuyback：邊界回傳值", () => {
  const price = 2000n * USD;
  const target = (13n * WAD) / 10n;
  // 健康因子本來就夠：象徵性買 1 wei
  assert.equal(emergencyBuyback(position({ collateralBase: 40_000n * USD }), price, 1000n, target), 1n);
  // 用這個價格買回反而讓 HF 更低（目標 0.8 < 付出價 × 清算門檻）：回 0 = 全部平掉
  assert.equal(emergencyBuyback(position({ collateralBase: 20_000n * USD }), price, 1000n, (8n * WAD) / 10n), 0n);
  // 算出來要買的比債還多：回 0 = 全部平掉
  assert.equal(emergencyBuyback(position({ collateralBase: 20_500n * USD }), price, 1000n, target), 0n);
});

test("checkConfig：預設值能過，三種不合理的設定各自擋下", () => {
  const saved = { ...CFG };
  try {
    checkConfig();
    CFG.targetHf = (104n * WAD) / 100n;
    CFG.emergencyHf = WAD;
    assert.throws(checkConfig, /TARGET_HF must be at least 1\.05 \(now 1\.04\)/);
    Object.assign(CFG, saved);
    CFG.emergencyHf = CFG.targetHf;
    assert.throws(checkConfig, /EMERGENCY_HF must be lower than TARGET_HF/);
    Object.assign(CFG, saved);
    CFG.emergencyTargetHf = CFG.emergencyHf;
    assert.throws(checkConfig, /EMERGENCY_TARGET_HF must be higher than EMERGENCY_HF/);
  } finally {
    Object.assign(CFG, saved);
  }
  checkConfig();
});

test("livePools：WETH 太少的死池不算", () => {
  const m = market({ quotes: [quote(900n, 1n * WAD), quote(100n, 50n * WAD)] });
  assert.deepEqual(livePools(m).map((q) => q.premiumBps), [100n]);
});

test("findings：沒事的時候是空的", () => {
  assert.deepEqual(findings(ctx, market(), undefined, true), []);
  assert.deepEqual(findings(ctx, market(), undefined, false), []); // 沒機會也沒部位，機器人沒跑不用吵
});

test("findings：溢價到門檻才報，報了之後要掉到門檻 − 1% 才收", () => {
  assert.deepEqual(codes(ctx, market({ quotes: [quote(299n)] }), undefined, true), []);
  assert.deepEqual(codes(ctx, market({ quotes: [quote(300n)] }), undefined, true), ["premium_open:mainnet"]);
  // 上一輪已經在報：250 還算，199 才結束
  assert.deepEqual(codes(ctx, market({ quotes: [quote(250n)] }), undefined, true, true), ["premium_open:mainnet"]);
  assert.deepEqual(codes(ctx, market({ quotes: [quote(199n)] }), undefined, true, true), []);
  // 死池的高溢價不算，看活池
  assert.deepEqual(codes(ctx, market({ quotes: [quote(900n, WAD), quote(100n)] }), undefined, true), []);
  const [f] = findings(ctx, market({ quotes: [quote(450n)] }), undefined, true);
  assert.equal(f.level, "warning");
  assert.match(f.message, /Ethereum Uniswap USDC 0\.05%: ETH is \+4\.50% above the Aave oracle$/);
});

test("findings：Aave 凍結或穩定幣不能當抵押時，溢價訊息會註明借不到", () => {
  const frozenWeth = findings(ctx, market({ quotes: [quote(400n)], wethFrozen: true }), undefined, true);
  assert.deepEqual(frozenWeth.map((f) => f.code), ["premium_open:mainnet", "aave_frozen:mainnet"]);
  assert.match(frozenWeth[0].message, /but Aave is frozen, can't borrow/);
  assert.match(frozenWeth[1].message, /WETH is frozen/);
  const ltvZero = findings(ctx, market({ stableOk: new Map([[USDC, false]]) }), undefined, true);
  assert.deepEqual(ltvZero.map((f) => f.code), ["aave_frozen:mainnet"]);
  assert.match(ltvZero[0].message, /LTV 0/);
});

test("findings：有部位時的清算風險、機器人沒跑、持倉資訊", () => {
  const safe = codes(ctx, market(), position(), true);
  assert.deepEqual(safe, ["position_open:mainnet"]);
  const risky = findings(ctx, market(), position({ hf: (105n * WAD) / 100n }), false);
  assert.deepEqual(risky.map((f) => `${f.level} ${f.code}`), ["critical hf_low:mainnet", "warning bot_not_running:mainnet", "info position_open:mainnet"]);
  assert.match(risky[0].message, /health factor 1\.050, below 1\.1, liquidation risk/);
  assert.match(risky[2].message, /debt 10\.000 WETH, health factor 1\.050/);
  // 有機會但機器人沒跑也要提醒
  assert.deepEqual(codes(ctx, market({ quotes: [quote(350n)] }), undefined, false), ["premium_open:mainnet", "bot_not_running:mainnet"]);
  // 債是 0 的部位不算持倉
  assert.deepEqual(codes(ctx, market(), position({ debt: 0n, hf: 2n ** 256n - 1n }), false), []);
});

test("findings：連續失敗和 gas 不足", () => {
  assert.deepEqual(codes(ctx, market(), undefined, true, false, { actionFailures: 4, gasLow: false }), []);
  assert.deepEqual(codes(ctx, market(), undefined, true, false, { actionFailures: 5, gasLow: true }), ["action_failing:mainnet", "gas_low:mainnet"]);
  for (const f of findings(ctx, market(), undefined, true, false, { actionFailures: 5, gasLow: true })) {
    assert.equal(f.kind, "condition");
    assert.equal(f.level, "warning");
  }
});

test("errMsg：接上合約自訂錯誤的名字", () => {
  assert.equal(errMsg(new Error("first line\nsecond line")), "first line");
  assert.equal(errMsg({ shortMessage: "The contract function reverted.", message: "long" }), "The contract function reverted.");
  const nested = { shortMessage: "Execution reverted.", cause: { cause: { data: { errorName: "HealthFactorTooLow" } } } };
  assert.equal(errMsg(nested), "Execution reverted. (HealthFactorTooLow)");
});
