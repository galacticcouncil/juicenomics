import type { Params } from "./types";

export type Unit = "pct" | "bps" | "usd" | "x" | "days" | "hours" | "units" | "num" | "price" | "minutes" | "seconds";
export type Lever = "admin" | "ops" | "contract" | "market" | "model" | "state";
export type Group = "state" | "market" | "loop" | "vaults" | "pool" | "fees" | "improvements" | "flows" | "sim";

export interface ParamDef {
  path: string;
  code: string;
  group: Group;
  label: string;
  help: string;
  kind: "number" | "bool" | "enum";
  unit?: Unit;
  min?: number;
  max?: number;
  step?: number;
  log?: boolean;
  options?: { value: string; label: string }[];
  lever: Lever;
  scope: "both" | "mc";
  source?: string;
}

export const GROUPS: { key: Group; label: string }[] = [
  { key: "market", label: "Market conditions" },
  { key: "loop", label: "Leverage & loop" },
  { key: "vaults", label: "Vaults" },
  { key: "pool", label: "Pool 143 & PRIME arb" },
  { key: "fees", label: "Fees, discounts & limits" },
  { key: "improvements", label: "Improvements" },
  { key: "flows", label: "User flows" },
  { key: "sim", label: "Simulation" },
  { key: "state", label: "Starting state (chain)" },
];

const n = (d: Omit<ParamDef, "kind">): ParamDef => ({ kind: "number", ...d });
const b = (d: Omit<ParamDef, "kind">): ParamDef => ({ kind: "bool", ...d });
const e = (d: Omit<ParamDef, "kind">): ParamDef => ({ kind: "enum", ...d });

