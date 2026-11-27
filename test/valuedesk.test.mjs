import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyAssetCategory,
  extractPerpBase,
  extractSpotBase,
  matchSpotAndPerpMarkets,
} from "../src/lib/sodexClient.ts";
import {
  computeBasisBps,
  computeVwapDeviationPct,
  DEFAULT_RISK_LIMITS,
  evaluateRiskGuard,
} from "../src/lib/signalEngine.ts";
import { buildSosoRequest } from "../src/lib/sosoValueClient.ts";

test("computeBasisBps calculates positive and negative basis accurately", () => {
  const pos = computeBasisBps(100, 100.25);
  assert.equal(Number(pos.toFixed(2)), 25);

  const neg = computeBasisBps(200, 199.5);
  assert.equal(Number(neg.toFixed(2)), -25);
});

test("computeVwapDeviationPct calculates percentage deviation from VWAP", () => {
  const dev = computeVwapDeviationPct(102, 100);
  assert.equal(Number(dev.toFixed(2)), 2);

  const devNeg = computeVwapDeviationPct(98, 100);
  assert.equal(Number(devNeg.toFixed(2)), -2);
});

test("matchSpotAndPerpMarkets matches v<BASE>_vUSDC to <BASE>-USD and classifies equities & SSI", () => {
  assert.equal(extractSpotBase("vMETA_vUSDC"), "META");
  assert.equal(extractPerpBase("META-USD"), "META");
  assert.equal(classifyAssetCategory("META"), "TOKENIZED_EQUITY");
  assert.equal(classifyAssetCategory("MAG7ssi"), "SSI_INDEX");
  assert.equal(classifyAssetCategory("BTC"), "CRYPTO");

  const pairs = matchSpotAndPerpMarkets(
    [
      {
        id: 1,
        name: "vMETA_vUSDC",
        displayName: "META/USDC",
        baseCoin: "vMETA",
        quoteCoin: "vUSDC",
        pricePrecision: 2,
        tickSize: "0.01",
        quantityPrecision: 3,
        stepSize: "0.001",
        minNotional: "5",
        makerFee: "0.00035",
        takerFee: "0.00065",
        status: "TRADING",
      },
    ],
    [
      {
        symbol: "vMETA_vUSDC",
        lastPx: "600",
        lastSz: "1",
        openPx: "590",
        highPx: "605",
        lowPx: "588",
        volume: "100",
        quoteVolume: "60000",
        vwap: "595",
        change: "10",
        changePct: 1.69,
        askPx: "600.2",
        askSz: "2",
        bidPx: "599.8",
        bidSz: "2",
        openTime: 1,
        closeTime: 2,
      },
      {
        symbol: "vMAG7ssi_vUSDC",
        lastPx: "0.40",
        lastSz: "10",
        openPx: "0.39",
        highPx: "0.41",
        lowPx: "0.38",
        volume: "5000",
        quoteVolume: "2000",
        vwap: "0.395",
        change: "0.01",
        changePct: 2.56,
        askPx: "0.401",
        askSz: "100",
        bidPx: "0.399",
        bidSz: "100",
        openTime: 1,
        closeTime: 2,
      },
    ],
    [
      {
        symbol: "META-USD",
        lastPx: "601",
        lastSz: "1",
        openPx: "590",
        highPx: "606",
        lowPx: "588",
        volume: "150",
        quoteVolume: "90000",
        vwap: "596",
        change: "11",
        changePct: 1.86,
        askPx: "601.2",
        askSz: "2",
        bidPx: "600.8",
        bidSz: "2",
        openTime: 1,
        closeTime: 2,
        fundingRate: "0.0001",
        nextFundingTime: 3,
        indexPrice: "600",
        markPrice: "601",
        openInterest: "50",
      },
    ],
  );

  const meta = pairs.find((p) => p.base === "META");
  assert.ok(meta);
  assert.equal(meta.hasOverlap, true);
  assert.equal(meta.category, "TOKENIZED_EQUITY");
  assert.equal(meta.spotSymbol, "vMETA_vUSDC");
  assert.equal(meta.perpSymbol, "META-USD");

  const mag7 = pairs.find((p) => p.base === "MAG7ssi");
  assert.ok(mag7);
  assert.equal(mag7.category, "SSI_INDEX");
  assert.equal(mag7.hasOverlap, false);
});

test("evaluateRiskGuard enforces all 5 allow/block rules", () => {
  const validIntent = {
    symbol: "BTC-USD",
    marketType: "PERP",
    side: "BUY",
    notionalUsd: 2000,
    spreadBps: 10,
    quoteVolumeUsd: 50000,
    limitPrice: 95000,
    twoStepConfirmed: true,
  };

  const approved = evaluateRiskGuard(validIntent, DEFAULT_RISK_LIMITS);
  assert.equal(approved.status, "APPROVED");
  assert.equal(approved.violations.length, 0);
  assert.equal(approved.testnetTicket.riskStatus, "APPROVED");

  // Rule 1: maxPositionUsd
  const r1 = evaluateRiskGuard(
    { ...validIntent, notionalUsd: 6000 },
    DEFAULT_RISK_LIMITS,
  );
  assert.equal(r1.status, "BLOCKED");
  assert.equal(r1.rules[0].passed, false);

  // Rule 2: maxSpreadBps
  const r2 = evaluateRiskGuard(
    { ...validIntent, spreadBps: 50 },
    DEFAULT_RISK_LIMITS,
  );
  assert.equal(r2.status, "BLOCKED");
  assert.equal(r2.rules[1].passed, false);

  // Rule 3: minQuoteVolumeUsd
  const r3 = evaluateRiskGuard(
    { ...validIntent, quoteVolumeUsd: 1200 },
    DEFAULT_RISK_LIMITS,
  );
  assert.equal(r3.status, "BLOCKED");
  assert.equal(r3.rules[2].passed, false);

  // Rule 4: dailyNotionalBudgetUsd
  const r4 = evaluateRiskGuard(validIntent, {
    ...DEFAULT_RISK_LIMITS,
    dailyUsedNotionalUsd: 24000,
  });
  assert.equal(r4.status, "BLOCKED");
  assert.equal(r4.rules[3].passed, false);

  // Rule 5: twoStepConfirmed
  const r5 = evaluateRiskGuard(
    { ...validIntent, twoStepConfirmed: false },
    DEFAULT_RISK_LIMITS,
  );
  assert.equal(r5.status, "BLOCKED");
  assert.equal(r5.rules[4].passed, false);
});

test("buildSosoRequest constructs typed SoSoValue Open API v1 requests with x-soso-api-key", () => {
  const req = buildSosoRequest("index-constituents", "test-session-key", {
    ticker: "MAG7",
  });
  assert.equal(
    req.url,
    "https://openapi.sosovalue.com/openapi/v1/indices/MAG7/constituents",
  );
  assert.equal(req.headers["x-soso-api-key"], "test-session-key");
  assert.ok(req.curlPreview.includes("<YOUR_SOSO_API_KEY>"));
  assert.ok(!req.curlPreview.includes("test-session-key"));
});
