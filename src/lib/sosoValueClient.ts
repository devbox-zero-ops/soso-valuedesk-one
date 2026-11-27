export const SOSOVALUE_OPENAPI_BASE = "https://openapi.sosovalue.com/openapi/v1";

export type SosoEndpointId =
  | "etfs"
  | "etfs-summary-history"
  | "indices"
  | "index-constituents"
  | "sector-spotlight"
  | "hot-news"
  | "fomc-probabilities";

export interface SosoEndpointSpec {
  id: SosoEndpointId;
  label: string;
  pathTemplate: string;
  description: string;
  requiresTicker?: boolean;
  defaultParams?: Record<string, string>;
}

export const SOSO_ENDPOINT_SPECS: SosoEndpointSpec[] = [
  {
    id: "etfs",
    label: "Crypto ETFs Snapshot",
    pathTemplate: "/etfs",
    description: "Spot BTC/ETH/SOL ETF net inflows, AUM, and daily volume.",
    defaultParams: { type: "us-btc-spot" },
  },
  {
    id: "etfs-summary-history",
    label: "ETF Summary History",
    pathTemplate: "/etfs/summary-history",
    description: "Historical daily ETF netflow series for macro regime tracking.",
    defaultParams: { type: "us-btc-spot", limit: "30" },
  },
  {
    id: "indices",
    label: "SSI Indices",
    pathTemplate: "/indices",
    description: "SoSoValue Index (SSI) family benchmarks (MAG7.ssi, DEFI.ssi, etc.).",
  },
  {
    id: "index-constituents",
    label: "SSI Index Constituents",
    pathTemplate: "/indices/{ticker}/constituents",
    description: "Underlying token weights and rebalance metrics for an SSI index.",
    requiresTicker: true,
    defaultParams: { ticker: "MAG7" },
  },
  {
    id: "sector-spotlight",
    label: "Sector Spotlight",
    pathTemplate: "/currencies/sector-spotlight",
    description: "Top performing crypto sectors by 24h return and market cap.",
  },
  {
    id: "hot-news",
    label: "Hot News Feed",
    pathTemplate: "/feeds/hot-news",
    description: "Curated institutional crypto & macro headlines.",
    defaultParams: { pageSize: "10" },
  },
  {
    id: "fomc-probabilities",
    label: "FOMC Rate Probabilities",
    pathTemplate: "/macro/fomc-target-rate-probabilities",
    description: "Implied Fed target rate probabilities for macro rate hedging.",
  },
];

export interface BuiltSosoRequest {
  endpointId: SosoEndpointId;
  url: string;
  method: "GET";
  headers: Record<string, string>;
  curlPreview: string;
  tsPreview: string;
}

export interface SosoApiResponse<T = unknown> {
  ok: boolean;
  status: number;
  endpointId: SosoEndpointId;
  url: string;
  data: T | null;
  error?: string;
  fetchedAt: string;
}

export function resolveSosoPath(
  spec: SosoEndpointSpec,
  params: Record<string, string> = {},
): string {
  let path = spec.pathTemplate;
  const query = new URLSearchParams();
  const merged = { ...(spec.defaultParams ?? {}), ...params };

  for (const [key, rawValue] of Object.entries(merged)) {
    const value = rawValue.trim();
    if (!value) continue;
    const placeholder = `{${key}}`;
    if (path.includes(placeholder)) {
      path = path.replace(placeholder, encodeURIComponent(value));
    } else {
      query.set(key, value);
    }
  }

  if (path.includes("{ticker}")) {
    path = path.replace("{ticker}", "MAG7");
  }

  const qs = query.toString();
  return qs ? `${SOSOVALUE_OPENAPI_BASE}${path}?${qs}` : `${SOSOVALUE_OPENAPI_BASE}${path}`;
}

export function buildSosoRequest(
  endpointId: SosoEndpointId,
  apiKey: string,
  params: Record<string, string> = {},
): BuiltSosoRequest {
  const spec = SOSO_ENDPOINT_SPECS.find((item) => item.id === endpointId);
  if (!spec) {
    throw new Error(`Unknown SoSoValue endpoint: ${endpointId}`);
  }

  const url = resolveSosoPath(spec, params);
  const trimmedKey = apiKey.trim();

  const headers: Record<string, string> = {
    Accept: "application/json",
    "x-soso-api-key": trimmedKey,
  };

  const previewKey = "<YOUR_SOSO_API_KEY>";
  const curlPreview = [
    `curl -sS "${url}" \\`,
    `  -H "Accept: application/json" \\`,
    `  -H "x-soso-api-key: ${previewKey}"`,
  ].join("\n");

  const tsPreview = [
    `const res = await fetch("${url}", {`,
    `  method: "GET",`,
    `  headers: {`,
    `    "Accept": "application/json",`,
    `    "x-soso-api-key": process.env.SOSO_API_KEY ?? "${previewKey}",`,
    `  },`,
    `});`,
    `const payload = await res.json();`,
  ].join("\n");

  return {
    endpointId,
    url,
    method: "GET",
    headers,
    curlPreview,
    tsPreview,
  };
}

export async function fetchSosoEndpoint<T = unknown>(
  endpointId: SosoEndpointId,
  apiKey: string,
  params: Record<string, string> = {},
  fetchFn: typeof fetch = fetch,
): Promise<SosoApiResponse<T>> {
  const trimmedKey = apiKey.trim();
  const req = buildSosoRequest(endpointId, trimmedKey, params);
  const fetchedAt = new Date().toISOString();

  if (!trimmedKey) {
    return {
      ok: false,
      status: 0,
      endpointId,
      url: req.url,
      data: null,
      error: "Session API key required (x-soso-api-key).",
      fetchedAt,
    };
  }

  try {
    const response = await fetchFn(req.url, {
      method: req.method,
      headers: req.headers,
    });
    const text = await response.text();
    let parsed: T | null = null;
    try {
      parsed = JSON.parse(text) as T;
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        endpointId,
        url: req.url,
        data: parsed,
        error: `SoSoValue HTTP ${response.status}`,
        fetchedAt,
      };
    }

    return {
      ok: true,
      status: response.status,
      endpointId,
      url: req.url,
      data: parsed,
      fetchedAt,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      endpointId,
      url: req.url,
      data: null,
      error: err instanceof Error ? err.message : "Network request failed",
      fetchedAt,
    };
  }
}
