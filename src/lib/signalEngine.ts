import type { AssetCategory, MatchedMarketPair, PerpTicker, SpotTicker } from "./sodexClient.ts";

export type ProposalType =
  | "BASIS_CAPTURE"
  | "VWAP_MEAN_REVERSION"
  | "MOMENTUM_BREAKOUT"
  | "EQUITY_INDEX_WATCH";

export interface PairSignal {
  base: string;
  category: AssetCategory;
  spotSymbol: string | null;
  perpSymbol: string | null;
  spotLastPx: number | null;
  perpLastPx: number | null;
  spotMidPx: number | null;
  perpMidPx: number | null;
  basisBps: number | null;
  fundingRateBps: number | null;
  annualizedFundingPct: number | null;
  vwapDeviationPct: number | null;
  intradayRangePct: number | null;
  spreadBps: number | null;
  quoteVolumeUsd: number;
  changePct: number;
  liquidityScore: number;
  proposalType: ProposalType;
  recommendedSide: "BUY" | "SELL";
  recommendedMarket: "SPOT" | "PERP";
  rationale: string;
}

export interface RiskLimits {
  maxPositionUsd: number;
  maxSpreadBps: number;
  minQuoteVolumeUsd: number;
  dailyNotionalBudgetUsd: number;
  dailyUsedNotionalUsd: number;
}

export interface OrderIntent {
  symbol: string;
  marketType: "SPOT" | "PERP";
  side: "BUY" | "SELL";
  notionalUsd: number;
  spreadBps: number;
  quoteVolumeUsd: number;
  limitPrice: number;
  twoStepConfirmed: boolean;
}

export interface RiskRuleEvaluation {
  id:
    | "MAX_POSITION_USD"
    | "MAX_SPREAD_BPS"
    | "MIN_QUOTE_VOLUME_USD"
    | "DAILY_NOTIONAL_BUDGET_USD"
    | "TWO_STEP_CONFIRMED";
  label: string;
  passed: boolean;
  actual: string;
  limit: string;
  reason: string;
}

export interface SodexTestnetTicket {
  network: "sodex-testnet";
  symbol: string;
  marketType: "SPOT" | "PERP";
  side: "BUY" | "SELL";
  orderType: "LIMIT";
  notionalUsd: number;
  limitPrice: number;
  quantity: number;
  timeInForce: "GTC";
  riskStatus: "APPROVED" | "BLOCKED";
  timestamp: string;
}

export interface RiskGuardResult {
  status: "APPROVED" | "BLOCKED";
  rules: RiskRuleEvaluation[];
  violations: string[];
  testnetTicket: SodexTestnetTicket;
}

export const DEFAULT_RISK_LIMITS: RiskLimits = {
  maxPositionUsd: 5000,
  maxSpreadBps: 35,
  minQuoteVolumeUsd: 5000,
  dailyNotionalBudgetUsd: 25000,
  dailyUsedNotionalUsd: 0,
};