const vaultDefs = (k: "eth" | "btc", tag: string, c: string): ParamDef[] => [
  b({ path: `vaults.${k}.on`, code: `${tag}O`, group: "vaults", label: `${tag === "e" ? "jETH" : "jBTC"} vault on`, lever: "admin", scope: "both", help: k === "eth"
    ? "the jETH vault on GIGAETH, live on Lark 0. Lark 4 runs jBTC alone: there on adds a jETH vault sized like the 16 Oct Lark 4's (cap 25), with no debt yet, so it ramps in from the start"
    : "the jBTC vault on tBTC, live on Lark 4. Lark 0 runs jETH alone: there on adds a jBTC vault sized like Lark 4's (cap 3), with no debt yet, so it ramps in from the start" }),
  n({ path: `vaults.${k}.units`, code: `${tag}u`, group: "vaults", label: `${tag === "e" ? "jETH" : "jBTC"} deposits`, unit: "units", min: 0, max: k === "eth" ? 5000 : 200, step: k === "eth" ? 0.01 : 0.0001, log: true, lever: "market", scope: "both", help: `collateral held by the vault, in ${c}`, source: "CollateralVault.totalAssets" }),
  n({ path: `vaults.${k}.price`, code: `${tag}p`, group: "market", label: `${c} price`, unit: "usd", min: 10, max: k === "eth" ? 20000 : 300000, step: 1, log: true, lever: "market", scope: "both", help: "starting collateral price", source: "AaveOracle" }),
  n({ path: `vaults.${k}.vol`, code: `${tag}v`, group: "market", label: `${c} volatility`, unit: "pct", min: 0, max: 1.5, step: 0.005, lever: "market", scope: "both", help: "annualized volatility; drives how often the vault re-sizes its HOLLAR borrowing (rebalance churn)", source: "mainnet oracle, 1y" }),
  n({ path: `vaults.${k}.drift`, code: `${tag}d`, group: "market", label: `${c} drift`, unit: "pct", min: -1, max: 2, step: 0.01, lever: "market", scope: "both", help: "expected annual price drift (μ)" }),
  n({ path: `vaults.${k}.inKindYield`, code: `${tag}y`, group: "market", label: `${c} own yield`, unit: "pct", min: 0, max: 0.1, step: 0.001, lever: "market", scope: "both", help: "yield the collateral earns by itself (GIGAETH vs ETH ~1.5%), on top of Juicer" }),
  n({ path: `vaults.${k}.maxLtv`, code: `${tag}m`, group: "vaults", label: `${c} max LTV`, unit: "pct", min: 0.3, max: 0.9, step: 0.01, lever: "admin", scope: "both", help: "Aave max LTV of the collateral reserve; headroom exits stop at it (less the gap). The band below is set in LTVs here; on chain its gaps follow max LTV", source: "Aave reserve config" }),
  n({ path: `vaults.${k}.bandLo`, code: `${tag}l`, group: "vaults", label: `${tag === "e" ? "jETH" : "jBTC"} relever below`, unit: "pct", min: 0.2, max: 0.9, step: 0.005, lever: "admin", scope: "both", help: "LTV below which the vault borrows more (price rose); SubLoop.setRebalanceBand's relever gap under the target, 1000 bps on both Larks", source: "SubLoop.rebalanceBand" }),
  n({ path: `vaults.${k}.bandTarget`, code: `${tag}t`, group: "vaults", label: `${tag === "e" ? "jETH" : "jBTC"} target LTV`, unit: "pct", min: 0.2, max: 0.9, step: 0.005, lever: "admin", scope: "both", help: "LTV the vault re-sizes to; SubLoop.setRebalanceBand's target gap under max LTV, 500 bps on both Larks", source: "SubLoop.rebalanceBand" }),
  n({ path: `vaults.${k}.bandHi`, code: `${tag}h`, group: "vaults", label: `${tag === "e" ? "jETH" : "jBTC"} delever above`, unit: "pct", min: 0.3, max: 0.95, step: 0.005, lever: "admin", scope: "both", help: "LTV above which the vault repays (price fell); SubLoop.setRebalanceBand's delever gap over the target, 800 bps on both Larks, kept under the liquidation threshold", source: "SubLoop.rebalanceBand" }),
  b({ path: `vaults.${k}.capOn`, code: `${tag}cO`, group: "vaults", label: `${tag === "e" ? "jETH" : "jBTC"} TVL cap on`, lever: "admin", scope: "mc", help: "deposits revert above the cap" }),
  n({ path: `vaults.${k}.tvlCap`, code: `${tag}c`, group: "vaults", label: `${tag === "e" ? "jETH" : "jBTC"} TVL cap`, unit: "units", min: 0, max: k === "eth" ? 100000 : 5000, step: k === "eth" ? 1 : 0.1, log: true, lever: "admin", scope: "mc", help: "vault tvlCap in collateral units", source: "CollateralVault.tvlCap" }),
  n({ path: `vaults.${k}.inflowUsd`, code: `${tag}i`, group: "flows", label: `${tag === "e" ? "jETH" : "jBTC"} new deposits / yr`, unit: "usd", min: 0, max: 100_000_000, step: 1000, log: true, lever: "market", scope: "both", help: "USD of new deposits per year" }),
  n({ path: `vaults.${k}.outflowRate`, code: `${tag}o`, group: "flows", label: `${tag === "e" ? "jETH" : "jBTC"} withdrawals / yr`, unit: "pct", min: 0, max: 3, step: 0.01, lever: "market", scope: "both", help: "share of TVL withdrawn per year" }),
];

