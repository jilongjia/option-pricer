# option-pricer

Prices options on stocks and stock indices, in TypeScript and JavaScript.

- **American and European** calls and puts, with early exercise.
- **Cash dividends on their dates**, or an average yield for an index.
- **Greeks** in the units that brokers show, and whether to exercise now.
- **Strategies** of several options, such as an iron condor.
- **Implied volatility** from a market price.
- **Many share prices at once**, for charts: hundreds in a few hundredths of a second.

It has no dependencies and needs nothing that only Node.js has. Its prices are
[checked](#how-it-is-checked) against more than 800 answers from QuantLib, a widely
used open-source pricing library, and against other sources.

> **Early days.** While versions start with 0, names and behavior may still change.
> The [changelog](CHANGELOG.md) says what changed in each version.

## Quick start

```bash
npm install option-pricer
```

In Node.js, it needs version 22.12 or later.

A put with strike 95 and 30 days left, on a stock at 100 that pays a dividend of 1
on the way:

```ts
import { priceOption } from "option-pricer";

const result = priceOption(
  // The option: what the contract says
  { type: "put", style: "american", strike: 95, expiration: "2027-01-27" },
  // The underlying: the stock or index it is on
  { spot: 100, volatility: 0.3, dividends: [{ exDate: "2027-01-12", amount: 1 }] },
  // The market: the day, and the interest rate
  { valuationDate: "2026-12-28", rate: 0.04 },
);

result.price; // 1.624
result.delta; // -0.290
result.exerciseNow; // false
```

## The four functions

| Function | You give | You get |
| --- | --- | --- |
| [`priceOption`](#what-you-get-back) | An option, the underlying, the market | Its price, its Greeks, and whether to exercise now |
| [`priceStrategy`](#price-a-strategy) | A list of options, the underlying, the market | The same for all of them together, and for each one |
| [`solveImpliedVolatility`](#find-the-implied-volatility) | An option, the underlying, the market, a market price | The volatility that gives that price |
| [`createOptionPricer`](#price-at-many-spot-prices) | An option, the underlying, the market | A quick way to its price at any spot price |

Each works by itself. If you do not know the volatility, find it with
`solveImpliedVolatility` and fill it in for the others.

## What to fill in

**The option**

| Field | |
| --- | --- |
| `type` | `"call"` or `"put"` |
| `style` | `"american"`, which can be exercised on any day, or `"european"`, only on the last. Options on single US stocks are American; many on indices are European |
| `strike` | The strike price |
| `expiration` | The last day of the option |

**The underlying**

| Field | |
| --- | --- |
| `spot` | The price of the stock now, or the level of the index |
| `volatility` | Yearly volatility: `0.3` for 30% |
| `dividends` | Optional, for a stock: a list of `{ exDate, amount }`, with the ex-dividend date (not the payment date) and the cash per share |
| `dividendYield` | Optional, for an index: the average yearly dividend yield, `0.015` for 1.5% |

**The market**

| Field | |
| --- | --- |
| `valuationDate` | The day to value the option on, usually today |
| `rate` | Yearly risk-free interest rate: `0.04` for 4%. Usually the yield of government debt that ends at about the same time as the option |

- **Percentages are decimals.** 4% is `0.04`, not `4`. `rate` and `dividendYield` are
  continuously compounded; `Math.log(1 + 0.04)` turns 4% a year into that. The
  difference is small.
- **Dates are text**, `"YYYY-MM-DD"`. For today, take the date where the option is
  traded. For the US, this gives it (Sweden writes dates in this way):
  `new Date().toLocaleDateString("sv-SE", { timeZone: "America/New_York" })`.
  `new Date().toISOString()` gives the date in UTC, which in the evening in New York
  is already the next day.
- **Without dividends filled in, none are assumed.** If the stock does pay one
  before the expiration, the price is off. Fill in `dividends` or
  `dividendYield`, not both.
- **One list of dividends serves all expirations.** Those after the expiration, or
  on or before the valuation date, are left out. Later ones that the company has
  not announced yet are for you to estimate.

A mistake throws an error that says what is wrong and where. So does a field that
is not in these tables, as it is usually misspelled or in the wrong place:

```text
market.rate is 4, which means 400%. Write 4% as 0.04.
option.dividends is not a known field. The fields of option are type, style, strike, expiration.
```

**In TypeScript**, name the type of an option that you keep in a variable:

```ts
import { type Market, type Underlying, type VanillaOption, priceOption } from "option-pricer";

const option: VanillaOption = { type: "put", style: "american", strike: 95, expiration: "2027-01-27" };
const underlying: Underlying = { spot: 100, volatility: 0.3, dividends: [{ exDate: "2027-01-12", amount: 1 }] };
const market: Market = { valuationDate: "2026-12-28", rate: 0.04 };

const { price } = priceOption(option, underlying, market); // 1.624
```

Without `VanillaOption`, TypeScript takes `"put"` for any text and reports that
`Type 'string' is not assignable to type 'OptionType'`. A list of legs needs
`StrategyLeg[]` for the same reason. For the underlying and the market the type is
not needed, but it shows mistakes while you write. An underlying without a
volatility is an `UnderlyingWithoutVolatility`, and one without a spot price an
`UnderlyingWithoutSpot`.

## What you get back

For the put above:

| Field | Value | What it says |
| --- | ---: | --- |
| `price` | 1.624 | What the option is worth |
| `delta` | -0.290 | Change of the price when the stock rises by 1 |
| `gamma` | 0.040 | Change of delta when the stock rises by 1 |
| `theta` | -0.046 | Change of the price when one calendar day passes |
| `vega` | 0.098 | Change of the price when volatility rises by 1 percentage point |
| `rho` | -0.022 | Change of the price when the rate rises by 1 percentage point |
| `exerciseNow` | `false` | Whether exercising now is worth at least as much as keeping the option. Always `false` for European options |

- **Per share.** A contract is usually 100 shares, so multiply by 100.
- **For the buyer.** For an option you sold, change the sign.
- **Not rounded.** The numbers above are, to fit.
- **`exerciseNow` is about the valuation date only.** For a call on a stock that
  pays dividends, look again on the last trading day before each ex-dividend date:
  that is the last chance to exercise ahead of the dividend, and often the only day
  it pays. For an ex-dividend date on a Monday, that is the Friday before.

## Price a strategy

List the options, called legs, each with a `quantity`: above 0 for those you buy,
below 0 for those you sell. This is an iron condor:

```ts
import { priceStrategy } from "option-pricer";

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
result.theta; // 0.038: you gain about that much per day
result.legs[1].price; // 1.821: the put with strike 95, by itself
```

- **The total** is in `price`, `delta`, `gamma`, `theta`, `vega` and `rho`: the sums
  over the legs, each times its quantity. A price below 0 is money you receive.
  They are per share here too: if the quantities are contracts, multiply by 100.
- **Each leg by itself** is in `legs`, as `priceOption` gives it: for the buyer of
  one option. `exerciseNow` is only there, as each leg is exercised by itself. For
  one you sold, it says whether its buyer does well to exercise.
- **Volatility** can differ from leg to leg, as it does in practice. A leg without
  one takes the `volatility` of the underlying.
- **Expirations** may differ too, but all legs are on the same stock or index.
- **Shares cannot be a leg.** For a covered call, add the share yourself: `spot` to
  the price and 1 to delta.

## Find the implied volatility

The spot price and the rate can be looked up; the volatility cannot. This finds
the one at which the option is worth what the market pays for it, here 1.80:

```ts
import { solveImpliedVolatility } from "option-pricer";

const volatility = solveImpliedVolatility(
  { type: "put", style: "american", strike: 95, expiration: "2027-01-27" },
  { spot: 100, dividends: [{ exDate: "2027-01-12", amount: 1 }] },
  { valuationDate: "2026-12-28", rate: 0.04 },
  1.8,
); // 0.318, which is 31.8%
```

The price is per share. Halfway between bid and ask is best, as the last trade may
be old. A `volatility` in the underlying is not needed, and not used.

It gives `undefined` when no single volatility fits:

- The price is lower than the option can be worth, whatever the volatility is.
- The price is higher than the option is worth at a volatility of 1000%.
- Many volatilities fit. That is common for American puts deep in the money, which
  are worth exactly what exercising them pays.

## Price at many spot prices

A chart of an option's price needs it at hundreds of spot prices, and `priceOption`
would start from the beginning for each. This does the work they share once:

```ts
import { createOptionPricer } from "option-pricer";

const pricer = createOptionPricer(
  { type: "put", style: "american", strike: 95, expiration: "2027-01-27" },
  { volatility: 0.3, dividends: [{ exDate: "2027-01-12", amount: 1 }] },
  { valuationDate: "2026-12-28", rate: 0.04 },
);

pricer.priceAt(100); // 1.624
pricer.priceAt(90); // 6.846
const chart = [80, 85, 90, 95, 100, 105, 110].map(pricer.priceAt);
```

- **The prices are those of `priceOption`**, without the Greeks.
- **Only the spot price is left open.** For another day, volatility or rate, create a
  new one. A `spot` in the underlying is not needed, and not used.
- **Any spot price from 0 up will do**, also one that you only know later, as in a
  search for the price at which you break even.
- **For a strategy**, create one for each leg, and add up their prices, each times its
  quantity.

## Good to know

- **These are prices of a model**, which takes one volatility until the
  expiration. The market may pay something else. None of this is investment advice.
- **Time is counted in whole calendar days**, 365 to a year. In the last days that is
  coarse: with one day left, the price can be off by a tenth or more. On the
  expiration date itself, an option is worth only what exercising it pays.
- **Options can only be exercised while the market is open.** Ahead of a dividend,
  Saturdays and Sundays are left out, but holidays are not known. If the market is
  closed on the weekday before an ex-dividend date, fill in the day after the last
  trading day as `exDate`. On a day that the market is closed, `exerciseNow` answers
  as if it were open.
- **On an ex-dividend date the share price drops by the dividend.** Theta does not
  count that drop. The day before, it says how the price changes if the share opens
  lower by the dividend, as expected, and not if it stays where it is.
- **The Greeks are slopes**: close estimates of the change they describe, not the
  exact change.

## How it works

You do not choose a method; it takes the fastest one that is right for the option.

| Options | Method | Time for one |
| --- | --- | --- |
| European without cash dividends, and American ones never worth exercising early, such as calls on a stock without dividends | The Black-Scholes-Merton formula | About a hundredth of a millisecond |
| All others | Finite differences: from the expiration back to today, on a grid of share prices | Tens of milliseconds, and more with many dividends |

Every dividend before the expiration adds to the time of finite differences. Over two
and a half years, quarterly dividends take about 0.1 seconds, and weekly ones about
0.6. An implied volatility takes two to four times as long as a price.

`createOptionPricer` reads all prices from one grid around the strike, as every row
of it is the answer for one share price. Far from the strike the grid ends, and the
option pays what it is certain to pay, where that can be shown to be right. Any other
spot price gets a grid of its own. That is rare, and takes as long as one price does
otherwise: mostly for puts at a spot price close to what the dividends add up to, and
for American options at a volatility of about 1% or less. At a volatility of 0 the
share price can only move in one way, and no grid is needed.

## How it is checked

| Against | Options | Largest difference in price |
| --- | ---: | ---: |
| QuantLib, European | 450 | below 0.0000000001 |
| QuantLib, American without cash dividends | 375 | below 0.001, and below 0.0001 for 95% of them |
| With cash dividends: a second method written for this check (104), and QuantLib (8) | 112 | below 0.0002 |

- The share price is 100 in all of them, so 0.001 is a tenth of a cent on a $100
  stock.
- `createOptionPricer` is compared with `priceOption`, for 100 options drawn at random
  and 20 chosen ones: the difference is below 0.0002. It is also checked against the
  answers with cash dividends, and every third American one from QuantLib.
- The Greeks are compared with QuantLib's too, and with prices worked out again
  with one input moved.
- Strategies are compared with the sums of QuantLib's prices, and with combinations
  whose worth is known without a model, such as a box spread.
- Six examples from the textbooks of Hull and Haug give the printed answers. They
  were taken from the documentation of the npm package options-greeks, not from the
  books themselves.

This shows that the model is worked out right, not that the market agrees with it.
The answers and where they are from are in [`tests/reference`](tests/reference).

## Scope

Digital and barrier options are planned. Options on interest rates, currencies and
credit, live quotes, backtesting and charts are not.

## Development

It needs Node.js 22.12 or later. `format` lays out the code with Prettier. `check`
runs the type check, the check of the formatting, the tests and the build. GitHub
does the same on every push, and also installs the package and tries it.

```bash
npm install
npm run format
npm run check
```

| Where | What is in it |
| --- | --- |
| `src/price.ts` | The main way in: `priceOption` and `priceStrategy` |
| `src/implied-volatility.ts` | `solveImpliedVolatility` |
| `src/option-pricer.ts` | `createOptionPricer` |
| `src/method.ts` | Checks what was filled in and picks the method |
| `src/products` | What an option pays and when, without knowing how it is priced; strategies made of several options |
| `src/underlying.ts` | The stock or index: spot price, volatility, dividends |
| `src/market.ts` | The valuation date and the interest rate |
| `src/engines` | The pricing methods, one folder each, and the Greeks that a method does not give itself |
| `src/dates.ts` | From calendar dates to time in years |
| `src/math` | Mathematics shared by the other parts |
| `src/checks.ts` | Checks on what was filled in |
| `tests/reference` | Answers from other sources that the prices are checked against |

## License

[MIT](LICENSE)

Made by Jilong Jia, who also builds [Seek Returns](https://seekreturns.com/). It has
free [options and finance calculators](https://seekreturns.com/en/calculators) that
you can use without writing code.
