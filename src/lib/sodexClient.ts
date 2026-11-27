export type SodexNetwork = "mainnet" | "testnet";

export const SODEX_ENDPOINTS: Record<SodexNetwork, string> = {
  mainnet: "https://mainnet-gw.sodex.dev/api/v1",
  testnet: "https://testnet-gw.sodex.dev/api/v1",
};

export interface SpotSymbolInfo {
  id: number;
  name: string;
  displayName: string;
  baseCoin: string;
  quoteCoin: string;
  pricePrecision: number;
  tickSize: string;
  quantityPrecision: number;
  stepSize: string;
  minNotional: string;
  makerFee: string;
  takerFee: string;
  status: string;
}

export interface SpotTicker {
  symbol: string;
  lastPx: string;
  lastSz: string;
  openPx: string;
  highPx: string;
  lowPx: string;
  volume: string;
  quoteVolume: string;
  vwap: string;
  change: string;
  changePct: number;
  askPx: string;
  askSz: string;
  bidPx: string;
  bidSz: string;
  openTime: number;
  closeTime: number;
}

export interface PerpTicker extends SpotTicker {
  fundingRate: string;
  nextFundingTime: number;
  indexPrice: string;
  markPrice: string;
  openInterest: string;
}

export interface SodexEnvelope<T> {
  code: number;
  timestamp: number;
  data: T;
}

export type AssetCategory = "CRYPTO" | "TOKENIZED_EQUITY" | "SSI_INDEX";

export interface MatchedMarketPair {
  base: string;
  category: AssetCategory;
  spotSymbol: string | null;
  spotDisplayName: string | null;
  perpSymbol: string | null;
  spotSymbolInfo: SpotSymbolInfo | null;
  spotTicker: SpotTicker | null;
  perpTicker: PerpTicker | null;
  hasOverlap: boolean;
}

export interface SodexSnapshot {
  network: SodexNetwork;
  baseUrl: string;
  fetchedAt: string;
  spotSymbols: SpotSymbolInfo[];
  spotTickers: SpotTicker[];
  perpTickers: PerpTicker[];
  pairs: MatchedMarketPair[];
  stats: {
    activeSpotMarkets: number;
    activePerpMarkets: number;
    overlappingPairs: number;
    tokenizedEquityCount: number;
    ssiIndexCount: number;
    top24hQuoteVolumeUsd: number;
    top24hVolumeSymbol: string | null;
  };
}

const TOKENIZED_EQUITY_BASES = new Set([
  "AAPL",
  "MSFT",
  "NVDA",
  "GOOGL",
  "GOOG",
  "AMZN",
  "META",
  "TSLA",
  "NFLX",
  "AMD",
  "COIN",
  "MSTR",
  "HOOD",
  "SPY",
  "QQQ",
  "PLTR",
  "INTC",
  "AVGO",
  "ORCL",
  "CRM",
  "TSM",
  "BABA",
  "CRCL",
  "FIG",
  "ARM",
  "SMCI",
  "UNH",
  "LLY",
  "XOM",
  "JPM",
  "V",
  "MA",
  "DIS",
  "UBER",
  "ABNB",
  "SNOW",
  "SHOP",
  "PYPL",
  "SOFI",
  "GME",
  "MARA",
  "RIOT",
]);

export function extractSpotBase(spotSymbol: string): string {
  const [rawBase = spotSymbol] = spotSymbol.split("_");
  if (rawBase.startsWith("v") && rawBase.length > 1) {
    return rawBase.slice(1);
  }
  return rawBase;
}

export function extractPerpBase(perpSymbol: string): string {
  const [rawBase = perpSymbol] = perpSymbol.split("-");
  return rawBase;
}

export function classifyAssetCategory(base: string): AssetCategory {
  const upper = base.toUpperCase();
  if (upper.endsWith("SSI") || upper.includes("SSI")) {
    return "SSI_INDEX";
  }
  if (TOKENIZED_EQUITY_BASES.has(upper)) {
    return "TOKENIZED_EQUITY";
  }
  return "CRYPTO";
}

