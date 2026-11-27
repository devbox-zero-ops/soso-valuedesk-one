import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");
const OUTPUT_PATH = path.join(PROJECT_ROOT, "live-snapshot.json");
const SECRETS_PATH = path.resolve("e:\\ai赚钱\\.secrets\\accounts.json");

const SODEX_ENVS = {
  mainnet: {
    baseUrl: "https://mainnet-gw.sodex.dev",
    spotSymbols: "https://mainnet-gw.sodex.dev/api/v1/spot/markets/symbols",
    spotTickers: "https://mainnet-gw.sodex.dev/api/v1/spot/markets/tickers",
    perpsTickers: "https://mainnet-gw.sodex.dev/api/v1/perps/markets/tickers",
  },
  testnet: {
    baseUrl: "https://testnet-gw.sodex.dev",
    spotSymbols: "https://testnet-gw.sodex.dev/api/v1/spot/markets/symbols",
    spotTickers: "https://testnet-gw.sodex.dev/api/v1/spot/markets/tickers",
    perpsTickers: "https://testnet-gw.sodex.dev/api/v1/perps/markets/tickers",
  },
};

const TOKENIZED_EQUITY_BASES = new Set([
  "AAPL",
  "AMD",
  "AMZN",
  "BABA",
  "COIN",
  "CRCL",
  "EWY",
  "GLD",
  "GOOGL",
  "HOOD",
  "INTC",
  "META",
  "MSFT",
  "MSTR",
  "MU",
  "NFLX",
  "NVDA",
  "ORCL",
  "PLTR",
  "QQQ",
  "SLV",
  "SPY",
  "STRC",
  "TSLA",
  "TSM",
]);

