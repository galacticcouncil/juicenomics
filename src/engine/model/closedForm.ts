import type { Params, VaultKey } from "../params/types";
import { bands, type BandResult } from "./bands";
import { costs, type CostBreakdown } from "./costs";

/** how much of the pool-aware churn saving survives as rebalances grow against pool 143; below 0 once they
 * outgrow the pool and the arb's inventory and cost more than a tranche at the arb's band (fitted 30 Oct to the
 * Monte Carlo at 1-50× Lark 4's jBTC TVL, steady state, the 65/75/83 band, a 2 bps pool fee and the loop discount's
 * cap lifted: rmse 0.007 pp of APR before the fee; scripts/fit-netting.mts) */
export const NETTING = { floor: -0.58, base: 2, div: 23 };

export interface TvlPath {
  /** average and final TVL over the horizon, $ */
  avgUsd: number;
  endUsd: number;
  /** deposits actually admitted, $ per year */
  inflowPerYear: number;
  /** time average of inflow / TVL: what an incumbent's share of newcomers' entries scales with */
  holderInflow: number;
}

/** each vault's TVL over the horizon at today's prices: steady inflows, growth, withdrawals and the cap, as the Monte Carlo admits them */
export function tvlPaths(p: Params, years: number): { vaults: Record<VaultKey, TvlPath>; holderInflow: number; avgUsd: number; inflowPerYear: number } {
  const T = Math.max(1 / 365, years);
  const n = 400;
  const h = T / n;
  const lambda = p.flows.growth === "exp" ? Math.log(Math.max(1, p.flows.growthFactor)) / T : 0;
  const keys = activeKeys(p);
  const V = {} as Record<VaultKey, number>;
  const sum = {} as Record<VaultKey, { v: number; inflow: number; frac: number }>;
  for (const k of keys) {
    V[k] = p.vaults[k].units * p.vaults[k].price;
    sum[k] = { v: 0, inflow: 0, frac: 0 };
  }
  let loopFrac = 0;
  for (let i = 0; i < n; i++) {
    let inAll = 0;
    let vAll = 0;
    for (const k of keys) {
      const v = p.vaults[k];
      const linear = p.flows.growth === "linear" ? (v.units * v.price * Math.max(0, p.flows.growthFactor - 1)) / T : 0;
      const out = v.outflowRate * V[k];
      const cap = v.capOn ? v.tvlCap * v.price : Infinity;
      const inflow = Math.min(v.inflowUsd + linear + lambda * V[k], Math.max(0, (cap - V[k]) / h + out));
      sum[k].v += V[k];
      sum[k].inflow += inflow;
      sum[k].frac += V[k] > 0 ? inflow / V[k] : 0;
      inAll += inflow;
      vAll += V[k];
      V[k] = Math.max(0, V[k] + (inflow - out) * h);
    }
    loopFrac += vAll > 0 ? inAll / vAll : 0;
  }
  const vaults = { eth: { avgUsd: 0, endUsd: 0, inflowPerYear: 0, holderInflow: 0 }, btc: { avgUsd: 0, endUsd: 0, inflowPerYear: 0, holderInflow: 0 } } as Record<VaultKey, TvlPath>;
  for (const k of keys) vaults[k] = { avgUsd: sum[k].v / n, endUsd: V[k], inflowPerYear: sum[k].inflow / n, holderInflow: sum[k].frac / n };
  return {
    vaults,
    holderInflow: loopFrac / n,
    avgUsd: keys.reduce((a, k) => a + vaults[k].avgUsd, 0),
    inflowPerYear: keys.reduce((a, k) => a + vaults[k].inflowPerYear, 0),
  };
}

export interface Leverage {
  L: number;
  hfEff: number;
  targetHf: number;
  liqDrop: number;
  valid: boolean;
}

