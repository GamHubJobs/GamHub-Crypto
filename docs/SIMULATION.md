# Simulation calculations

Amounts are integers with eight decimal places. Costs round against the learner by at most one unit in the last place, so rounding never creates money.

| Item | Rule |
|---|---|
| Spot fees | 0.10% taker, 0.08% maker |
| Futures fees | 0.055% taker, 0.02% maker |
| Market orders | Walk a 20-level modelled book; the average price of the levels used is the fill price |
| Slippage | The difference between that average and the mid price. Larger orders and thin assets cost more |
| Limit orders | Fill at the limit price or better once the market trades through |
| Stop orders | Trigger on price, then fill as a market order. A gap can fill worse than the stop |
| Minimum order | $5 |

## Futures (teaching model)

- Initial margin = quantity × price ÷ leverage. Highest leverage is 20×, lower for large positions.
- Profit = quantity × (mark − entry), reversed for shorts.
- Maintenance margin by position size: 0.5% up to $50,000, 1% to $250,000, 2.5% to $1,000,000, then 5%.
- Liquidation happens when margin plus unrealised profit reaches maintenance margin.
- Funding is charged every eight hours on the position value. The rate is a fixed model value, not a live one.

Real venues differ in tiers, insurance funds and auto-deleveraging.

## Settling time that has passed

One-minute candles are used at the start and end of an absence, hourly candles in between, and daily ones for very long gaps. If a stop and a target are both inside one candle, the stop is assumed to have come first.

## Wallet, staking and DCA

- Transfers move between the hot wallet and the cold vault, cost a network fee in the asset and confirm after a set time.
- Staking (ETH, SOL): flexible 2.5%, 30 days 3.2%, 90 days 4.1% a year, with a two-day exit. These are invented teaching rates.
- The DCA lab uses real daily history and compares regular buying with one purchase. Past results are labelled as such.

## Backtests

Signals use only closed candles and trades happen at the next open. Fees and slippage are always charged. The last 30% of data is kept unseen, and the report warns about too few trades, results that collapse on the unseen part, costs larger than the result, and losing to simply holding.