function toNum(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function round(value, decimals = 4) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

async function fetchJson(url, options = {}) {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(15000),
      headers: {
        accept: "application/json",
        ...(options.headers || {}),
      },
    });
    const latencyMs = Date.now() - started;
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return {
      ok: res.ok,
      status: res.status,
      latencyMs,
      json,
      error: res.ok ? null : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: null,
      latencyMs: Date.now() - started,
      json: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function extractBaseFromSpot(symbol) {
  const m = /^v([A-Za-z0-9]+)_vUSDC$/i.exec(String(symbol || ""));
  return m ? m[1].toUpperCase() : null;
}

function extractBaseFromPerp(symbol) {
  const m = /^([A-Za-z0-9]+)-USD$/i.exec(String(symbol || ""));
  return m ? m[1].toUpperCase() : null;
}

function analyzeSodexEnv(envName, spotSymbolsRes, spotTickersRes, perpsTickersRes) {
  const spotSymbols = Array.isArray(spotSymbolsRes.json?.data) ? spotSymbolsRes.json.data : [];
  const spotTickers = Array.isArray(spotTickersRes.json?.data) ? spotTickersRes.json.data : [];
  const perpsTickers = Array.isArray(perpsTickersRes.json?.data) ? perpsTickersRes.json.data : [];

  const spotSymbolMeta = new Map();
  for (const item of spotSymbols) {
    if (item?.name) spotSymbolMeta.set(item.name, item);
  }

  const spotByBase = new Map();
  for (const t of spotTickers) {
    const base = extractBaseFromSpot(t?.symbol);
    if (base) spotByBase.set(base, t);
  }

  const perpByBase = new Map();
  for (const t of perpsTickers) {
    const base = extractBaseFromPerp(t?.symbol);
    if (base) perpByBase.set(base, t);
  }

  const overlappingPairs = [];
  for (const [base, spot] of spotByBase.entries()) {
    const perp = perpByBase.get(base);
    if (!perp) continue;

    const spotLastPx = toNum(spot.lastPx);
    const spotVwap = toNum(spot.vwap);
    const spotQuoteVolume = toNum(spot.quoteVolume) ?? 0;

    const perpLastPx = toNum(perp.lastPx);
    const perpMarkPx = toNum(perp.markPrice);
    const perpIndexPx = toNum(perp.indexPrice);
    const perpVwap = toNum(perp.vwap);
    const perpQuoteVolume = toNum(perp.quoteVolume) ?? 0;

    const basisBps =
      spotLastPx && perpLastPx && spotLastPx > 0
        ? round(((perpLastPx - spotLastPx) / spotLastPx) * 10000, 2)
        : null;

    const markBasisBps =
      spotLastPx && perpMarkPx && spotLastPx > 0
        ? round(((perpMarkPx - spotLastPx) / spotLastPx) * 10000, 2)
        : null;

    const spotVwapDevPct =
      spotLastPx && spotVwap && spotVwap > 0
        ? round(((spotLastPx - spotVwap) / spotVwap) * 100, 4)
        : null;

    const perpVwapDevPct =
      perpLastPx && perpVwap && perpVwap > 0
        ? round(((perpLastPx - perpVwap) / perpVwap) * 100, 4)
        : null;

    overlappingPairs.push({
      base,
      spotSymbol: spot.symbol,
      perpSymbol: perp.symbol,
      isTokenizedEquity: TOKENIZED_EQUITY_BASES.has(base),
      spotLastPx,
      perpLastPx,
      perpMarkPx,
      perpIndexPx,
      basisBps,
      absBasisBps: basisBps !== null ? Math.abs(basisBps) : null,
      markBasisBps,
      spotVwapDevPct,
      perpVwapDevPct,
      spotQuoteVolume24h: round(spotQuoteVolume, 2),
      perpQuoteVolume24h: round(perpQuoteVolume, 2),
      combinedQuoteVolume24h: round(spotQuoteVolume + perpQuoteVolume, 2),
      fundingRate: toNum(perp.fundingRate),
      openInterest: toNum(perp.openInterest),
    });
  }

  overlappingPairs.sort((a, b) => (b.absBasisBps ?? -1) - (a.absBasisBps ?? -1));

  const topBasisSpreads = overlappingPairs
    .filter((p) => p.basisBps !== null)
    .slice(0, 10);

  const tokenizedEquities = [];
  const seenEquityBases = new Set();

  for (const item of spotSymbols) {
    const base = extractBaseFromSpot(item?.name);
    if (!base || !TOKENIZED_EQUITY_BASES.has(base) || seenEquityBases.has(base)) continue;
    seenEquityBases.add(base);
    const ticker = spotByBase.get(base);
    const perp = perpByBase.get(base);
    const spotLastPx = toNum(ticker?.lastPx);
    const spotVwap = toNum(ticker?.vwap);
    tokenizedEquities.push({
      base,
      spotSymbol: item.name,
      displayName: item.displayName || `${base}/USDC`,
      status: item.status || null,
      hasPerpPair: Boolean(perp),
      perpSymbol: perp?.symbol || null,
      spotLastPx,
      spotVwapDevPct:
        spotLastPx && spotVwap && spotVwap > 0
          ? round(((spotLastPx - spotVwap) / spotVwap) * 100, 4)
          : null,
      spotQuoteVolume24h: round(toNum(ticker?.quoteVolume) ?? 0, 2),
      spotChangePct24h: round(toNum(ticker?.changePct), 4),
    });
  }

  for (const [base, ticker] of spotByBase.entries()) {
    if (!TOKENIZED_EQUITY_BASES.has(base) || seenEquityBases.has(base)) continue;
    seenEquityBases.add(base);
    const meta = spotSymbolMeta.get(ticker.symbol);
    const perp = perpByBase.get(base);
    const spotLastPx = toNum(ticker?.lastPx);
    const spotVwap = toNum(ticker?.vwap);
    tokenizedEquities.push({
      base,
      spotSymbol: ticker.symbol,
      displayName: meta?.displayName || `${base}/USDC`,
      status: meta?.status || null,
      hasPerpPair: Boolean(perp),
      perpSymbol: perp?.symbol || null,
      spotLastPx,
      spotVwapDevPct:
        spotLastPx && spotVwap && spotVwap > 0
          ? round(((spotLastPx - spotVwap) / spotVwap) * 100, 4)
          : null,
      spotQuoteVolume24h: round(toNum(ticker?.quoteVolume) ?? 0, 2),
      spotChangePct24h: round(toNum(ticker?.changePct), 4),
    });
  }

  tokenizedEquities.sort((a, b) => (b.spotQuoteVolume24h ?? 0) - (a.spotQuoteVolume24h ?? 0));

  return {
    environment: envName,
    endpoints: {
      spotSymbols: {
        status: spotSymbolsRes.status,
        ok: spotSymbolsRes.ok,
        latencyMs: spotSymbolsRes.latencyMs,
        error: spotSymbolsRes.error,
      },
      spotTickers: {
        status: spotTickersRes.status,
        ok: spotTickersRes.ok,
        latencyMs: spotTickersRes.latencyMs,
        error: spotTickersRes.error,
      },
      perpsTickers: {
        status: perpsTickersRes.status,
        ok: perpsTickersRes.ok,
        latencyMs: perpsTickersRes.latencyMs,
        error: perpsTickersRes.error,
      },
    },
    counts: {
      spotSymbols: spotSymbols.length,
      spotTickers: spotTickers.length,
      perpsTickers: perpsTickers.length,
      overlappingPairs: overlappingPairs.length,
      tokenizedEquities: tokenizedEquities.length,
    },
    overlappingPairs,
    topBasisSpreads,
    tokenizedEquities,
  };
}

async function readSosovalueKey() {
  try {
    const raw = await readFile(SECRETS_PATH, "utf8");
    const parsed = JSON.parse(raw);
    const entry = parsed?.sosovalue;
    if (!entry) return null;
    if (typeof entry === "string" && entry.trim()) return entry.trim();
    const candidate = entry.api_key || entry.apiKey || entry.key || entry.token;
    return typeof candidate === "string" && candidate.trim() ? candidate.trim() : null;
  } catch {
    return null;
  }
}

async function probeSosovalue() {
  const apiKey = await readSosovalueKey();
  const etfsUrl = "https://openapi.sosovalue.com/openapi/v1/etfs";
  const indicesUrl = "https://openapi.sosovalue.com/openapi/v1/indices";

  if (apiKey) {
    const [etfsRes, indicesRes] = await Promise.all([
      fetchJson(etfsUrl, { headers: { "x-soso-api-key": apiKey } }),
      fetchJson(indicesUrl, { headers: { "x-soso-api-key": apiKey } }),
    ]);
    return {
      keyConfigured: true,
      expectedAuthSchema: {
        header: "x-soso-api-key",
        type: "string",
        required: true,
      },
      endpoints: {
        etfs: {
          url: etfsUrl,
          reachable: etfsRes.status !== null,
          httpStatus: etfsRes.status,
          ok: etfsRes.ok,
          latencyMs: etfsRes.latencyMs,
          responseCode: etfsRes.json?.code ?? null,
          responseMessage: etfsRes.json?.message ?? etfsRes.error,
        },
        indices: {
          url: indicesUrl,
          reachable: indicesRes.status !== null,
          httpStatus: indicesRes.status,
          ok: indicesRes.ok,
          latencyMs: indicesRes.latencyMs,
          responseCode: indicesRes.json?.code ?? null,
          responseMessage: indicesRes.json?.message ?? indicesRes.error,
        },
      },
    };
  }

  const unauthRes = await fetchJson(etfsUrl);
  return {
    keyConfigured: false,
    expectedAuthSchema: {
      header: "x-soso-api-key",
      type: "string",
      required: true,
      note: "Required by SoSoValue OpenAPI; unauthenticated requests return HTTP 401 with code 400101.",
    },
    endpoints: {
      etfs: {
        url: etfsUrl,
        reachable: unauthRes.status !== null,
        httpStatus: unauthRes.status,
        ok: unauthRes.ok,
        latencyMs: unauthRes.latencyMs,
        responseCode: unauthRes.json?.code ?? null,
        responseMessage: unauthRes.json?.message ?? unauthRes.error,
      },
    },
  };
}

async function main() {
  const [
    mnSpotSymbols,
    mnSpotTickers,
    mnPerpsTickers,
    tnSpotSymbols,
    tnSpotTickers,
    tnPerpsTickers,
    sosovalueOpenApi,
  ] = await Promise.all([
    fetchJson(SODEX_ENVS.mainnet.spotSymbols),
    fetchJson(SODEX_ENVS.mainnet.spotTickers),
    fetchJson(SODEX_ENVS.mainnet.perpsTickers),
    fetchJson(SODEX_ENVS.testnet.spotSymbols),
    fetchJson(SODEX_ENVS.testnet.spotTickers),
    fetchJson(SODEX_ENVS.testnet.perpsTickers),
    probeSosovalue(),
  ]);

  const mainnet = analyzeSodexEnv("mainnet", mnSpotSymbols, mnSpotTickers, mnPerpsTickers);
  const testnet = analyzeSodexEnv("testnet", tnSpotSymbols, tnSpotTickers, tnPerpsTickers);

  const snapshot = {
    generatedAt: new Date().toISOString(),
    project: "ValueDesk One",
    sodex: {
      mainnet,
      testnet: {
        environment: testnet.environment,
        endpoints: testnet.endpoints,
        counts: testnet.counts,
        topBasisSpreads: testnet.topBasisSpreads,
        tokenizedEquities: testnet.tokenizedEquities,
      },
    },
    sosovalueOpenApi,
  };

  await writeFile(OUTPUT_PATH, JSON.stringify(snapshot, null, 2) + "\n", "utf8");

  console.log(
    JSON.stringify(
      {
        outputPath: OUTPUT_PATH,
        generatedAt: snapshot.generatedAt,
        mainnetCounts: mainnet.counts,
        testnetCounts: testnet.counts,
        topMainnetBasis: mainnet.topBasisSpreads.slice(0, 5).map((p) => ({
          base: p.base,
          basisBps: p.basisBps,
          spotLastPx: p.spotLastPx,
          perpLastPx: p.perpLastPx,
          combinedQuoteVolume24h: p.combinedQuoteVolume24h,
        })),
        tokenizedEquitiesSample: mainnet.tokenizedEquities.slice(0, 8).map((e) => ({
          base: e.base,
          spotSymbol: e.spotSymbol,
          spotLastPx: e.spotLastPx,
          hasPerpPair: e.hasPerpPair,
        })),
        sosovalueOpenApi,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("probe-live-feeds failed:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
