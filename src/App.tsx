import { useCallback, useEffect, useMemo, useState } from "react";
import {
  fetchSodexSnapshot,
  type SodexNetwork,
  type SodexSnapshot,
} from "./lib/sodexClient.ts";
import {
  buildSignalRadar,
  computeMedianBasisBps,
  DEFAULT_RISK_LIMITS,
  evaluateRiskGuard,
  type OrderIntent,
  type PairSignal,
  type RiskLimits,
} from "./lib/signalEngine.ts";
import {
  buildSosoRequest,
  fetchSosoEndpoint,
  SOSO_ENDPOINT_SPECS,
  type SosoApiResponse,
  type SosoEndpointId,
} from "./lib/sosoValueClient.ts";

type CategoryFilter = "ALL" | "OVERLAP" | "CRYPTO" | "TOKENIZED_EQUITY" | "SSI_INDEX";

function fmtUsd(val: number | null, decimals = 2): string {
  if (val === null || !Number.isFinite(val)) return "—";
  if (val > 0 && val < 0.01) return `$${val.toFixed(6)}`;
  return `$${val.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function fmtCompactUsd(val: number): string {
  if (!Number.isFinite(val)) return "$0";
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(0)}`;
}

export default function App() {
  const [network, setNetwork] = useState<SodexNetwork>("mainnet");
  const [snapshot, setSnapshot] = useState<SodexSnapshot | null>(null);
  const [loadingSodex, setLoadingSodex] = useState(false);
  const [sodexError, setSodexError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBase, setSelectedBase] = useState<string | null>(null);

  // Risk Guard & Order Execution Desk
  const [riskLimits, setRiskLimits] = useState<RiskLimits>(DEFAULT_RISK_LIMITS);
  const [orderIntent, setOrderIntent] = useState<OrderIntent>({
    symbol: "BTC-USD",
    marketType: "PERP",
    side: "BUY",
    notionalUsd: 1500,
    spreadBps: 4.5,
    quoteVolumeUsd: 250000,
    limitPrice: 95000,
    twoStepConfirmed: false,
  });
  const [copiedTicket, setCopiedTicket] = useState(false);

  // SoSoValue BYOK Intelligence Studio (session-only memory state)
  const [sosoApiKey, setSosoApiKey] = useState("");
  const [sosoEndpoint, setSosoEndpoint] = useState<SosoEndpointId>("etfs");
  const [sosoParamType, setSosoParamType] = useState("us-btc-spot");
  const [sosoParamTicker, setSosoParamTicker] = useState("MAG7");
  const [sosoPreviewMode, setSosoPreviewMode] = useState<"curl" | "ts">("curl");
  const [sosoLoading, setSosoLoading] = useState(false);
  const [sosoResponse, setSosoResponse] = useState<SosoApiResponse | null>(null);

  const loadSodex = useCallback(async (targetNetwork: SodexNetwork) => {
    setLoadingSodex(true);
    setSodexError(null);
    try {
      const data = await fetchSodexSnapshot(targetNetwork);
      setSnapshot(data);
    } catch (err) {
      setSodexError(err instanceof Error ? err.message : "Failed to fetch SoDEX feeds");
    } finally {
      setLoadingSodex(false);
    }
  }, []);

  useEffect(() => {
    void loadSodex(network);
  }, [network, loadSodex]);

  const signals = useMemo(() => {
    if (!snapshot) return [];
    return buildSignalRadar(snapshot.pairs);
  }, [snapshot]);

  const medianBasisBps = useMemo(() => computeMedianBasisBps(signals), [signals]);

  const filteredSignals = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return signals.filter((sig) => {
      if (categoryFilter === "OVERLAP" && sig.basisBps === null) return false;
      if (
        categoryFilter !== "ALL" &&
        categoryFilter !== "OVERLAP" &&
        sig.category !== categoryFilter
      ) {
        return false;
      }
      if (q && !sig.base.toUpperCase().includes(q)) return false;
      return true;
    });
  }, [signals, categoryFilter, searchQuery]);

  const stageSignal = useCallback((sig: PairSignal) => {
    setSelectedBase(sig.base);
    const usePerp = sig.recommendedMarket === "PERP" && sig.perpSymbol;
    const targetSymbol = usePerp
      ? sig.perpSymbol!
      : (sig.spotSymbol ?? sig.perpSymbol ?? `${sig.base}-USD`);
    const targetPrice =
      (usePerp ? sig.perpMidPx ?? sig.perpLastPx : sig.spotMidPx ?? sig.spotLastPx) ?? 1;

    setOrderIntent({
      symbol: targetSymbol,
      marketType: usePerp ? "PERP" : "SPOT",
      side: sig.recommendedSide,
      notionalUsd: Math.min(riskLimits.maxPositionUsd, 1500),
      spreadBps: Number((sig.spreadBps ?? 12).toFixed(2)),
      quoteVolumeUsd: Math.round(sig.quoteVolumeUsd),
      limitPrice: Number(targetPrice.toPrecision(6)),
      twoStepConfirmed: false,
    });
    setCopiedTicket(false);
  }, [riskLimits.maxPositionUsd]);

  useEffect(() => {
    if (!selectedBase && signals.length > 0) {
      stageSignal(signals[0]);
    }
  }, [signals, selectedBase, stageSignal]);

  const riskResult = useMemo(
    () => evaluateRiskGuard(orderIntent, riskLimits),
    [orderIntent, riskLimits],
  );

  const sosoParams = useMemo(() => {
    const params: Record<string, string> = {};
    if (sosoEndpoint === "etfs" || sosoEndpoint === "etfs-summary-history") {
      params.type = sosoParamType;
    }
    if (sosoEndpoint === "index-constituents") {
      params.ticker = sosoParamTicker;
    }
    return params;
  }, [sosoEndpoint, sosoParamType, sosoParamTicker]);

  const sosoBuiltRequest = useMemo(
    () => buildSosoRequest(sosoEndpoint, sosoApiKey, sosoParams),
    [sosoEndpoint, sosoApiKey, sosoParams],
  );

  const handleRunSosoQuery = async () => {
    setSosoLoading(true);
    const res = await fetchSosoEndpoint(sosoEndpoint, sosoApiKey, sosoParams);
    setSosoResponse(res);
    setSosoLoading(false);
  };

  const handleCopyTicket = async () => {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(riskResult.testnetTicket, null, 2),
      );
      setCopiedTicket(true);
      setTimeout(() => setCopiedTicket(false), 2000);
    } catch {
      setCopiedTicket(false);
    }
  };

  return (
    <div className="desk-shell">
      <header className="topbar">
        <div className="brand-block">
          <div className="brand-mark">VD1</div>
          <div>
            <h1 className="brand-title">ValueDesk One</h1>
            <p className="brand-subtitle">
              One-Person On-Chain Finance Desk · SoDEX Spot/Perps + SoSoValue Open API v1
            </p>
          </div>
        </div>

        <div className="network-controls">
          <div className="segmented" role="group" aria-label="SoDEX Network">
            <button
              type="button"
              className={network === "mainnet" ? "active" : ""}
              onClick={() => setNetwork("mainnet")}
            >
              SoDEX Mainnet
            </button>
            <button
              type="button"
              className={network === "testnet" ? "active" : ""}
              onClick={() => setNetwork("testnet")}
            >
              SoDEX Testnet
            </button>
          </div>
          <button
            type="button"
            className="btn btn-gold"
            onClick={() => void loadSodex(network)}
            disabled={loadingSodex}
          >
            {loadingSodex ? "Syncing..." : "Refresh Live Feeds"}
          </button>
        </div>
      </header>

      {sodexError && <div className="error-banner">{sodexError}</div>}

      <section className="telemetry-grid">
        <div className="metric-card">
          <div className="metric-label">Active Spot Markets</div>
          <div className="metric-value">{snapshot?.stats.activeSpotMarkets ?? "—"}</div>
          <div className="metric-sub">{network.toUpperCase()} GW</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">Active Perp Markets</div>
          <div className="metric-value">{snapshot?.stats.activePerpMarkets ?? "—"}</div>
          <div className="metric-sub">USD-Margined</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">Spot-Perp Overlaps</div>
          <div className="metric-value text-pos">
            {snapshot?.stats.overlappingPairs ?? "—"}
          </div>
          <div className="metric-sub">Basis-eligible pairs</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">Equities &amp; SSI Tokens</div>
          <div className="metric-value">
            {snapshot
              ? `${snapshot.stats.tokenizedEquityCount} / ${snapshot.stats.ssiIndexCount}`
              : "—"}
          </div>
          <div className="metric-sub">Tokenized Eq / SSI</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">Median Basis</div>
          <div className="metric-value">
            {medianBasisBps !== null ? `${medianBasisBps.toFixed(2)} bps` : "—"}
          </div>
          <div className="metric-sub">Perp vs Spot mid</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">Top 24h Quote Volume</div>
          <div className="metric-value">
            {snapshot ? fmtCompactUsd(snapshot.stats.top24hQuoteVolumeUsd) : "—"}
          </div>
          <div className="metric-sub">{snapshot?.stats.top24hVolumeSymbol ?? "—"}</div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">
            Live Spot-vs-Perp Basis &amp; Signal Radar
            <span className="badge badge-gold">{filteredSignals.length} markets</span>
          </h2>
          <div className="filter-bar">
            {(
              [
                ["ALL", "All"],
                ["OVERLAP", "Spot+Perp Overlap"],
                ["CRYPTO", "Crypto"],
                ["TOKENIZED_EQUITY", "Tokenized Equities"],
                ["SSI_INDEX", "SSI Indices"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`btn ${categoryFilter === id ? "btn-gold" : ""}`}
                onClick={() => setCategoryFilter(id)}
              >
                {label}
              </button>
            ))}
            <input
              type="search"
              className="input"
              placeholder="Filter ticker (BTC, GOOGL, MAG7...)"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Asset</th>
                <th>Category</th>
                <th>Spot Px</th>
                <th>Perp Px</th>
                <th>Basis (bps)</th>
                <th>Funding (Ann.)</th>
                <th>VWAP Dev</th>
                <th>Spread</th>
                <th>24h Vol</th>
                <th>Liq</th>
                <th>Desk Proposal</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredSignals.map((sig) => (
                <tr
                  key={sig.base}
                  className={selectedBase === sig.base ? "selected-row" : ""}
                  onClick={() => stageSignal(sig)}
                >
                  <td>
                    <strong>{sig.base}</strong>
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        sig.category === "TOKENIZED_EQUITY"
                          ? "badge-cyan"
                          : sig.category === "SSI_INDEX"
                            ? "badge-gold"
                            : "badge-emerald"
                      }`}
                    >
                      {sig.category === "TOKENIZED_EQUITY"
                        ? "EQUITY"
                        : sig.category === "SSI_INDEX"
                          ? "SSI"
                          : "CRYPTO"}
                    </span>
                  </td>
                  <td>{fmtUsd(sig.spotLastPx)}</td>
                  <td>{fmtUsd(sig.perpLastPx)}</td>
                  <td
                    className={
                      sig.basisBps === null
                        ? "text-muted"
                        : sig.basisBps >= 0
                          ? "text-pos"
                          : "text-neg"
                    }
                  >
                    {sig.basisBps !== null ? `${sig.basisBps.toFixed(1)}` : "—"}
                  </td>
                  <td>
                    {sig.annualizedFundingPct !== null
                      ? `${sig.annualizedFundingPct.toFixed(1)}%`
                      : "—"}
                  </td>
                  <td
                    className={
                      sig.vwapDeviationPct === null
                        ? "text-muted"
                        : sig.vwapDeviationPct >= 0
                          ? "text-pos"
                          : "text-neg"
                    }
                  >
                    {sig.vwapDeviationPct !== null
                      ? `${sig.vwapDeviationPct >= 0 ? "+" : ""}${sig.vwapDeviationPct.toFixed(2)}%`
                      : "—"}
                  </td>
                  <td>{sig.spreadBps !== null ? `${sig.spreadBps.toFixed(1)} bps` : "—"}</td>
                  <td>{fmtCompactUsd(sig.quoteVolumeUsd)}</td>
                  <td>{sig.liquidityScore}/100</td>
                  <td>
                    <span className="badge badge-gold">{sig.proposalType}</span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        stageSignal(sig);
                      }}
                    >
                      Stage
                    </button>
                  </td>
                </tr>
              ))}
              {filteredSignals.length === 0 && (
                <tr>
                  <td colSpan={12} className="text-muted">
                    No matching markets for the current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="two-col-grid">
        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              5-Rule Pre-Trade Risk Guard &amp; Execution Desk
              <span
                className={`badge ${
                  riskResult.status === "APPROVED" ? "badge-emerald" : "badge-crimson"
                }`}
              >
                {riskResult.status}
              </span>
            </h2>
          </div>

          <div className="form-grid">
            <div className="field">
              <label>Staged Symbol</label>
              <input
                className="input"
                value={orderIntent.symbol}
                onChange={(e) =>
                  setOrderIntent((prev) => ({ ...prev, symbol: e.target.value }))
                }
              />
            </div>
            <div className="field">
              <label>Market / Side</label>
              <div style={{ display: "flex", gap: "6px" }}>
                <select
                  className="select"
                  value={orderIntent.marketType}
                  onChange={(e) =>
                    setOrderIntent((prev) => ({
                      ...prev,
                      marketType: e.target.value as "SPOT" | "PERP",
                    }))
                  }
                >
                  <option value="PERP">PERP</option>
                  <option value="SPOT">SPOT</option>
                </select>
                <select
                  className="select"
                  value={orderIntent.side}
                  onChange={(e) =>
                    setOrderIntent((prev) => ({
                      ...prev,
                      side: e.target.value as "BUY" | "SELL",
                    }))
                  }
                >
                  <option value="BUY">BUY</option>
                  <option value="SELL">SELL</option>
                </select>
              </div>
            </div>
            <div className="field">
              <label>Order Notional (USD)</label>
              <input
                type="number"
                className="input"
                value={orderIntent.notionalUsd}
                onChange={(e) =>
                  setOrderIntent((prev) => ({
                    ...prev,
                    notionalUsd: Number(e.target.value) || 0,
                  }))
                }
              />
            </div>
            <div className="field">
              <label>Limit Price (USD)</label>
              <input
                type="number"
                className="input"
                step="any"
                value={orderIntent.limitPrice}
                onChange={(e) =>
                  setOrderIntent((prev) => ({
                    ...prev,
                    limitPrice: Number(e.target.value) || 0,
                  }))
                }
              />
            </div>
          </div>

          <div className="form-grid">
            <div className="slider-row">
              <div className="slider-header">
                <span>Max Position Cap</span>
                <span>${riskLimits.maxPositionUsd.toLocaleString()}</span>
              </div>
              <input
                type="range"
                min={500}
                max={25000}
                step={500}
                value={riskLimits.maxPositionUsd}
                onChange={(e) =>
                  setRiskLimits((prev) => ({
                    ...prev,
                    maxPositionUsd: Number(e.target.value),
                  }))
                }
              />
            </div>

            <div className="slider-row">
              <div className="slider-header">
                <span>Max Spread</span>
                <span>{riskLimits.maxSpreadBps} bps</span>
              </div>
              <input
                type="range"
                min={5}
                max={150}
                step={5}
                value={riskLimits.maxSpreadBps}
                onChange={(e) =>
                  setRiskLimits((prev) => ({
                    ...prev,
                    maxSpreadBps: Number(e.target.value),
                  }))
                }
              />
            </div>

            <div className="slider-row">
              <div className="slider-header">
                <span>Min 24h Quote Vol</span>
                <span>${riskLimits.minQuoteVolumeUsd.toLocaleString()}</span>
              </div>
              <input
                type="range"
                min={500}
                max={100000}
                step={500}
                value={riskLimits.minQuoteVolumeUsd}
                onChange={(e) =>
                  setRiskLimits((prev) => ({
                    ...prev,
                    minQuoteVolumeUsd: Number(e.target.value),
                  }))
                }
              />
            </div>

            <div className="slider-row">
              <div className="slider-header">
                <span>Daily Notional Budget</span>
                <span>${riskLimits.dailyNotionalBudgetUsd.toLocaleString()}</span>
              </div>
              <input
                type="range"
                min={2500}
                max={100000}
                step={2500}
                value={riskLimits.dailyNotionalBudgetUsd}
                onChange={(e) =>
                  setRiskLimits((prev) => ({
                    ...prev,
                    dailyNotionalBudgetUsd: Number(e.target.value),
                  }))
                }
              />
            </div>
          </div>

          <div className="rule-list">
            {riskResult.rules.map((rule) => (
              <div
                key={rule.id}
                className={`rule-item ${rule.passed ? "pass" : "fail"}`}
              >
                <div>
                  <strong>{rule.label}</strong>
                  <div className="text-muted" style={{ fontSize: "11px" }}>
                    {rule.reason}
                  </div>
                </div>
                <span className={`badge ${rule.passed ? "badge-emerald" : "badge-crimson"}`}>
                  {rule.actual} / {rule.limit}
                </span>
              </div>
            ))}
          </div>

          <div className={`status-banner ${riskResult.status.toLowerCase()}`}>
            <span>
              {riskResult.status === "APPROVED"
                ? "All 5 Pre-Trade Risk Rules Passed — Ready for SoDEX Testnet"
                : `Blocked (${riskResult.violations.length} rule violation${riskResult.violations.length > 1 ? "s" : ""})`}
            </span>
            <label style={{ display: "flex", alignItems: "center", gap: "6px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={orderIntent.twoStepConfirmed}
                onChange={(e) =>
                  setOrderIntent((prev) => ({
                    ...prev,
                    twoStepConfirmed: e.target.checked,
                  }))
                }
              />
              Two-Step Sign-Off
            </label>
          </div>

          <div className="panel-header">
            <strong style={{ fontSize: "12px" }}>SoDEX Testnet Order Ticket JSON</strong>
            <button type="button" className="btn btn-primary" onClick={handleCopyTicket}>
              {copiedTicket ? "Copied Ticket" : "Copy Ticket JSON"}
            </button>
          </div>
          <pre className="code-box">
            {JSON.stringify(riskResult.testnetTicket, null, 2)}
          </pre>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              SoSoValue Intelligence &amp; BYOK API Studio
              <span className="badge badge-cyan">Open API v1</span>
            </h2>
          </div>

          <div className="form-grid">
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <label>Session API Key (x-soso-api-key · memory-only, never stored)</label>
              <input
                type="password"
                className="input"
                placeholder="Paste your SoSoValue Open API key for live queries..."
                value={sosoApiKey}
                onChange={(e) => setSosoApiKey(e.target.value)}
              />
            </div>

            <div className="field">
              <label>Endpoint</label>
              <select
                className="select"
                value={sosoEndpoint}
                onChange={(e) => setSosoEndpoint(e.target.value as SosoEndpointId)}
              >
                {SOSO_ENDPOINT_SPECS.map((spec) => (
                  <option key={spec.id} value={spec.id}>
                    {spec.label} ({spec.pathTemplate})
                  </option>
                ))}
              </select>
            </div>

            {(sosoEndpoint === "etfs" || sosoEndpoint === "etfs-summary-history") && (
              <div className="field">
                <label>ETF Type</label>
                <select
                  className="select"
                  value={sosoParamType}
                  onChange={(e) => setSosoParamType(e.target.value)}
                >
                  <option value="us-btc-spot">us-btc-spot</option>
                  <option value="us-eth-spot">us-eth-spot</option>
                  <option value="us-sol-spot">us-sol-spot</option>
                </select>
              </div>
            )}

            {sosoEndpoint === "index-constituents" && (
              <div className="field">
                <label>SSI Index Ticker</label>
                <input
                  className="input"
                  value={sosoParamTicker}
                  onChange={(e) => setSosoParamTicker(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="panel-header">
            <div className="segmented">
              <button
                type="button"
                className={sosoPreviewMode === "curl" ? "active" : ""}
                onClick={() => setSosoPreviewMode("curl")}
              >
                cURL Preview
              </button>
              <button
                type="button"
                className={sosoPreviewMode === "ts" ? "active" : ""}
                onClick={() => setSosoPreviewMode("ts")}
              >
                TypeScript Fetch
              </button>
            </div>
            <button
              type="button"
              className="btn btn-gold"
              onClick={() => void handleRunSosoQuery()}
              disabled={sosoLoading}
            >
              {sosoLoading ? "Querying..." : "Execute SoSoValue Query"}
            </button>
          </div>

          <pre className="code-box">
            {sosoPreviewMode === "curl"
              ? sosoBuiltRequest.curlPreview
              : sosoBuiltRequest.tsPreview}
          </pre>

          <div className="panel-header">
            <strong style={{ fontSize: "12px" }}>Response Telemetry</strong>
            {sosoResponse && (
              <span
                className={`badge ${sosoResponse.ok ? "badge-emerald" : "badge-crimson"}`}
              >
                {sosoResponse.ok ? `HTTP ${sosoResponse.status}` : sosoResponse.error}
              </span>
            )}
          </div>
          <pre className="code-box">
            {sosoResponse
              ? JSON.stringify(sosoResponse, null, 2)
              : "// Enter your session x-soso-api-key above and click Execute SoSoValue Query to inspect live ETFs, SSI constituents, Hot News, or FOMC probabilities."}
          </pre>
        </section>
      </div>
    </div>
  );
}