export function leverage(p: Params): Leverage {
  const lt = p.loop.primeLt;
  if (p.loop.mode === "lev") {
    const L = Math.max(1, p.loop.leverage);
    const hfEff = L <= 1 ? Infinity : lt / (1 - 1 / L);
    return { L, hfEff, targetHf: hfEff - p.loop.hfLag, liqDrop: hfEff === Infinity ? 1 : 1 - 1 / hfEff, valid: hfEff > 1 };
  }
  const hfEff = p.loop.targetHf + p.loop.hfLag;
  const valid = hfEff > lt;
  const L = valid ? 1 / (1 - lt / hfEff) : Infinity;
  return { L, hfEff, targetHf: p.loop.targetHf, liqDrop: 1 - 1 / hfEff, valid: valid && hfEff > 1 };
}

export interface Step {
  label: string;
  value: number;
  kind: "start" | "add" | "sub" | "total";
}

export interface VaultResult {
  key: VaultKey;
  name: string;
  on: boolean;
  tvlUsd: number;
  bands: BandResult;
  avgLtv: number;
  /** share of exits settled from LTV headroom, the LTV an exit must leave the vault under, and the LTV drift that leaves the stayers */
  headroom: { share: number; fitsBelow: number; pushPerYear: number };
  /** all per $1 of collateral per year */
  primeYield: number;
  loopInterest: number;
  mainInterest: number;
  gross: number;
  churn: number;
  flows: number;
  feeTaken: number;
  net: number;
  netApy: number;
  inKind: number;
  netWithInKind: number;
  /** one-offs, per $1 of a deposit */
  entryOneOff: number;
  exitOneOff: number;
  depositFee: number;
  year1: number;
  /** days of the depositor's net carry to earn back its own entry (and exit) */
  breakEvenDays: number;
  roundTripDays: number;
  /** what a day-0 holder earns over the simulated horizon (a fresh start pays its ramp in it, a launch from chain state the new vault's): compare with the Monte Carlo */
  horizonApr: number;
  /** average TVL over the horizon, the base for the $ figures */
  avgTvlUsd: number;
  /** structural deficit of a fully deployed vault, bps of its HOLLAR principal */
  deficitBps: number;
  waterfall: Step[];
  /** usd per year */
  usd: { userNet: number; hollarInterest: number; collateralFee: number; churnCost: number; flowCost: number; depositFeeIn: number; primeYield: number; entryVolume: number; unwindVolume: number };
}

export interface ClosedResult {
  lev: Leverage;
  active: VaultKey[];
  /** loopDiscounted: share of the loop's debt under the discount cap */
  rates: { y: number; rMain: number; rLoop: number; spread: number; loopDiscounted: number };
  scale: { eventUsd: number; depthUsd: number; netting: number };
  costs: CostBreakdown;
  vaults: Record<VaultKey, VaultResult>;
  /** depositor break-even of the slower vault; holeDays: the vault deficit repaid from pre-fee carry */
  breakEven: { entryDays: number; roundTripDays: number; holeDays: number };
  deficit: { structuralBps: number; admissionHeadroomBps: number; depositsClose: boolean; closeAtLeverage: number; stopsAt: number };
  lark4Now: { holeUsd: number; holeBps: number; holeMarketUsd: number };
  /** withdrawals per year, the share settled from headroom, and the PRIME those exits didn't sell */
  exits: { usdPerYear: number; headroomShare: number; unwindAvoidedUsd: number };
  protocol: { hollarInterest: number; collateralFee: number; lpFees: number; depositFees: number; deskSpread: number; incentiveCost: number; total: number; inCollateralShare: number };
  external: { arbGross: number; arbOtherLeg: number; arbNet: number; solver: number };
  /** HOLLAR Juicer borrows (loop + vaults) and pushes through pool 143: per $1 deposited, at steady state, sold at a fresh ramp, and per year */
  hollar: { perDollar: number; debtUsd: number; rampSoldUsd: number; soldPerYear: number; boughtPerYear: number; headroomUsd: number; overHeadroom: boolean; maxTvlUsd: number };
  /** tvlUsd: today; avgTvlUsd / endTvlUsd: over the horizon (growth, withdrawals, caps), the base for $ per year */
  totals: { tvlUsd: number; avgTvlUsd: number; endTvlUsd: number; userNet: number; userAprWeighted: number; primeYieldPie: number; primeDemandUsd: number };
  issues: string[];
}