export function matchSpotAndPerpMarkets(
  spotSymbols: SpotSymbolInfo[],
  spotTickers: SpotTicker[],
  perpTickers: PerpTicker[],
): MatchedMarketPair[] {
  const symbolInfoByBase = new Map<string, SpotSymbolInfo>();
  for (const info of spotSymbols) {
    const base = extractSpotBase(info.name);
    symbolInfoByBase.set(base.toUpperCase(), info);
  }

  const spotByBase = new Map<string, SpotTicker>();
  for (const ticker of spotTickers) {
    const base = extractSpotBase(ticker.symbol);
    spotByBase.set(base.toUpperCase(), ticker);
  }

  const perpByBase = new Map<string, PerpTicker>();
  for (const ticker of perpTickers) {
    const base = extractPerpBase(ticker.symbol);
    perpByBase.set(base.toUpperCase(), ticker);
  }

  const allBases = new Set<string>([
    ...spotByBase.keys(),
    ...perpByBase.keys(),
  ]);

  const pairs: MatchedMarketPair[] = [];
  for (const baseKey of allBases) {
    const spotTicker = spotByBase.get(baseKey) ?? null;
    const perpTicker = perpByBase.get(baseKey) ?? null;
    const spotInfo = symbolInfoByBase.get(baseKey) ?? null;

    const canonicalBase = spotTicker
      ? extractSpotBase(spotTicker.symbol)
      : perpTicker
        ? extractPerpBase(perpTicker.symbol)
        : baseKey;

    pairs.push({
      base: canonicalBase,
      category: classifyAssetCategory(canonicalBase),
      spotSymbol: spotTicker?.symbol ?? spotInfo?.name ?? null,
      spotDisplayName: spotInfo?.displayName ?? (spotTicker ? `${canonicalBase}/USDC` : null),
      perpSymbol: perpTicker?.symbol ?? null,
      spotSymbolInfo: spotInfo,
      spotTicker,
      perpTicker,
      hasOverlap: Boolean(spotTicker && perpTicker),
    });
  }

  return pairs.sort((a, b) => {
    const volA =
      Number(a.spotTicker?.quoteVolume ?? 0) + Number(a.perpTicker?.quoteVolume ?? 0);
    const volB =
      Number(b.spotTicker?.quoteVolume ?? 0) + Number(b.perpTicker?.quoteVolume ?? 0);
    return volB - volA;
  });
}

async function fetchJson<T>(url: string, fetchFn: typeof fetch): Promise<T> {
  const response = await fetchFn(url, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`SoDEX HTTP ${response.status} for ${url}`);
  }
  const payload = (await response.json()) as SodexEnvelope<T>;
  if (payload.code !== 0) {
    throw new Error(`SoDEX API code ${payload.code} for ${url}`);
  }
  return payload.data;
}

export async function fetchSodexSnapshot(
  network: SodexNetwork = "mainnet",
  fetchFn: typeof fetch = fetch,
): Promise<SodexSnapshot> {
  const baseUrl = SODEX_ENDPOINTS[network];
  const [spotSymbols, spotTickers, perpTickers] = await Promise.all([
    fetchJson<SpotSymbolInfo[]>(`${baseUrl}/spot/markets/symbols`, fetchFn),
    fetchJson<SpotTicker[]>(`${baseUrl}/spot/markets/tickers`, fetchFn),
    fetchJson<PerpTicker[]>(`${baseUrl}/perps/markets/tickers`, fetchFn),
  ]);

  const pairs = matchSpotAndPerpMarkets(spotSymbols, spotTickers, perpTickers);

  let top24hQuoteVolumeUsd = 0;
  let top24hVolumeSymbol: string | null = null;
  for (const ticker of [...spotTickers, ...perpTickers]) {
    const qv = Number(ticker.quoteVolume);
    if (Number.isFinite(qv) && qv > top24hQuoteVolumeUsd) {
      top24hQuoteVolumeUsd = qv;
      top24hVolumeSymbol = ticker.symbol;
    }
  }

  return {
    network,
    baseUrl,
    fetchedAt: new Date().toISOString(),
    spotSymbols,
    spotTickers,
    perpTickers,
    pairs,
    stats: {
      activeSpotMarkets: spotTickers.length,
      activePerpMarkets: perpTickers.length,
      overlappingPairs: pairs.filter((p) => p.hasOverlap).length,
      tokenizedEquityCount: pairs.filter((p) => p.category === "TOKENIZED_EQUITY").length,
      ssiIndexCount: pairs.filter((p) => p.category === "SSI_INDEX").length,
      top24hQuoteVolumeUsd,
      top24hVolumeSymbol,
    },
  };
}
