# Market data

Every price on screen carries a label for its source.

| Label | Meaning | Used in |
|---|---|---|
| Live reference | Public market prices, with the time they were read | Main account, Market Intelligence |
| Out of date | The last good live prices, no longer current | Same places, when providers fail |
| Historical | Recorded real prices | Replays, DCA lab, backtests, campaign missions |
| Synthetic market | A fictional, always-open market | Practice account |
| Scenario | Invented for one lesson | Missions, DeFi Lab |

## Live prices

Order: Binance public data (USDT pairs), then Coinbase Exchange (USD pairs). Market capitalisation comes from CoinGecko. No keys are needed. USDT pairs are shown as USD, which is close but not identical.

- Each value is checked: it must be a positive number, less than 15 minutes old, and not a jump of more than 30% within ten minutes.
- Answers are cached for eight seconds, and one request serves everyone waiting.
- A failing provider is tried last for a minute.
- If all providers fail, the last good prices are shown as out of date and main-account orders pause. **Synthetic prices never replace them.** Practice keeps working.

Check each provider's current terms before commercial launch, including whether attribution or a paid plan is required.

## Modelled, not measured

Order book depth, spread, fees, fills and funding are GamHub's model, even on live prices. The interface says so below the chart.

## Historical files

`data/historical` holds Binance public archive candles.

| File | Period | Assets |
|---|---|---|
| `daily` | June 2018 to December 2024, daily | BTC, ETH, BNB, XRP |
| `covid-2020` | February to April 2020, 4-hour | BTC, ETH |
| `bull-2020` | August 2020 to April 2021, daily | BTC, ETH |
| `may-2021` | April to June 2021, 4-hour | BTC, ETH |
| `terra-2022` | April to May 2022, 4-hour | BTC, ETH, LUNA |
| `ftx-2022` | October to November 2022, 4-hour | BTC, SOL, FTT |

During a replay the server sends only candles up to the current step. The browser never holds the future. (Guest mode runs on the device, so a determined guest could look.)
