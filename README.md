# ValueDesk One

**ValueDesk One** is a One-Person On-Chain Finance Desk combining **SoDEX Spot/Perps** live market telemetry with **SoSoValue Open API v1** macro/ETF/SSI intelligence and a deterministic **5-Rule Pre-Trade Risk Guard**.

## Features

- **Live SoDEX Network Switcher**: Switch seamlessly between `SoDEX Mainnet` (`mainnet-gw.sodex.dev/api/v1`) and `SoDEX Testnet` (`testnet-gw.sodex.dev/api/v1`) with real-time market counts, Spot-vs-Perp overlaps, tokenized equity & SSI index detection, median basis (bps), and top 24h quote volume.
- **Spot-vs-Perp Basis & Signal Radar**: Matches `v<BASE>_vUSDC` spot pairs to `<BASE>-USD` perpetuals, computes basis (bps), annualized funding, 24h VWAP deviation (%), intraday range volatility, and liquidity score, and generates desk proposals (`BASIS_CAPTURE`, `VWAP_MEAN_REVERSION`, `MOMENTUM_BREAKOUT`, `EQUITY_INDEX_WATCH`).
- **SoSoValue Intelligence & BYOK API Studio**: Session-only (`x-soso-api-key`) connector supporting `/etfs`, `/etfs/summary-history`, `/indices`, `/indices/{ticker}/constituents`, `/currencies/sector-spotlight`, `/feeds/hot-news`, and `/macro/fomc-target-rate-probabilities`, complete with cURL and TypeScript `fetch` previews.
- **5-Rule Pre-Trade Risk Guard & Execution Desk**: Evaluates `maxPositionUsd`, `maxSpreadBps`, `minQuoteVolumeUsd`, `dailyNotionalBudgetUsd`, and `twoStepConfirmed`, outputting `APPROVED` or `BLOCKED` with exact rule diagnostics and a copyable SoDEX Testnet order ticket JSON.
- **Node CLI**: Run live market radar & risk-guard evaluations directly from the terminal.

## Quick Start

```bash
npm install
npm run dev
```

### Build & Verify

```bash
npm run build
npm test
node cli/valuedesk-cli.mjs --network mainnet --top 10
```

Optionally query SoSoValue Open API v1 from the CLI by passing `--soso-key <key>` or setting `SOSO_API_KEY` in your environment.

## Credits

- **SoSoValue Open API v1** (`openapi.sosovalue.com`)
- **SoDEX / ValueChain** (`mainnet-gw.sodex.dev`, `testnet-gw.sodex.dev`)
- **React 18** & **Vite 5**

## License

MIT License — Copyright (c) 2026 devbox-zero-ops