export const PARAMS: ParamDef[] = [
  // market
  n({ path: "market.primeYield", code: "py", group: "market", label: "PRIME yield", unit: "pct", min: -0.05, max: 0.2, step: 0.0005, lever: "market", scope: "both", help: "aPRIME's yield per year: PRIME's own (the 30-day mean of the Kamino feed the Hydration UI shows, or last week's oracle drift without it) plus the money market's supply rate; Lark 4 keeps 5.93% (oracle drift, 28 Sep → 20 Oct)", source: "Kamino PRIME feed + PRIME reserve" }),
  n({ path: "market.hollarRate", code: "hr", group: "market", label: "HOLLAR borrow rate", unit: "pct", min: 0, max: 0.2, step: 0.0005, lever: "admin", scope: "both", help: "variable HOLLAR borrow APR; paid to the protocol (HOLLAR has no suppliers)", source: "Aave reserve" }),
  n({ path: "market.hollarMark", code: "hm", group: "market", label: "HOLLAR market price", unit: "price", min: 0.95, max: 1.01, step: 0.0001, lever: "market", scope: "both", help: "HOLLAR's traded price vs USDT; used for the market-marked hole" }),
  n({ path: "market.primePrice", code: "pp", group: "market", label: "PRIME price", unit: "price", min: 0.5, max: 2, step: 0.0001, lever: "market", scope: "both", help: "PRIME oracle price at start", source: "AaveOracle" }),
  n({ path: "market.corr", code: "co", group: "market", label: "BTC/ETH correlation", unit: "num", min: -1, max: 1, step: 0.05, lever: "market", scope: "mc", help: "correlation of the collateral price paths (0.87 over the last year of daily oracle prices)" }),
  e({ path: "market.pathModel", code: "pm", group: "market", label: "Price paths", options: [{ value: "gbm", label: "random (GBM)" }, { value: "historical", label: "last year replay" }, { value: "bootstrap", label: "bootstrap of last year" }], lever: "model", scope: "mc", help: "how collateral price paths are generated" }),
  e({ path: "market.stress", code: "st", group: "market", label: "Stress overlay", options: [{ value: "none", label: "none" }, { value: "v20", label: "−20% then +20%" }, { value: "crash30", label: "−30% in 48 h" }, { value: "bleed", label: "slow bleed −40%" }, { value: "oracleStep", label: "PRIME oracle −1% step" }, { value: "negCarry", label: "PRIME yield < HOLLAR rate" }], lever: "model", scope: "mc", help: "deterministic shock applied on top of the paths" }),
  n({ path: "market.stressDay", code: "sT", group: "market", label: "Stress starts on day", unit: "days", min: 0, max: 720, step: 1, lever: "model", scope: "mc", help: "when the shock begins; a crash while the entry hole is still open hits much harder than one after it closes" }),
  b({ path: "market.jumps", code: "ju", group: "market", label: "Price jumps", lever: "model", scope: "mc", help: "add occasional ±8% jumps" }),
  n({ path: "market.hollarHeadroomUsd", code: "hH", group: "market", label: "HOLLAR mint headroom", unit: "usd", min: 0, max: 100_000_000, step: 1000, log: true, lever: "admin", scope: "both", help: "HOLLAR the money market's facilitator bucket can still mint (capacity − level); every $1 deposited borrows ≈ L·ℓ HOLLAR, all of it sold for PRIME", source: "HOLLAR getFacilitatorBucket, mainnet" }),
  n({ path: "market.monitorMinutes", code: "mo", group: "market", label: "Rebalance monitoring", unit: "minutes", min: 1, max: 1440, step: 1, log: true, lever: "ops", scope: "both", help: "how often price moves are seen by the rebalance check (oracle updates and keeper cadence)" }),
  // loop
  e({ path: "loop.mode", code: "lm", group: "loop", label: "Leverage set by", options: [{ value: "hf", label: "target health factor" }, { value: "lev", label: "leverage directly" }], lever: "admin", scope: "both", help: "SubLoop.setParams(targetHf, …); direct leverage is converted to the matching HF" }),
  n({ path: "loop.targetHf", code: "hf", group: "loop", label: "Target HF", unit: "num", min: 0.9, max: 3, step: 0.005, lever: "admin", scope: "both", help: "SubLoop.targetHf; leverage = 1 / (1 − LT / HF)", source: "SubLoop.targetHf" }),
  n({ path: "loop.leverage", code: "lv", group: "loop", label: "Leverage", unit: "x", min: 1, max: 9, step: 0.05, lever: "admin", scope: "both", help: "loop leverage (PRIME held per HOLLAR of principal)" }),
  n({ path: "loop.hfLag", code: "hl", group: "loop", label: "HF lag", unit: "num", min: 0, max: 0.05, step: 0.001, lever: "model", scope: "both", help: "how far the live HF sits above target (measured 1.054 vs 1.05)" }),
  n({ path: "loop.primeLt", code: "lt", group: "loop", label: "PRIME liquidation threshold", unit: "pct", min: 0.5, max: 0.95, step: 0.01, lever: "admin", scope: "both", help: "aPRIME LT in the money market", source: "Aave reserve config" }),
  n({ path: "loop.tranche", code: "tr", group: "loop", label: "Entry tranche", unit: "usd", min: 100, max: 100_000, step: 100, log: true, lever: "admin", scope: "both", help: "HOLLAR per entry order (deployTranche)", source: "SubLoop.deployTranche" }),
  n({ path: "loop.solverBps", code: "sv", group: "loop", label: "Solver cut", unit: "bps", min: 0, max: 10, step: 0.1, lever: "ops", scope: "both", help: "ICE solver haircut per intent" }),
  n({ path: "loop.laneCapBps", code: "lc", group: "loop", label: "Entry lane cap", unit: "bps", min: 1, max: 200, step: 1, lever: "admin", scope: "both", help: "contract's maximum shortfall vs oracle; keepers can enforce a tighter entry limit", source: "ExecutionController.maxShortfallBps" }),
  n({ path: "loop.budgetCap", code: "bC", group: "loop", label: "Entry budget", unit: "usd", min: 1000, max: 10_000_000, step: 1000, log: true, lever: "admin", scope: "mc", help: "ExecutionController budget cap (refills at the rate below)", source: "ExecutionController.budgets" }),
  n({ path: "loop.budgetRefillPerSec", code: "br", group: "loop", label: "Budget refill / s", unit: "usd", min: 1, max: 10000, step: 1, log: true, lever: "admin", scope: "mc", help: "HOLLAR of entry budget per second (50 on Lark 4, 10 on Lark 0)", source: "ExecutionController.budgets" }),
  b({ path: "loop.entryRateOn", code: "erO", group: "loop", label: "Limit entry throughput", lever: "model", scope: "mc", help: "cap simulated entries at an observed or chosen rate, in addition to budget, pacing and price checks; exits and safety repayments keep their own limits" }),
  n({ path: "loop.entryRatePerHour", code: "erH", group: "loop", label: "Entry rate · HOLLAR/h", unit: "num", min: 0, max: 10_000_000, step: 0.01, log: true, lever: "model", scope: "mc", help: "maximum HOLLAR traded into PRIME per simulated hour; 0 stops entries. Dashboard links carry the selected window's settled-entry rate. Applies only when throughput limiting is on" }),
  n({ path: "loop.paceSec", code: "lP", group: "loop", label: "Lane pacing", unit: "seconds", min: 0, max: 3600, step: 1, lever: "admin", scope: "mc", help: "seconds a full tranche closes its lane for (ExecutionController pacing): both Larks trade 2,500 a minute each way; 0 = unpaced", source: "ExecutionController.configurePacing" }),
  // pool & arb
  n({ path: "pool.feeBps", code: "pf", group: "pool", label: "Pool 143 fee", unit: "bps", min: 0, max: 30, step: 0.5, lever: "admin", scope: "both", help: "the loaded deployment's pool fee; the treasury is ~100% LP, so the fee comes back to it", source: "stableswap.pools(143)" }),
  n({ path: "pool.amp", code: "pa", group: "pool", label: "Pool amplification", unit: "num", min: 1, max: 2000, step: 1, log: true, lever: "admin", scope: "both", help: "stableswap amplification" }),
  n({ path: "pool.prime", code: "pr", group: "pool", label: "Pool PRIME", unit: "units", min: 1000, max: 50_000_000, step: 1000, log: true, lever: "market", scope: "both", help: "PRIME reserve of pool 143" }),
  n({ path: "pool.hollar", code: "ph", group: "pool", label: "Pool HOLLAR", unit: "units", min: 1000, max: 50_000_000, step: 1000, log: true, lever: "market", scope: "both", help: "HOLLAR reserve of pool 143" }),
  e({ path: "arb.mode", code: "am", group: "pool", label: "PRIME arb", options: [{ value: "fixed", label: "fixed thresholds" }, { value: "realistic", label: "prices its other leg" }], lever: "market", scope: "both", help: "fixed: sells PRIME at the threshold below (Lark); realistic: threshold = HOLLAR exit cost + fixed bridging + margin" }),
  n({ path: "arb.sellBps", code: "as", group: "pool", label: "Arb sells PRIME at", unit: "bps", min: 0, max: 100, step: 0.5, lever: "market", scope: "both", help: "edge over the oracle (after fee) at which arbs sell PRIME into the pool; mainnet 15", source: "lark-pins NEXT_PEG" }),
  n({ path: "arb.buyBps", code: "ab", group: "pool", label: "Arb buys PRIME at", unit: "bps", min: 0, max: 100, step: 0.5, lever: "market", scope: "both", help: "edge at which arbs buy PRIME back; mainnet 4" }),
  n({ path: "arb.exit10kBps", code: "ae", group: "pool", label: "HOLLAR exit, 10k", unit: "bps", min: 0, max: 200, step: 0.1, lever: "market", scope: "both", help: "cost to swap 10k HOLLAR to USDC (mainnet 20 Oct: 14.9)" }),
  n({ path: "arb.exit100kBps", code: "aE", group: "pool", label: "HOLLAR exit, 100k", unit: "bps", min: 0, max: 500, step: 0.1, lever: "market", scope: "both", help: "cost to swap 100k HOLLAR to USDC (mainnet 20 Oct: 52.1)" }),
  n({ path: "arb.fixedUsd", code: "af", group: "pool", label: "Arb bridge cost / cycle", unit: "usd", min: 0, max: 100, step: 0.5, lever: "market", scope: "both", help: "NTT + CCTP + mint + NTT back, per refill cycle" }),
  n({ path: "arb.tradeUsd", code: "at", group: "pool", label: "Arb cycle size", unit: "usd", min: 1000, max: 1_000_000, step: 1000, log: true, lever: "market", scope: "both", help: "size of one arb refill cycle" }),
  n({ path: "arb.marginBps", code: "aM", group: "pool", label: "Arb margin", unit: "bps", min: 0, max: 20, step: 0.1, lever: "market", scope: "both", help: "profit a realistic arb wants on top of its costs" }),
  n({ path: "arb.inventoryPrime", code: "ai", group: "pool", label: "Arb PRIME inventory", unit: "units", min: 0, max: 50_000_000, step: 1000, log: true, lever: "market", scope: "mc", help: "PRIME the arb can sell before it needs a refill" }),
  n({ path: "arb.inventoryHollar", code: "aH", group: "pool", label: "Arb HOLLAR inventory", unit: "units", min: 0, max: 50_000_000, step: 1000, log: true, lever: "market", scope: "mc", help: "HOLLAR the arb can spend buying PRIME back when the pool is cheap (mainnet buyers absorbed the treasury's 943k PRIME within ~4 bps)" }),
  n({ path: "arb.refillHours", code: "aR", group: "pool", label: "Arb refill delay", unit: "hours", min: 0, max: 720, step: 1, lever: "market", scope: "mc", help: "hours until the arb restocks a side that ran dry (0 = never restocks)" }),
  // costs
  e({ path: "costs.mode", code: "cm", group: "pool", label: "Trading costs", options: [{ value: "derived", label: "derived from pool & arb" }, { value: "manual", label: "manual" }], lever: "model", scope: "both", help: "derived: entry = arb band + 2·fee + impact + solver; unwind = band-dependent + 1.7·fee" }),
  n({ path: "costs.entryBps", code: "ce", group: "pool", label: "Entry cost (manual)", unit: "bps", min: 0, max: 200, step: 0.1, lever: "model", scope: "both", help: "cost of buying PRIME vs the oracle (16 Oct Lark 4 measured 24.5 at a 4 bps pool fee)" }),
  n({ path: "costs.unwindBps", code: "cu", group: "pool", label: "Unwind cost (manual)", unit: "bps", min: -30, max: 200, step: 0.1, lever: "model", scope: "both", help: "cost of selling PRIME vs the oracle on unwinds" }),
  e({ path: "costs.churnModel", code: "cM", group: "pool", label: "Rebalance trading cost", options: [{ value: "pool", label: "buys and sells net out in pool 143" }, { value: "constant", label: "every trade pays the full band (study)" }], lever: "model", scope: "both", help: "relevers and delevers partly cancel inside the pool, so they mostly pay fees, not the arb band; the Monte Carlo shows ~55% of the constant-cost estimate" }),
  n({ path: "costs.harvestSwapBps", code: "ch", group: "pool", label: "Harvest swap cost", unit: "bps", min: 0, max: 200, step: 1, lever: "model", scope: "both", help: "PRIME → collateral swap cost when carry compounds" }),
  // fees & limits
  n({ path: "fees.protocolFeeBps", code: "fp", group: "fees", label: "Protocol fee", unit: "bps", min: 0, max: 10_000, step: 25, lever: "admin", scope: "both", help: "JuicerFeeController.protocolFeeBps: share of the vault's yield, taken in collateral", source: "JuicerFeeController" }),
  n({ path: "fees.discountMain", code: "dm", group: "fees", label: "HOLLAR discount, vault debt", unit: "pct", min: 0, max: 1, step: 0.01, lever: "admin", scope: "both", help: "JuicerDiscount.setDiscountBps on the vaults' Main debt (governance or committee); 40% on both Larks", source: "JuicerDiscount.discountBps" }),
  n({ path: "fees.discountLoop", code: "dl", group: "fees", label: "HOLLAR discount, loop debt", unit: "pct", min: 0, max: 1, step: 0.01, lever: "admin", scope: "both", help: "JuicerDiscount.setLoopDiscountBps (governance or committee) on the enrolled loop's debt up to the cap below; 90% on both Larks", source: "JuicerDiscount.loopDiscountBps" }),
  n({ path: "fees.loopDiscountCapUsd", code: "dC", group: "fees", label: "Loop discount cap", unit: "usd", min: 0, max: 1e9, step: 1000, log: true, lever: "admin", scope: "both", help: "JuicerDiscount.setLoopCap: only min(loop debt, cap) gets the loop discount; the rest pays the full rate (5M on both Larks)", source: "JuicerDiscount.loopCap" }),
  e({ path: "fees.feeBase", code: "fb", group: "fees", label: "Fee charged on", options: [{ value: "contract", label: "the whole harvest (contracts)" }, { value: "yield", label: "yield after all interest & costs" }, { value: "gross", label: "yield before costs (study)" }], lever: "model", scope: "both", help: "contracts charge the fee on every harvest, including the slice that pays the vault's HOLLAR interest" }),
  b({ path: "depositFee.on", code: "Do", group: "fees", label: "Deposit fee", lever: "contract", scope: "both", help: "charge new deposits an entry fee" }),
  b({ path: "depositFee.auto", code: "Da", group: "fees", label: "Deposit fee = expected entry cost", lever: "contract", scope: "both", help: "auto-size the fee to entry cost × leverage × LTV (swing pricing)" }),
  n({ path: "depositFee.bps", code: "Db", group: "fees", label: "Deposit fee size", unit: "bps", min: 0, max: 500, step: 1, lever: "contract", scope: "both", help: "fee on the deposited collateral" }),
  e({ path: "depositFee.dest", code: "Dd", group: "fees", label: "Deposit fee goes to", options: [{ value: "loop", label: "the loop (existing holders)" }, { value: "protocol", label: "the protocol" }], lever: "contract", scope: "both", help: "into the loop compensates incumbents for the newcomer's entry cost" }),
  n({ path: "policy.admissionBps", code: "pA", group: "fees", label: "Admission cap", unit: "bps", min: 0, max: 2000, step: 5, lever: "admin", scope: "both", help: "deposits revert while the vault deficit exceeds this (SubLoop.admissionMaxDeficitBps)", source: "SubLoop" }),
  n({ path: "policy.stopBps", code: "pS", group: "fees", label: "Keeper deposit stop", unit: "bps", min: 0, max: 2000, step: 5, lever: "ops", scope: "both", help: "keepers set deficitStop above this vault deficit" }),
  n({ path: "policy.resumeBps", code: "pR", group: "fees", label: "Keeper deposit resume", unit: "bps", min: 0, max: 2000, step: 5, lever: "ops", scope: "mc", help: "keepers clear deficitStop below this" }),
  n({ path: "policy.cooldownHours", code: "pc", group: "fees", label: "Withdrawal cooldown", unit: "hours", min: 0, max: 720, step: 0.25, lever: "admin", scope: "mc", help: "CollateralVault.withdrawalDelay (60 s on both Larks, 7 days on mainnet)", source: "CollateralVault.withdrawalDelay" }),
  n({ path: "policy.harvestThresholdBps", code: "pH", group: "fees", label: "Harvest threshold", unit: "bps", min: 0, max: 500, step: 0.5, lever: "admin", scope: "mc", help: "harvest when equity exceeds principal by this" }),
  b({ path: "policy.headroomOn", code: "xO", group: "fees", label: "Headroom exits", lever: "admin", scope: "both", help: "SubLoop.setExitHeadroom: an exit settles without unwinding the loop while the vault's LTV after it stays at or under max LTV less the gap; the holders who stay keep its loop slice and the Main debt behind it (on for both Larks' vaults)", source: "SubLoop.exitHeadroom" }),
  n({ path: "policy.headroomGapBps", code: "xG", group: "fees", label: "Headroom gap", unit: "bps", min: 0, max: 5000, step: 25, lever: "admin", scope: "both", help: "how far under max LTV a headroom exit may leave the vault (0 on both Larks: up to max LTV)", source: "SubLoop.exitHeadroom" }),
  n({ path: "policy.reserveUsd", code: "xR", group: "fees", label: "Protocol reserve per vault", unit: "usd", min: 0, max: 10_000_000, step: 100, log: true, lever: "admin", scope: "mc", help: "protocol HOLLAR on each vault's Main ledger (fundReserve): covers an exit's realized shortfall, and a headroom exit with a shortfall only while queued debt plus the shortfall fits in it; 1,000 funded on each Lark", source: "JuicerMainDebt.protocolReserve" }),
  n({ path: "policy.costReserveBps", code: "cR", group: "fees", label: "Execution-cost allowance", unit: "bps", min: 0, max: 200, step: 0.5, lever: "admin", scope: "mc", help: "the loop keeps this share of its gross aPRIME as unharvested surplus against execution losses; harvest pays out only above it (≈ ×L in bps of principal)", source: "SubLoop.dcaSlippagePpm" }),
  // improvements
  b({ path: "improvements.desk", code: "Id", group: "improvements", label: "Treasury PRIME desk", lever: "ops", scope: "both", help: "the treasury sells PRIME to the loop near the oracle instead of outside arbs" }),
  e({ path: "improvements.deskMode", code: "Im", group: "improvements", label: "Desk mode", options: [{ value: "peg", label: "holds pool 143 at the oracle" }, { value: "direct", label: "fills loop intents directly" }], lever: "ops", scope: "both", help: "peg: entries pay only their own pool fee; direct: no pool, only the spread" }),
  n({ path: "improvements.deskPrime", code: "Ip", group: "improvements", label: "Desk inventory", unit: "units", min: 0, max: 50_000_000, step: 1000, log: true, lever: "ops", scope: "both", help: "aPRIME the desk can sell (treasury proxies held ~886k on 20 Oct)" }),
  n({ path: "improvements.deskSpreadBps", code: "Is", group: "improvements", label: "Desk spread", unit: "bps", min: 0, max: 50, step: 0.5, lever: "ops", scope: "both", help: "premium over the oracle the desk charges" }),
  b({ path: "improvements.deskBid", code: "Ib", group: "improvements", label: "Desk buys on unwinds", lever: "ops", scope: "both", help: "the desk also buys PRIME back near the oracle when the loop sells" }),
  n({ path: "improvements.incentiveBps", code: "Ii", group: "improvements", label: "PRIME supply incentive", unit: "bps", min: 0, max: 1000, step: 5, lever: "admin", scope: "both", help: "extra APY on supplied PRIME" }),
  e({ path: "improvements.incentiveScope", code: "IS", group: "improvements", label: "Incentive scope", options: [{ value: "targeted", label: "Juicer only" }, { value: "blanket", label: "all aPRIME suppliers" }], lever: "admin", scope: "both", help: "blanket costs it on all 7.17M aPRIME" }),
  e({ path: "improvements.attribution", code: "Ia", group: "improvements", label: "Cost attribution", options: [{ value: "pooled", label: "pooled (today)" }, { value: "own", label: "each deposit pays its own" }, { value: "swing", label: "swing pricing" }], lever: "contract", scope: "both", help: "who bears a deposit's entry and an exit's unwind cost" }),
  b({ path: "improvements.matching", code: "IM", group: "improvements", label: "Match entries with unwinds", lever: "contract", scope: "mc", help: "net opposite loop flows at the oracle before touching the pool" }),
  // flows
  e({ path: "flows.growth", code: "fg", group: "flows", label: "TVL growth", options: [{ value: "none", label: "steady" }, { value: "linear", label: "linear" }, { value: "exp", label: "exponential" }], lever: "market", scope: "both", help: "shape of deposits over the horizon" }),
  n({ path: "flows.growthFactor", code: "fG", group: "flows", label: "TVL growth factor", unit: "x", min: 1, max: 100, step: 0.1, log: true, lever: "market", scope: "both", help: "end TVL / start TVL from new deposits" }),
  n({ path: "flows.sizeMedianUsd", code: "fs", group: "flows", label: "Typical deposit", unit: "usd", min: 10, max: 10_000_000, step: 10, log: true, lever: "market", scope: "mc", help: "median deposit size" }),
  // sim
  n({ path: "sim.horizonDays", code: "sh", group: "sim", label: "Horizon", unit: "days", min: 7, max: 1095, step: 1, lever: "model", scope: "both", help: "simulated period" }),
  n({ path: "sim.stepHours", code: "ss", group: "sim", label: "Time step", unit: "hours", min: 0.25, max: 24, step: 0.25, lever: "model", scope: "mc", help: "Monte Carlo step; snapped to a whole fraction of a day (24 h / n)" }),
  n({ path: "sim.paths", code: "sp", group: "sim", label: "Paths", unit: "num", min: 1, max: 2000, step: 1, log: true, lever: "model", scope: "mc", help: "Monte Carlo paths" }),
  n({ path: "sim.seed", code: "sd", group: "sim", label: "Seed", unit: "num", min: 1, max: 1_000_000, step: 1, lever: "model", scope: "mc", help: "random seed (results reproduce)" }),
  e({ path: "sim.poolMode", code: "sP", group: "sim", label: "Pool math", options: [{ value: "fast", label: "fast float mirror" }, { value: "exact", label: "exact wasm" }], lever: "model", scope: "mc", help: "exact uses Hydration's stableswap wasm (slower)" }),
  e({ path: "sim.initial", code: "si", group: "sim", label: "Start from", options: [{ value: "lark4", label: "current state (snapshot or live)" }, { value: "fresh", label: "fresh launch (ramp from zero)" }, { value: "ramped", label: "steady state (ramped, hole repaid)" }], lever: "model", scope: "mc", help: "current state projects forward from the loaded chain state; fresh includes the initial ramp and its entry costs; steady state starts fully ramped at the target leverage and LTV with the hole repaid (long-run economics)" }),
  n({ path: "sim.stateBlock", code: "sb", group: "state", label: "State from block", unit: "num", min: 0, max: 1e9, step: 1, lever: "model", scope: "both", help: "EVM block the loop, vault and pool state was read at (build-time snapshot or a live load)" }),
  n({ path: "loop.collateralUsd", code: "Lc", group: "state", label: "Loop collateral", unit: "usd", min: 0, max: 1e10, step: 0.01, lever: "state", scope: "both", help: "aPRIME the loop holds, in USD", source: "Aave getUserAccountData(SubLoop)" }),
  n({ path: "loop.debtUsd", code: "Ld", group: "state", label: "Loop HOLLAR debt", unit: "usd", min: 0, max: 1e10, step: 0.01, lever: "state", scope: "both", help: "HOLLAR the loop owes", source: "Aave getUserAccountData(SubLoop)" }),
  ...(["eth", "btc"] as const).flatMap((k) => {
    const t = k === "eth" ? "e" : "b";
    const nm = k === "eth" ? "jETH" : "jBTC";
    return [
      n({ path: `vaults.${k}.mainDebt`, code: `${t}D`, group: "state", label: `${nm} Main debt`, unit: "usd", min: 0, max: 1e10, step: 0.01, lever: "state", scope: "both", help: "HOLLAR the vault borrowed against its collateral", source: "JuicerMainDebt.activePosition" }),
      n({ path: `vaults.${k}.loopPrincipal`, code: `${t}P`, group: "state", label: `${nm} loop principal`, unit: "usd", min: 0, max: 1e10, step: 0.01, lever: "state", scope: "both", help: "HOLLAR the vault put into the loop", source: "SubLoop.principalOf" }),
      n({ path: `vaults.${k}.loopEquityUsd`, code: `${t}E`, group: "state", label: `${nm} loop equity`, unit: "usd", min: 0, max: 1e10, step: 0.01, lever: "state", scope: "both", help: "what the vault's loop share is worth now", source: "SubLoop.equityOf" }),
    ];
  }),
  ...vaultDefs("eth", "e", "GIGAETH"),
  ...vaultDefs("btc", "b", "tBTC"),
];

export const BY_PATH = new Map(PARAMS.map((p) => [p.path, p]));
export const BY_CODE = new Map(PARAMS.map((p) => [p.code, p]));

export function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o == null ? undefined : (o as Record<string, unknown>)[k]), obj);
}

export function setPath<T>(obj: T, path: string, value: unknown): T {
  const keys = path.split(".");
  const out = structuredClone(obj) as Record<string, unknown>;
  let cur = out;
  for (let i = 0; i < keys.length - 1; i++) cur = cur[keys[i]] as Record<string, unknown>;
  cur[keys[keys.length - 1]] = value;
  return out as T;
}

export type { Params };
