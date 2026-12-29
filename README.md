# optionpricer

Option pricing in TypeScript, for options on stocks and stock indices.

> **Early days.** It prices calls and puts, American and European, with dividends,
> one by one or as a strategy. It is not on npm yet, and names may still change.

## Price an option

```ts
import { priceOption } from "optionpricer";

const result = priceOption(
  // The option: what the contract says
  { type: "put", style: "american", strike: 95, expiration: "2027-01-27" },
  // The underlying: the stock or index it is on
  { spot: 100, volatility: 0.3, dividends: [{ exDate: "2027-01-12", amount: 1 }] },
  // The market: the day, and the interest rate
  { valuationDate: "2026-12-28", rate: 0.04 },
);
```

| Result | Example | What it says |
| --- | ---: | --- |
| `price` | 1.624 | What the option is worth |
| `delta` | -0.290 | Change of the price when the spot price rises by 1 |
| `gamma` | 0.040 | Change of delta when the spot price rises by 1 |
| `theta` | -0.046 | Change of the price when one calendar day passes |
| `vega` | 0.098 | Change of the price when volatility rises by 1 percentage point |
| `rho` | -0.022 | Change of the price when the rate rises by 1 percentage point |
| `exerciseNow` | `false` | Whether exercising now is worth at least as much as keeping the option. Always `false` for European options |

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

| The underlying | |
| --- | --- |
| `spot` | The price of the stock, or the level of the index |
| `volatility` | Yearly volatility, `0.3` for 30% |
| `dividendYield` | For an index: average yearly dividend yield, `0.015` for 1.5%. Optional |
| `dividends` | For a stock: a list of `{ exDate, amount }`, with the ex-dividend date and the cash per share. Optional |

| The market | |
| --- | --- |
| `valuationDate` | The day to value the option on |
| `rate` | Yearly risk-free rate, `0.04` for 4% |

- **Dates** are text, `"YYYY-MM-DD"`, and stand for whole days. An option is
  therefore worth only its payoff on its expiration date.
- **With no dividends filled in, none are assumed.** For a stock or index that
  pays them, the price is then off.
- **On an ex-dividend date the share price drops by the dividend.** The day before
  is the last chance to exercise ahead of it. Theta leaves the drop out, or it
  would jump the day before. Dividends outside the option's life are ignored, so
  one list serves many expirations; those not announced yet are for you to estimate.
- `rate` and `dividendYield` are continuously compounded, and a year has 365 days.
- Something missing or impossible throws an error that names the field. So does a
  field that is not in these tables, because it is usually misspelled or in the
  wrong place. Leave out things of your own, such as a ticker symbol.

## Price a strategy

Several options held together, such as an iron condor. List its legs, each an
option with a `quantity`: above 0 for options you buy, below 0 for options you sell.

```ts
import { priceStrategy } from "optionpricer";

const expiration = "2027-01-27";
const result = priceStrategy(
  [
    { quantity: 1, type: "put", style: "american", strike: 90, expiration, volatility: 0.34 },
    { quantity: -1, type: "put", style: "american", strike: 95, expiration, volatility: 0.32 },
    { quantity: -1, type: "call", style: "american", strike: 105, expiration, volatility: 0.28 },
    { quantity: 1, type: "call", style: "american", strike: 110, expiration, volatility: 0.27 },
  ],
  { spot: 100, dividends: [{ exDate: "2027-01-12", amount: 1 }] },
  { valuationDate: "2026-12-28", rate: 0.04 },
);

result.price; // -1.906: you receive 1.906 per share
result.theta; // 0.038: you gain that much per day
result.legs[1].price; // 1.821: the put with strike 95, by itself
```

- `price`, `delta`, `gamma`, `theta`, `vega` and `rho` are the sums over the legs,
  each times its quantity. A price below 0 is money you receive.
- `legs` has each leg by itself, as `priceOption` gives it: for the buyer of one
  option. That is also where `exerciseNow` is, because each leg is exercised by
  itself. For an option you sold, it says whether its buyer does well to exercise.
- `volatility` can differ from leg to leg, as it does in practice. A leg without
  one takes the `volatility` of the underlying.
- The legs may have different expirations. All are on the same stock or index.
- A leg is always an option. For a covered call, add the share yourself: `spot` to
  the price and 1 to delta.

## Implied volatility

The other way round: the volatility at which the option is worth what the market
pays for it.

```ts
import { solveImpliedVolatility } from "optionpricer";

const volatility = solveImpliedVolatility(option, underlying, market, 1.8); // 0.318
```

The first three are the same as above; the underlying needs no `volatility`, and
one that is there is not used. The price is per share, and best taken halfway
between bid and ask, as the last trade may be old.

It gives `undefined` when no single volatility fits: the price is lower than the
option can be worth, so close to that lowest price that many volatilities fit, or
higher than it is worth at 1000%. The second is common for American puts deep in
the money, which are worth exactly what exercising them pays.

## Methods

A formula (Black-Scholes-Merton) prices European options, and American ones that
are never worth exercising early, such as calls on a stock without dividends.
Everything else is priced by finite differences: from expiration back to today,
on a grid of share prices. That takes tens of milliseconds for one option instead
of a few thousandths.

## How it is checked

| Against | Options | Largest difference in price |
| --- | ---: | ---: |
| QuantLib, European | 450 | below 0.0000000001 |
| QuantLib, American without cash dividends | 375 | below 0.001, and below 0.0001 for 95% of them |
| Integration without a grid, or QuantLib, with cash dividends | 112 | below 0.0002 |

- The share price is 100 in all of them, so 0.001 is a tenth of a cent.
- The Greeks are compared with QuantLib's too, and with prices worked out again
  with one input moved.
- Strategies are compared with the sums of QuantLib's prices, and with combinations
  whose worth is known without a model, such as a box spread.
- Examples from the textbooks of Hull and Haug, as quoted by another package.

The answers and where they are from are in [`tests/reference`](tests/reference).

## Planned

| | |
| --- | --- |
| Products | Digital and barrier options |

Interest-rate, currency and credit products, live quotes, backtesting and charts
are outside its scope.

## Layout

| Where | What is in it |
| --- | --- |
| `src/price.ts` | The main way in; it picks the method |
| `src/products` | What an option pays and when, without knowing how it is priced; strategies made of several options |
| `src/underlying` | The stock or index: spot price, volatility, dividends |
| `src/market` | The valuation date and the interest rate |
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

## License

[MIT](LICENSE)