const ALL: VaultKey[] = ["eth", "btc"];
const GH: [number, number][] = [[0, 0.457142857142857], ...[[1.154405394739968, 0.240123178605013], [2.366759410734541, 0.030757123967586], [3.750439717725742, 0.000548268855972]].flatMap(([z, w]): [number, number][] => [[z, w], [-z, w]])];

export const activeKeys = (p: Params): VaultKey[] => ALL.filter((k) => p.vaults[k].on);

export function evaluate(p: Params): ClosedResult {
  const issues: string[] = [];
  const lev = leverage(p);
  if (!lev.valid) issues.push("target HF must exceed the PRIME liquidation threshold and 1.0");
  const L = Number.isFinite(lev.L) ? lev.L : 1;
  const inc = p.improvements.incentiveBps / 1e4;
  const y = p.market.primeYield + inc;
  const rMain = p.market.hollarRate * (1 - p.fees.discountMain);
  const fee = p.fees.protocolFeeBps / 1e4;
  const monitorYears = p.market.monitorMinutes / (60 * 24 * 365);
  const horizonYears = p.sim.horizonDays / 365;
  const KEYS = activeKeys(p);
  const n = Math.max(1, KEYS.length);

  // PRIME the loop must buy: churn relevers plus inflows over the horizon
  const tvl = (k: VaultKey) => (p.vaults[k].on ? p.vaults[k].units * p.vaults[k].price : 0);
  // a fresh start ramps every vault; from chain state only a vault switched on without a position does (a launch)
  const ramps = (k: VaultKey) =>
    p.vaults[k].on && (p.sim.initial === "fresh" || (p.sim.initial === "lark4" && p.vaults[k].mainDebt === 0 && p.vaults[k].loopEquityUsd === 0));
  const rampUsd = KEYS.reduce((a, k) => a + (ramps(k) ? L * tvl(k) * p.vaults[k].bandTarget : 0), 0);
  // a growing (or capped) vault: $ volumes and revenue scale with its average TVL over the horizon
  const growthPath = tvlPaths(p, horizonYears);
  const size = (k: VaultKey) => growthPath.vaults[k].avgUsd;
  const inflow = (k: VaultKey) => growthPath.vaults[k].inflowPerYear;
  const bandOf = (k: VaultKey, drift = p.vaults[k].drift, ltvBelow?: number[]) => {
    const v = p.vaults[k];
    return bands({ lo: v.bandLo, target: v.bandTarget, hi: v.bandHi, vol: v.vol, drift, monitorYears, ltvBelow });
  };
  const band0 = { eth: bandOf("eth"), btc: bandOf("btc") };

  // the loop discount covers min(loop debt, cap): a cap in dollars on a debt that follows the collateral's price
  const loopDebtUsd = KEYS.reduce((a, k) => a + band0[k].avgLtv * (L - 1) * size(k), 0);
  const debtVol = loopDebtUsd > 0 ? KEYS.reduce((a, k) => a + p.vaults[k].vol * band0[k].avgLtv * size(k), 0) / KEYS.reduce((a, k) => a + band0[k].avgLtv * size(k), 0) : 0;
  const discounted = cappedShare(loopDebtUsd, p.fees.loopDiscountCapUsd, debtVol, horizonYears);
  const rLoop = p.market.hollarRate * (1 - p.fees.discountLoop * discounted);
  // per $1 of HOLLAR principal
  const spread = L * y - (L - 1) * rLoop - rMain;

  // served exits leave their debt with the stayers, pushing the LTV up against deposits and reinvested carry; the share
  // served is the time an exit of each size still fits under the cap, with that drift
  const sigma = p.flows.sizeSigma;
  // dollar-weighted exit sizes are lognormal around median·e^σ²: 7-point Gauss–Hermite
  const sizes = GH.map(([z, w]) => [p.flows.sizeMedianUsd * Math.exp(sigma * sigma + sigma * z), w]);
  const headroom = {} as Record<VaultKey, { share: number; fitsBelow: number; pushPerYear: number }>;
  const bandRes = {} as Record<VaultKey, BandResult>;
  for (const k of ALL) {
    const v = p.vaults[k];
    const t = size(k);
    const cap = v.maxLtv - p.policy.headroomGapBps / 1e4;
    const fits = sizes.map(([usd]) => (t > usd ? cap * (1 - usd / t) : 0));
    const fitsBelow = t > 0 ? cap * (1 - sizes.reduce((a, [usd, w]) => a + w * Math.min(1, usd / t), 0)) : 0;
    if (!p.policy.headroomOn || !v.on || cap <= v.bandLo) {
      headroom[k] = { share: 0, fitsBelow, pushPerYear: 0 };
      bandRes[k] = band0[k];
      continue;
    }
    const served = (br: BandResult) => br.pBelow.reduce((a, x, j) => a + sizes[j][1] * x, 0);
    const pull = (t > 0 ? inflow(k) / t : 0) + Math.max(0, (1 - fee) * band0[k].avgLtv * spread);
    let br = bandOf(k, v.drift, fits);
    let share = served(br);
    for (let i = 0; i < 40 && v.outflowRate > 0; i++) {
      const push = Math.max(0, share * v.outflowRate - pull);
      br = bandOf(k, v.drift - push, fits);
      const next = 0.5 * share + 0.5 * served(br);
      if (Math.abs(next - share) < 1e-5) break;
      share = next;
    }
    headroom[k] = { share, fitsBelow, pushPerYear: Math.max(0, share * v.outflowRate - pull) };
    bandRes[k] = v.outflowRate > 0 ? br : band0[k];
  }

  const primeDemandUsd = KEYS.reduce(
    (acc, k) => acc + L * (bandRes[k].releverPerYear * size(k) + inflow(k) * p.vaults[k].bandTarget) * horizonYears,
    rampUsd,
  );
  const c = costs(p, primeDemandUsd);
  if (c.stall) issues.push(`entry cost ${c.entryBps.toFixed(1)} bps exceeds the ${p.loop.laneCapBps} bps lane cap: entries stall`);
  const cE = c.entryBps / 1e4;
  const cU = c.unwindBps / 1e4;

  // trading volumes per vault, $ per year; exits served from headroom sell nothing
  const vol = {} as Record<VaultKey, { entry: number; unwind: number; churnEntry: number; churnUnwind: number }>;
  for (const k of ALL) {
    const t = size(k);
    const br = bandRes[k];
    const v = p.vaults[k];
    const inflowFrac = t > 0 ? inflow(k) / t : 0;
    const churnEntry = L * br.releverPerYear * t;
    const churnUnwind = L * br.deleverPerYear * t;
    vol[k] = {
      churnEntry,
      churnUnwind,
      entry: churnEntry + L * inflowFrac * t * v.bandTarget,
      unwind: churnUnwind + L * v.outflowRate * (1 - headroom[k].share) * t * v.bandTarget,
    };
  }
  // buys and sells that meet in pool 143 only pay the round trip; the excess pays the arb's band
  const rt = c.roundTripBps / 1e4;
  // netting works while one rebalance is small against pool 143; big ones push past the arb's band
  const depthUsd = p.pool.prime * p.market.primePrice + p.pool.hollar;
  const eventUsd = KEYS.reduce((a, k) => {
    const br = bandRes[k];
    const t = size(k);
    const ev = br.eventsPerYear > 0 ? (br.releverPerYear + br.deleverPerYear) / br.eventsPerYear : 0;
    return a + L * ev * t;
  }, 0) / n;
  const netting = Math.min(1, NETTING.floor + (NETTING.base - NETTING.floor) / (1 + eventUsd / Math.max(1, depthUsd / NETTING.div)));
  const tradingCost = (entry: number, unwind: number) => {
    const constant = entry * cE + unwind * cU;
    if (p.costs.churnModel === "constant") return constant;
    const matched = Math.min(entry, unwind);
    const pooled = matched * rt + (entry - matched) * cE + (unwind - matched) * cU;
    return netting * pooled + (1 - netting) * constant;
  };
  const arbCapacityUsd = p.arb.inventoryPrime * p.market.primePrice + (p.improvements.desk ? p.improvements.deskPrime * p.market.primePrice : 0);
  if (eventUsd > arbCapacityUsd) issues.push(`a typical rebalance (${Math.round(eventUsd / 1000)}k of PRIME) exceeds the arb's and desk's inventory: expect stalls`);
  const pooled = p.improvements.attribution === "pooled";
  const totalEntry = KEYS.reduce((a, k) => a + vol[k].entry, 0);
  const totalUnwind = KEYS.reduce((a, k) => a + vol[k].unwind, 0);
  const poolCost = tradingCost(totalEntry, totalUnwind);
  const weight = (k: VaultKey) => {
    const w = (x: VaultKey) => (p.vaults[x].on ? bandRes[x].avgLtv * size(x) : 0);
    const sum = KEYS.reduce((a, x) => a + w(x), 0);
    return sum > 0 ? w(k) / sum : 1 / n;
  };

  // an incumbent bears each newcomer's pooled entry in proportion to the TVL at the time, so constant-$ inflows into a
  // growing vault cost it the time average of inflow/TVL, more than the $ average (1× for exponential growth)
  const inflowProxy = KEYS.reduce((a, k) => a + L * inflow(k) * p.vaults[k].bandTarget * cE, 0);
  const outflowProxy = KEYS.reduce((a, k) => a + L * p.vaults[k].outflowRate * (1 - headroom[k].share) * size(k) * p.vaults[k].bandTarget * cU, 0);
  const inflowShare = inflowProxy + outflowProxy > 0 ? inflowProxy / (inflowProxy + outflowProxy) : 0;
  const holderJensen = growthPath.inflowPerYear > 0 ? (growthPath.holderInflow * growthPath.avgUsd) / growthPath.inflowPerYear : 1;
  const holderFlows = inflowShare * holderJensen + (1 - inflowShare);

  // a deposit fee paid into the loop lands in shared cash: every vault's incumbents get it by loop ownership
  const feeRateOf = (k: VaultKey) => (!p.depositFee.on ? 0 : p.depositFee.auto ? cE * L * p.vaults[k].bandTarget : p.depositFee.bps / 1e4);
  const loopFeeUsd = p.depositFee.on && p.depositFee.dest === "loop" ? KEYS.reduce((a, k) => a + inflow(k) * feeRateOf(k), 0) : 0;
  const churnShare = poolCost > 0 ? tradingCost(KEYS.reduce((a, x) => a + vol[x].churnEntry, 0), KEYS.reduce((a, x) => a + vol[x].churnUnwind, 0)) / poolCost : 0;

  let deskVolume = 0;
  const vaults = {} as Record<VaultKey, VaultResult>;
  for (const k of ALL) {
    const v = p.vaults[k];
    const t = size(k);
    const br = bandRes[k];
    const lbar = br.avgLtv;
    const primeYield = lbar * L * y;
    const loopInterest = lbar * (L - 1) * rLoop;
    const mainInterest = lbar * rMain;
    const gross = primeYield - loopInterest - mainInterest;
    const depositFeeRate = feeRateOf(k);
    // pooled: everyone shares the whole loop's trading; own: a vault pays its own churn, newcomers and leavers their own trades
    const ownChurnUsd = tradingCost(vol[k].churnEntry, vol[k].churnUnwind);
    const pooledUsd = v.on ? poolCost * weight(k) : 0;
    const churnUsd = pooled ? pooledUsd * churnShare : ownChurnUsd;
    const flowUsd = pooled ? pooledUsd * (1 - churnShare) : 0;
    const churn = t > 0 ? churnUsd / t : 0;
    // this vault's slice of the loop-bound deposit fees; an incumbent's share scales like newcomers' costs do
    const feeBackUsd = v.on ? loopFeeUsd * weight(k) : 0;
    const flows = t > 0 ? ((flowUsd / t) * holderFlows) - (feeBackUsd / t) * holderJensen : 0;
    const afterCosts = gross - churn - flows;
    // contracts take the fee on the whole harvest, which still includes the slice that services vault interest
    const feeBase = p.fees.feeBase === "gross" ? gross : p.fees.feeBase === "yield" ? afterCosts : afterCosts + mainInterest;
    const feeTaken = fee * Math.max(0, feeBase);
    const net = afterCosts - feeTaken;
    // dollars use what the trades actually cost; the incumbent's time-weighted share above is for its APR only.
    // newcomers' deposit fees leave depositors' dollars (to the protocol, or back to the loop above)
    const afterCostsUsd = (gross - churn) * t - flowUsd + feeBackUsd;
    const depositFeesPaidUsd = inflow(k) * depositFeeRate;
    const feeUsd = fee * Math.max(0, p.fees.feeBase === "gross" ? gross * t : p.fees.feeBase === "yield" ? afterCostsUsd : afterCostsUsd + mainInterest * t);
    // a deposit's entry (and an exit's unwind) is repaid from carry before any fee, so the protocol's share bears its part
    const borne = p.fees.feeBase === "gross" ? 1 : 1 - fee;
    const entryOneOff = cE * L * v.bandTarget * borne;
    const exitOneOff = cU * L * v.bandTarget * (1 - headroom[k].share) * borne;
    // a launch from chain state: pooled, the loop's holders share the newcomer's ramp by size; own, it pays its own
    const tvlOn = KEYS.reduce((a, j) => a + tvl(j), 0);
    const rampCost = p.sim.initial === "lark4" && pooled ? (tvlOn > 0 ? (cE * rampUsd * borne) / tvlOn : 0) : ramps(k) ? entryOneOff : 0;
    vaults[k] = {
      key: k,
      name: v.name,
      on: v.on,
      tvlUsd: tvl(k),
      avgTvlUsd: t,
      bands: br,
      avgLtv: lbar,
      headroom: headroom[k],
      primeYield,
      loopInterest,
      mainInterest,
      gross,
      churn,
      flows,
      feeTaken,
      net,
      netApy: Math.expm1(net),
      inKind: v.inKindYield,
      netWithInKind: net + v.inKindYield,
      entryOneOff,
      exitOneOff,
      depositFee: depositFeeRate,
      year1: net - entryOneOff - exitOneOff - depositFeeRate,
      breakEvenDays: net > 0 ? (365 * (entryOneOff + depositFeeRate)) / net : Infinity,
      roundTripDays: net > 0 ? (365 * (entryOneOff + exitOneOff + depositFeeRate)) / net : Infinity,
      horizonApr: net - rampCost / Math.max(1 / 365, horizonYears),
      deficitBps: cE * L * 1e4,
      waterfall: [
        { label: "PRIME yield", value: primeYield, kind: "start" },
        { label: "loop HOLLAR interest", value: -loopInterest, kind: "sub" },
        { label: "vault HOLLAR interest", value: -mainInterest, kind: "sub" },
        { label: "rebalance churn", value: -churn, kind: "sub" },
        { label: "others' entries & exits", value: -flows, kind: "sub" },
        { label: "protocol fee", value: -feeTaken, kind: "sub" },
        { label: "net to depositors", value: net, kind: "total" },
      ],
      usd: {
        userNet: afterCostsUsd - feeUsd - depositFeesPaidUsd,
        hollarInterest: (loopInterest + mainInterest) * t,
        collateralFee: feeUsd,
        churnCost: churn * t,
        flowCost: flowUsd,
        depositFeeIn: feeBackUsd,
        primeYield: primeYield * t,
        entryVolume: vol[k].entry,
        unwindVolume: vol[k].unwind,
      },
    };
    if (v.on) deskVolume += c.deskCoverage * (vaults[k].usd.entryVolume + (p.improvements.deskBid ? vaults[k].usd.unwindVolume : 0));
  }

  // nothing is harvested (or fee'd) until the hole is repaid, so it closes on the vault's pre-fee carry
  const holeDays = spread > 0 ? (365 * cE * L) / spread : Infinity;
  const entryDays = KEYS.length ? Math.max(...KEYS.map((k) => vaults[k].breakEvenDays)) : Infinity;
  const roundTripDays = KEYS.length ? Math.max(...KEYS.map((k) => vaults[k].roundTripDays)) : Infinity;
  const structuralBps = cE * L * 1e4;
  const gate = Math.min(p.policy.admissionBps, p.policy.stopBps);
  if (structuralBps > gate) issues.push(`a fully ramped loop runs ~${structuralBps.toFixed(0)} bps short, past the ${gate} bps deposit gate`);

  const tvlTotal = KEYS.reduce((a, k) => a + vaults[k].tvlUsd, 0);
  const hollarInterest = KEYS.reduce((a, k) => a + vaults[k].usd.hollarInterest, 0);
  const collateralFee = KEYS.reduce((a, k) => a + vaults[k].usd.collateralFee, 0);
  // only trades that cross pool 143 pay its fee: direct desk fills don't. an unmatched trade pays twice
  // (the loop's and the arb's or desk's answer), matched buys and sells once each
  const feeRate = p.pool.feeBps / 1e4;
  const direct = p.improvements.desk && p.improvements.deskMode === "direct";
  const poolEntry = (direct ? 1 - c.deskCoverage : 1) * totalEntry;
  const poolUnwind = (direct && p.improvements.deskBid ? 1 - c.deskCoverage : 1) * totalUnwind;
  // the cost curve may extrapolate past [0, 1]; matched token volume can't
  const matched = p.costs.churnModel === "constant" ? 0 : Math.min(1, Math.max(0, netting)) * Math.min(poolEntry, poolUnwind);
  const arbVolume = (direct ? 1 : 1 - c.deskCoverage) * Math.max(0, poolEntry - matched);
  const lpFees = feeRate * (2 * (poolEntry + poolUnwind) - 2 * matched);
  const depositFees = p.depositFee.on && p.depositFee.dest === "protocol"
    ? KEYS.reduce((a, k) => a + vaults[k].depositFee * inflow(k), 0)
    : 0;
  const deskSpread = (p.improvements.deskSpreadBps / 1e4) * deskVolume;
  const juicerPrime = KEYS.reduce((a, k) => a + vaults[k].avgLtv * L * vaults[k].avgTvlUsd, 0);
  const incentiveCost = p.improvements.incentiveScope === "blanket"
    ? inc * Math.max(juicerPrime, p.improvements.blanketPrime * p.market.primePrice)
    : inc * juicerPrime;
  const total = hollarInterest + collateralFee + lpFees + depositFees + deskSpread - incentiveCost;
  const arbGross = (c.bandBps / 1e4) * arbVolume;
  const arbOtherLeg = (c.arbOtherLegBps / 1e4) * arbVolume;
  const userNet = KEYS.reduce((a, k) => a + vaults[k].usd.userNet, 0);
  // every $1 a vault borrows from Main enters the loop, which borrows L − 1 more: all L of it is HOLLAR sold for PRIME
  const hollarDebt = KEYS.reduce((a, k) => a + L * vaults[k].avgLtv * vaults[k].avgTvlUsd, 0);
  const hollarPerDollar = growthPath.avgUsd > 0 ? hollarDebt / growthPath.avgUsd : 0;
  const hollarPeak = Math.max(hollarDebt, KEYS.reduce((a, k) => a + L * p.vaults[k].bandTarget * Math.max(tvl(k), growthPath.vaults[k].endUsd), 0));
  if (hollarPeak > p.market.hollarHeadroomUsd) issues.push(`Juicer would borrow ~$${Math.round(hollarPeak / 1e3)}k of HOLLAR, past the $${Math.round(p.market.hollarHeadroomUsd / 1e3)}k the facilitator can still mint`);
  // equityOf includes HOLLAR still waiting to enter, so the hole doesn't jump while an entry is in flight
  const principal = KEYS.reduce((a, k) => a + p.vaults[k].loopPrincipal, 0);
  const holeUsd = principal - Math.max(p.loop.collateralUsd - p.loop.debtUsd, KEYS.reduce((a, k) => a + p.vaults[k].loopEquityUsd, 0));
  const hollarShort = p.loop.debtUsd + KEYS.reduce((a, k) => a + p.vaults[k].mainDebt, 0);
  const exitUsd = KEYS.reduce((a, k) => a + p.vaults[k].outflowRate * size(k), 0);

  return {
    lev,
    active: KEYS,
    rates: { y, rMain, rLoop, spread, loopDiscounted: discounted },
    scale: { eventUsd, depthUsd, netting },
    costs: c,
    vaults,
    breakEven: { entryDays, roundTripDays, holeDays },
    deficit: {
      structuralBps,
      admissionHeadroomBps: p.policy.admissionBps - structuralBps,
      depositsClose: structuralBps > gate,
      closeAtLeverage: cE > 0 ? gate / (cE * 1e4) : Infinity,
      stopsAt: gate,
    },
    lark4Now: {
      holeUsd,
      holeBps: principal > 0 ? (holeUsd / principal) * 1e4 : 0,
      holeMarketUsd: holeUsd - (1 - p.market.hollarMark) * hollarShort,
    },
    exits: {
      usdPerYear: exitUsd,
      headroomShare: exitUsd > 0 ? KEYS.reduce((a, k) => a + headroom[k].share * p.vaults[k].outflowRate * size(k), 0) / exitUsd : 0,
      unwindAvoidedUsd: KEYS.reduce((a, k) => a + L * p.vaults[k].outflowRate * headroom[k].share * size(k) * p.vaults[k].bandTarget, 0),
    },
    protocol: { hollarInterest, collateralFee, lpFees, depositFees, deskSpread, incentiveCost, total, inCollateralShare: total > 0 ? collateralFee / total : 0 },
    hollar: {
      perDollar: hollarPerDollar,
      debtUsd: hollarDebt,
      rampSoldUsd: rampUsd,
      soldPerYear: KEYS.reduce((a, k) => a + vaults[k].usd.entryVolume, 0),
      boughtPerYear: KEYS.reduce((a, k) => a + vaults[k].usd.unwindVolume, 0),
      headroomUsd: p.market.hollarHeadroomUsd,
      overHeadroom: hollarPeak > p.market.hollarHeadroomUsd,
      maxTvlUsd: hollarPerDollar > 0 ? p.market.hollarHeadroomUsd / hollarPerDollar : Infinity,
    },
    external: { arbGross, arbOtherLeg, arbNet: arbGross - arbOtherLeg, solver: (p.loop.solverBps / 1e4) * KEYS.reduce((a, k) => a + vaults[k].usd.entryVolume, 0) },
    totals: {
      tvlUsd: tvlTotal,
      avgTvlUsd: growthPath.avgUsd,
      endTvlUsd: KEYS.reduce((a, k) => a + growthPath.vaults[k].endUsd, 0),
      userNet,
      userAprWeighted: growthPath.avgUsd > 0 ? userNet / growthPath.avgUsd : 0,
      primeYieldPie: KEYS.reduce((a, k) => a + vaults[k].usd.primeYield, 0),
      primeDemandUsd,
    },
    issues,
  };
}

const phi = (x: number) => {
  // Abramowitz–Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const erf = 1 - t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-(x * x) / 2);
  return 0.5 * (1 + Math.sign(x) * erf);
};

/** E[min(D, cap)] / E[D] averaged over the horizon, for a debt D that's lognormal around `debt` with the collateral's vol */
export function cappedShare(debt: number, cap: number, vol: number, years: number): number {
  if (debt <= 0) return 1;
  if (cap <= 0) return 0;
  if (vol <= 0 || years <= 0) return Math.min(1, cap / debt);
  const n = 8;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const s = vol * Math.sqrt((years * (i + 0.5)) / n);
    const d1 = (Math.log(debt / cap) + (s * s) / 2) / s;
    sum += 1 - (debt * phi(d1) - cap * phi(d1 - s)) / debt;
  }
  return sum / n;
}

/** the worse active vault's value of a per-vault metric */
export const worst = (r: ClosedResult, f: (v: VaultResult) => number): number => Math.min(...r.active.map((k) => f(r.vaults[k])));
