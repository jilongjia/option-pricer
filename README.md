# optionpricer

Option pricing in TypeScript, for options on stocks and stock indices.

> **Not usable yet.** The project has only just been set up and prices nothing so far.

## Planned

| | |
| --- | --- |
| Products | Plain calls and puts, European and American, first; then digital and barrier options |
| Strategies | Any combination of these options, such as an iron condor, priced as the sum of its legs |
| Dividends | Cash amounts on their dates for stocks, an average yield for indices |
| Results | Price, Greeks, implied volatility, and whether exercising now pays |
| Methods | Closed formulas and finite differences |

Interest-rate, currency and credit products, live quotes, backtesting and charts
are outside its scope.

## Layout

| Where | What is in it |
| --- | --- |
| `src/price.ts` | The main way in; it picks the method |
| `src/products` | What an option pays and when, without knowing how it is priced; strategies made of several options |
| `src/market` | Spot price, rate, volatility, dividends |
| `src/engines` | The pricing methods, one folder each |
| `src/measures` | Implied volatility, early exercise, and the Greeks a method does not give itself |
| `src/dates` | From calendar dates to time in years |
| `src/math` | Mathematics shared by the other parts |
| `tests/reference` | Answers from other sources that the prices are checked against |

## Development

It needs Node.js 22.12 or later.

```bash
npm install
npm run check
```

`check` runs the type check, the tests and the build.