function toNum(val: string | number | undefined | null): number | null {
  if (val === undefined || val === null || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function getTickerMid(ticker: SpotTicker | PerpTicker | null): number | null {
  if (!ticker) return null;
  const bid = toNum(ticker.bidPx);
  const ask = toNum(ticker.askPx);
  if (bid !== null && ask !== null && bid > 0 && ask > 0) {
    return (bid + ask) / 2;
  }
  const last = toNum(ticker.lastPx);
  return last !== null && last > 0 ? last : null;
}

export function computeBasisBps(spotMid: number, perpMid: number): number {
  if (!Number.isFinite(spotMid) || !Number.isFinite(perpMid) || spotMid <= 0) {
    return 0;
  }
  return ((perpMid - spotMid) / spotMid) * 10_000;
}

export function computeVwapDeviationPct(lastPx: number, vwap: number): number {
  if (!Number.isFinite(lastPx) || !Number.isFinite(vwap) || vwap <= 0) {
    return 0;
  }
  return ((lastPx - vwap) / vwap) * 100;
}

export function computeIntradayRangePct(
  highPx: number,
  lowPx: number,
  openPx: number,
): number {
  if (
    !Number.isFinite(highPx) ||
    !Number.isFinite(lowPx) ||
    !Number.isFinite(openPx) ||
    openPx <= 0
  ) {
    return 0;
  }
  return ((highPx - lowPx) / openPx) * 100;
}

export function computeSpreadBps(bidPx: number, askPx: number): number {
  if (
    !Number.isFinite(bidPx) ||
    !Number.isFinite(askPx) ||
    bidPx <= 0 ||
    askPx <= 0 ||
    askPx < bidPx
  ) {
    return 0;
  }
  const mid = (bidPx + askPx) / 2;
  return ((askPx - bidPx) / mid) * 10_000;
}

export function computeLiquidityScore(
  quoteVolumeUsd: number,
  spreadBps: number,
): number {
  const volScore = Math.min(60, Math.log10(Math.max(1, quoteVolumeUsd) + 1) * 10);
  const spreadPenalty = Math.min(40, Math.max(0, spreadBps) * 0.8);
  const raw = Math.round(Math.max(0, Math.min(100, volScore + (40 - spreadPenalty))));
  return raw;
}

export function analyzeMarketPair(pair: MatchedMarketPair): PairSignal {
  const primaryTicker = pair.perpTicker ?? pair.spotTicker;
  const spotMidPx = getTickerMid(pair.spotTicker);
  const perpMidPx = getTickerMid(pair.perpTicker);
  const spotLastPx = toNum(pair.spotTicker?.lastPx);
  const perpLastPx = toNum(pair.perpTicker?.lastPx);

  const basisBps =
    spotMidPx !== null && perpMidPx !== null
      ? computeBasisBps(spotMidPx, perpMidPx)
      : null;

  const fundingRate = toNum(pair.perpTicker?.fundingRate);
  const fundingRateBps = fundingRate !== null ? fundingRate * 10_000 : null;
  const annualizedFundingPct =
    fundingRate !== null ? fundingRate * 3 * 365 * 100 : null;

  const lastPx = toNum(primaryTicker?.lastPx);
  const vwap = toNum(primaryTicker?.vwap);
  const vwapDeviationPct =
    lastPx !== null && vwap !== null ? computeVwapDeviationPct(lastPx, vwap) : null;

  const highPx = toNum(primaryTicker?.highPx);
  const lowPx = toNum(primaryTicker?.lowPx);
  const openPx = toNum(primaryTicker?.openPx);
  const intradayRangePct =
    highPx !== null && lowPx !== null && openPx !== null
      ? computeIntradayRangePct(highPx, lowPx, openPx)
      : null;

  const bidPx = toNum(primaryTicker?.bidPx);
  const askPx = toNum(primaryTicker?.askPx);
  const spreadBps =
    bidPx !== null && askPx !== null ? computeSpreadBps(bidPx, askPx) : null;

  const quoteVolumeUsd =
    (toNum(pair.spotTicker?.quoteVolume) ?? 0) +
    (toNum(pair.perpTicker?.quoteVolume) ?? 0);
  const changePct = toNum(primaryTicker?.changePct) ?? 0;

  const liquidityScore = computeLiquidityScore(
    quoteVolumeUsd,
    spreadBps ?? 100,
  );

  let proposalType: ProposalType = "EQUITY_INDEX_WATCH";
  let recommendedSide: "BUY" | "SELL" = "BUY";
  let recommendedMarket: "SPOT" | "PERP" = pair.perpSymbol ? "PERP" : "SPOT";
  let rationale = "Monitor cross-venue liquidity and macro catalysts.";

  if (basisBps !== null && Math.abs(basisBps) >= 8) {
    proposalType = "BASIS_CAPTURE";
    recommendedSide = basisBps > 0 ? "SELL" : "BUY";
    recommendedMarket = "PERP";
    rationale =
      basisBps > 0
        ? `Perp trades +${basisBps.toFixed(1)} bps above Spot; short perp vs spot hedge captures positive basis.`
        : `Perp trades ${basisBps.toFixed(1)} bps below Spot; long perp captures negative basis convergence.`;
  } else if (
    pair.category === "TOKENIZED_EQUITY" ||
    pair.category === "SSI_INDEX"
  ) {
    proposalType = "EQUITY_INDEX_WATCH";
    recommendedSide = (vwapDeviationPct ?? 0) >= 0 ? "BUY" : "SELL";
    recommendedMarket = pair.spotSymbol ? "SPOT" : "PERP";
    rationale =
      pair.category === "SSI_INDEX"
        ? `SSI index token active on SoDEX; cross-check constituent weights via SoSoValue /indices.`
        : `Tokenized equity (${pair.base}) active; track US session VWAP & FOMC rate sensitivity.`;
  } else if (vwapDeviationPct !== null && Math.abs(vwapDeviationPct) >= 1.5) {
    proposalType = "VWAP_MEAN_REVERSION";
    recommendedSide = vwapDeviationPct > 0 ? "SELL" : "BUY";
    rationale = `Last price is ${vwapDeviationPct >= 0 ? "+" : ""}${vwapDeviationPct.toFixed(2)}% vs 24h VWAP; mean-reversion setup.`;
  } else if (
    Math.abs(changePct) >= 2.0 ||
    (intradayRangePct !== null && intradayRangePct >= 3.0)
  ) {
    proposalType = "MOMENTUM_BREAKOUT";
    recommendedSide = changePct >= 0 ? "BUY" : "SELL";
    rationale = `24h move ${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}% with ${intradayRangePct?.toFixed(2) ?? "0.00"}% intraday range.`;
  }

  return {
    base: pair.base,
    category: pair.category,
    spotSymbol: pair.spotSymbol,
    perpSymbol: pair.perpSymbol,
    spotLastPx,
    perpLastPx,
    spotMidPx,
    perpMidPx,
    basisBps,
    fundingRateBps,
    annualizedFundingPct,
    vwapDeviationPct,
    intradayRangePct,
    spreadBps,
    quoteVolumeUsd,
    changePct,
    liquidityScore,
    proposalType,
    recommendedSide,
    recommendedMarket,
    rationale,
  };
}

export function buildSignalRadar(pairs: MatchedMarketPair[]): PairSignal[] {
  return pairs
    .map(analyzeMarketPair)
    .sort((a, b) => {
      const overlapA = a.basisBps !== null ? 1 : 0;
      const overlapB = b.basisBps !== null ? 1 : 0;
      if (overlapA !== overlapB) return overlapB - overlapA;
      return b.quoteVolumeUsd - a.quoteVolumeUsd;
    });
}

export function computeMedianBasisBps(signals: PairSignal[]): number | null {
  const values = signals
    .map((s) => s.basisBps)
    .filter((v): v is number => v !== null && Number.isFinite(v))
    .sort((a, b) => a - b);

  if (values.length === 0) return null;
  const mid = Math.floor(values.length / 2);
  if (values.length % 2 === 0) {
    return (values[mid - 1] + values[mid]) / 2;
  }
  return values[mid];
}

export function evaluateRiskGuard(
  intent: OrderIntent,
  limits: RiskLimits = DEFAULT_RISK_LIMITS,
): RiskGuardResult {
  const projectedDaily = limits.dailyUsedNotionalUsd + intent.notionalUsd;

  const rules: RiskRuleEvaluation[] = [
    {
      id: "MAX_POSITION_USD",
      label: "1. Max Position Cap (USD)",
      passed: intent.notionalUsd > 0 && intent.notionalUsd <= limits.maxPositionUsd,
      actual: `$${intent.notionalUsd.toFixed(2)}`,
      limit: `<= $${limits.maxPositionUsd.toFixed(2)}`,
      reason:
        intent.notionalUsd <= 0
          ? "Order notional must be greater than $0."
          : intent.notionalUsd > limits.maxPositionUsd
            ? `Order notional $${intent.notionalUsd.toFixed(2)} exceeds maxPositionUsd $${limits.maxPositionUsd.toFixed(2)}.`
            : "Within single-order notional cap.",
    },
    {
      id: "MAX_SPREAD_BPS",
      label: "2. Max Top-of-Book Spread (bps)",
      passed: intent.spreadBps <= limits.maxSpreadBps,
      actual: `${intent.spreadBps.toFixed(2)} bps`,
      limit: `<= ${limits.maxSpreadBps.toFixed(2)} bps`,
      reason:
        intent.spreadBps > limits.maxSpreadBps
          ? `Spread ${intent.spreadBps.toFixed(2)} bps exceeds maxSpreadBps ${limits.maxSpreadBps.toFixed(2)} bps.`
          : "Orderbook spread within execution tolerance.",
    },
    {
      id: "MIN_QUOTE_VOLUME_USD",
      label: "3. Min 24h Quote Volume (USD)",
      passed: intent.quoteVolumeUsd >= limits.minQuoteVolumeUsd,
      actual: `$${intent.quoteVolumeUsd.toFixed(0)}`,
      limit: `>= $${limits.minQuoteVolumeUsd.toFixed(0)}`,
      reason:
        intent.quoteVolumeUsd < limits.minQuoteVolumeUsd
          ? `24h quote volume $${intent.quoteVolumeUsd.toFixed(0)} is below minQuoteVolumeUsd $${limits.minQuoteVolumeUsd.toFixed(0)}.`
          : "24h liquidity meets minimum threshold.",
    },
    {
      id: "DAILY_NOTIONAL_BUDGET_USD",
      label: "4. Daily Notional Budget (USD)",
      passed: projectedDaily <= limits.dailyNotionalBudgetUsd,
      actual: `$${projectedDaily.toFixed(2)}`,
      limit: `<= $${limits.dailyNotionalBudgetUsd.toFixed(2)}`,
      reason:
        projectedDaily > limits.dailyNotionalBudgetUsd
          ? `Projected daily notional $${projectedDaily.toFixed(2)} exceeds dailyNotionalBudgetUsd $${limits.dailyNotionalBudgetUsd.toFixed(2)}.`
          : "Within daily notional risk budget.",
    },
    {
      id: "TWO_STEP_CONFIRMED",
      label: "5. Two-Step Human Confirmation",
      passed: intent.twoStepConfirmed === true,
      actual: intent.twoStepConfirmed ? "CONFIRMED" : "UNCONFIRMED",
      limit: "REQUIRED",
      reason: intent.twoStepConfirmed
        ? "Two-step execution confirmation verified."
        : "Two-step confirmation required before staging execution ticket.",
    },
  ];

  const violations = rules.filter((r) => !r.passed).map((r) => r.reason);
  const status: "APPROVED" | "BLOCKED" = violations.length === 0 ? "APPROVED" : "BLOCKED";
  const quantity =
    intent.limitPrice > 0
      ? Number((intent.notionalUsd / intent.limitPrice).toFixed(6))
      : 0;

  return {
    status,
    rules,
    violations,
    testnetTicket: {
      network: "sodex-testnet",
      symbol: intent.symbol,
      marketType: intent.marketType,
      side: intent.side,
      orderType: "LIMIT",
      notionalUsd: intent.notionalUsd,
      limitPrice: intent.limitPrice,
      quantity,
      timeInForce: "GTC",
      riskStatus: status,
      timestamp: new Date().toISOString(),
    },
  };
}
