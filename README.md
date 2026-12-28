# optionpricer

Option pricing in TypeScript, for options on stocks and stock indices.

> **Early days.** It prices European calls and puts so far. American options and
> dated cash dividends come next. It is not on npm yet, and names may still change.

## Price an option

```ts
import { priceOption } from "optionpricer";

const result = priceOption(
  { type: "put", style: "european", strike: 4800, expiration: "2027-03-19" },
  {
    valuationDate: "2026-12-28",
    spot: 5000,
    rate: 0.04,
    volatility: 0.18,
    dividendYield: 0.015,
  },
);
```

| Result | Example | What it says |
| --- | ---: | --- |
| `price` | 75.82 | What the option is worth |
| `delta` | -0.2769 | Change of the price when the spot price rises by 1 |
| `gamma` | 0.000788 | Change of delta when the spot price rises by 1 |
| `theta` | -0.7716 | Change of the price when one calendar day passes |
| `vega` | 7.873 | Change of the price when volatility rises by 1 percentage point |
| `rho` | -3.241 | Change of the price when the rate rises by 1 percentage point |
| `exerciseNow` | `false` | Whether exercising now is worth at least as much as keeping the option |

Everything is for the buyer and per share. A contract is usually 100 shares, so
multiply by 100; for an option you sold, change the sign. The numbers are not
rounded.

## What to fill in

| The option | |
| --- | --- |
| `type` | `"call"` or `"put"` |
| `style` | `"american"` or `"european"`. Options on single US stocks are American; many on indices are European |
| `strike` | The strike price |
| `expiration` | The last day of the option |

| The market | |
| --- | --- |
| `valuationDate` | The day to value the option on |
| `spot` | The price of the stock, or the level of the index |
| `rate` | Yearly risk-free rate, `0.04` for 4% |
| `volatility` | Yearly volatility, `0.3` for 30% |
| `dividendYield` | For an index: average yearly dividend yield, `0.015` for 1.5%. Optional |
| `dividends` | For a stock: a list of `{ exDate, amount }`, with the ex-dividend date and the cash per share. Optional; not priced yet |

- **Dates** are text, `"YYYY-MM-DD"`, and stand for whole days. An option is
  therefore worth only its payoff on its expiration date.
- **With no dividends filled in, none are assumed.** For a stock or index that
  pays them, the price is then off.
- `rate` and `dividendYield` are continuously compounded, and a year has 365 days.
- Something missing or impossible throws an error that names the field.

## Implied volatility

The other way round: the volatility at which the option is worth what the market
pays for it.

```ts
import { solveImpliedVolatility } from "optionpricer";

const volatility = solveImpliedVolatility(option, market, 85); // 0.1916
```

`market` is the same as above; a volatility in it is not used. The price is per
share, and best taken halfway between bid and ask, as the last trade may be old.

It gives `undefined` when no single volatility fits: the price is lower than the
option can be worth, so close to that lowest price that many volatilities fit, or
higher than it is worth at 1000%.

## How it is checked

- 450 European options against QuantLib 1.44.1, price and Greeks, to 10 decimals.
- Examples from the textbooks of Hull and Haug, as quoted by another package.
- Every Greek against prices worked out again with one input moved.

The answers and where they are from are in [`tests/reference`](tests/reference).

## Planned

| | |
| --- | --- |
| Products | American calls and puts next; then digital and barrier options |
| Strategies | Any combination of these options, such as an iron condor, priced as the sum of its legs |
| Dividends | Cash amounts on their dates: the share price drops by the dividend on the ex-date |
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
| `src/checks.ts` | Checks on what was filled in |
| `tests/reference` | Answers from other sources that the prices are checked against |

## Development

It needs Node.js 22.12 or later.

```bash
npm install
npm run check
```

`check` runs the type check, the tests and the build.
