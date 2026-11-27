# ValueDesk One — Architecture

## System Overview

```
+-------------------------------------------------------------------+
|                        ValueDesk One UI                           |
|  Network Switcher | Signal Radar | Risk Guard | SoSoValue Studio  |
+-------------------+--------------+------------+-------------------+
                    |                           |
                    v                           v
        +-----------------------+   +-----------------------+
        |   src/lib/sodexClient |   | src/lib/sosoValueClient|
        |  - spot/markets/symbols|  |  - /etfs              |
        |  - spot/markets/tickers|  |  - /indices           |
        |  - perps/markets/tickers| |  - /feeds/hot-news    |
        +-----------+-----------+   |  - /macro/fomc-...    |
                    |               +-----------------------+
                    v
        +-----------------------+
        | src/lib/signalEngine  |
        |  - Basis (bps)        |
        |  - VWAP Deviation (%) |
        |  - Liquidity Score    |
        |  - 5-Rule Risk Guard  |
        +-----------------------+
```

## Module Responsibilities

1. **`src/lib/sodexClient.ts`**
   - Queries CORS-enabled SoDEX Mainnet and Testnet REST gateways.
   - Normalizes Spot (`v<BASE>_vUSDC`) and Perp (`<BASE>-USD`) symbols into unified `MatchedMarketPair` records.
   - Classifies markets into `CRYPTO`, `TOKENIZED_EQUITY` (`vMETA_vUSDC`, `vGOOGL_vUSDC`, etc.), and `SSI_INDEX` (`vMAG7ssi_vUSDC`, etc.).

2. **`src/lib/signalEngine.ts`**
   - Pure, deterministic quantitative calculations (`computeBasisBps`, `computeVwapDeviationPct`, `computeIntradayRangePct`, `computeSpreadBps`, `computeLiquidityScore`).
   - Categorizes opportunities into `BASIS_CAPTURE`, `VWAP_MEAN_REVERSION`, `MOMENTUM_BREAKOUT`, and `EQUITY_INDEX_WATCH`.
   - Enforces the **5-Rule Pre-Trade Risk Guard** before producing a SoDEX Testnet limit order ticket JSON.

3. **`src/lib/sosoValueClient.ts`**
   - Typed client for `https://openapi.sosovalue.com/openapi/v1` using session-only `x-soso-api-key` headers.
   - Generates redacted cURL and TypeScript `fetch` snippets for operator inspection.

4. **`cli/valuedesk-cli.mjs`**
   - Reuses the exact TypeScript core modules via Node's native TypeScript execution to provide headless market scanning and risk-guard checks.
