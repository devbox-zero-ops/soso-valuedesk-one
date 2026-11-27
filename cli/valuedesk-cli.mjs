#!/usr/bin/env node
import { fetchSodexSnapshot } from "../src/lib/sodexClient.ts";
import {
  buildSignalRadar,
  computeMedianBasisBps,
  DEFAULT_RISK_LIMITS,
  evaluateRiskGuard,
} from "../src/lib/signalEngine.ts";
import { fetchSosoEndpoint } from "../src/lib/sosoValueClient.ts";

function parseArgs(argv) {
  const args = {
    network: "mainnet",
    top: 8,
    notional: 1500,
    confirm: false,
    sosoKey: process.env.SOSO_API_KEY ?? "",
    sosoEndpoint: "etfs",
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--network" && argv[i + 1]) {
      args.network = argv[i + 1] === "testnet" ? "testnet" : "mainnet";
      i += 1;
    } else if (token === "--top" && argv[i + 1]) {
      args.top = Math.max(1, Number(argv[i + 1]) || 8);
      i += 1;
    } else if (token === "--notional" && argv[i + 1]) {
      args.notional = Number(argv[i + 1]) || 1500;
      i += 1;
    } else if (token === "--confirm") {
      args.confirm = true;
    } else if (token === "--soso-key" && argv[i + 1]) {
      args.sosoKey = argv[i + 1];
      i += 1;
    } else if (token === "--soso-endpoint" && argv[i + 1]) {
      args.sosoEndpoint = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const snapshot = await fetchSodexSnapshot(opts.network);
  const signals = buildSignalRadar(snapshot.pairs);
  const medianBasis = computeMedianBasisBps(signals);

  console.log("=== ValueDesk One CLI ===");
  console.log(
    `Network: ${snapshot.network.toUpperCase()} (${snapshot.baseUrl}) | Fetched: ${snapshot.fetchedAt}`,
  );
  console.log(
    `Spot Markets: ${snapshot.stats.activeSpotMarkets} | Perp Markets: ${snapshot.stats.activePerpMarkets} | Overlaps: ${snapshot.stats.overlappingPairs} | Equities: ${snapshot.stats.tokenizedEquityCount} | SSI: ${snapshot.stats.ssiIndexCount}`,
  );
  console.log(
    `Median Basis: ${medianBasis !== null ? `${medianBasis.toFixed(2)} bps` : "N/A"} | Top 24h Vol: $${snapshot.stats.top24hQuoteVolumeUsd.toFixed(2)} (${snapshot.stats.top24hVolumeSymbol ?? "N/A"})`,
  );

  console.log(`\nTop ${opts.top} Desk Proposals:`);
  const topSignals = signals.slice(0, opts.top);
  for (const sig of topSignals) {
    const basisStr = sig.basisBps !== null ? `${sig.basisBps.toFixed(1)}bps` : "—";
    const vwapStr =
      sig.vwapDeviationPct !== null ? `${sig.vwapDeviationPct.toFixed(2)}%` : "—";
    console.log(
      `  [${sig.category}] ${sig.base.padEnd(10)} | ${sig.proposalType.padEnd(20)} | ${sig.recommendedSide} ${sig.recommendedMarket} | Basis: ${basisStr.padStart(8)} | VWAP Dev: ${vwapStr.padStart(7)} | Vol: $${Math.round(sig.quoteVolumeUsd).toLocaleString()}`,
    );
  }

  if (topSignals.length > 0) {
    const lead = topSignals[0];
    const targetSymbol =
      lead.recommendedMarket === "PERP" && lead.perpSymbol
        ? lead.perpSymbol
        : (lead.spotSymbol ?? lead.perpSymbol ?? `${lead.base}-USD`);
    const limitPrice =
      (lead.recommendedMarket === "PERP"
        ? lead.perpMidPx ?? lead.perpLastPx
        : lead.spotMidPx ?? lead.spotLastPx) ?? 1;

    const riskResult = evaluateRiskGuard(
      {
        symbol: targetSymbol,
        marketType: lead.recommendedMarket,
        side: lead.recommendedSide,
        notionalUsd: opts.notional,
        spreadBps: lead.spreadBps ?? 15,
        quoteVolumeUsd: lead.quoteVolumeUsd,
        limitPrice,
        twoStepConfirmed: opts.confirm,
      },
      DEFAULT_RISK_LIMITS,
    );

    console.log(`\n5-Rule Pre-Trade Risk Guard (${targetSymbol}): ${riskResult.status}`);
    for (const rule of riskResult.rules) {
      console.log(
        `  ${rule.passed ? "PASS" : "FAIL"} | ${rule.label}: ${rule.actual} (limit ${rule.limit})`,
      );
    }
  }

  if (opts.sosoKey) {
    console.log(`\nQuerying SoSoValue Open API v1 (${opts.sosoEndpoint})...`);
    const sosoRes = await fetchSosoEndpoint(opts.sosoEndpoint, opts.sosoKey);
    console.log(
      `SoSoValue Status: ${sosoRes.ok ? `HTTP ${sosoRes.status}` : sosoRes.error}`,
    );
  } else {
    console.log(
      "\nSoSoValue Open API v1: Skipped (pass --soso-key or set SOSO_API_KEY to query live macro/ETF feeds).",
    );
  }
}

main().catch((err) => {
  console.error("ValueDesk CLI error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
