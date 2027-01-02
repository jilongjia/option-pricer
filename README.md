# option-pricer

Option pricing for stocks, ETFs and stock indices, in TypeScript and JavaScript.

- **American and European** calls and puts, with early exercise.
- **Cash dividends on their dates**, or an average yield for an index.
- **Greeks** in the units that brokers show, and whether to exercise now.
- **Strategies** of several options, such as an iron condor, also with shares, such as a
  covered call.
- **Binary options**, which pay a fixed amount or nothing.
- **Barrier options**, which end or start to count when the share price hits a level.
- **Implied volatility** from a market price.
- **Hours and minutes** in the last days of an option, also on the day it ends (0DTE).
- **Many share prices at once**, for charts of an option or a strategy: hundreds in a
  fraction of a second.

**Try it without code:** the option calculators on
[Seek Returns](https://seekreturns.com/en/calculators) get their prices from this package.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/jilongjia/option-pricer/main/docs/american-put-dark.svg">
  <img src="https://raw.githubusercontent.com/jilongjia/option-pricer/main/docs/american-put-light.svg" width="760" alt="The price of an American put by share price, from this package and from the Black-Scholes formula. When the share falls far, the formula gives less than exercising the put pays.">
</picture>

The Black-Scholes formula is for European options, and leaves out that an American one can
be exercised early. With the share at 70, this put is worth 30.00, which is what exercising
it pays. The formula says 26.47.

This package has no dependencies and needs nothing that only Node.js has. Its prices are
[checked](#how-it-is-checked) against more than 1,500 answers from QuantLib, a widely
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
  { type: "put", style: "american", strike: 95, expirationDate: "2027-01-27" },
  // The underlying: the stock, ETF or index it is on
  { spot: 100, volatility: 0.3, dividends: [{ exDate: "2027-01-12", amount: 1 }] },
  // The market: the day, and the interest rate
  { valuationDate: "2026-12-28", rate: 0.04 },
);

result.price; // 1.624
result.delta; // -0.290
result.exerciseNow; // false
```

## The five functions

| Function | You give | You get |
| --- | --- | --- |
| [`priceOption`](#what-you-get-back) | An option, the underlying, the market | Its price, its Greeks, and whether to exercise now |
| [`priceStrategy`](#price-a-strategy) | A list of options and shares, the underlying, the market | The same for all of them together, and for each one |
| [`solveImpliedVolatility`](#find-the-implied-volatility) | An option, the underlying, the market, a market price | The volatility that gives that price |
| [`createOptionPricer`](#price-at-many-spot-prices) | An option, the underlying, the market | A quick way to its price at any spot price |
| [`createStrategyPricer`](#price-at-many-spot-prices) | A list of options and shares, the underlying, the market | The same for all of them together |

Each works by itself. If you do not know the volatility, find it with
`solveImpliedVolatility` and fill it in for the others.

## What to fill in

**The option**

| Field | |
| --- | --- |
| `type` | `"call"` or `"put"` |
| `style` | `"american"`, which can be exercised on any day, or `"european"`, only on the last. Options on US stocks and ETFs are American; many on indices are European |
| `strike` | The strike price |
| `expirationDate` | The last day of the option, in its [last days](#count-the-hours-in-the-last-days) with the time at which it ends |
| `payout` | Only for a [binary option](#price-a-binary-option): what it pays if it does |
| `barrier` | Only for a [barrier option](#price-a-barrier-option): where the barrier is and what it does |

**The underlying**

| Field | |
| --- | --- |
| `spot` | The price of the stock or ETF now, or the level of the index |
| `volatility` | Yearly volatility: `0.3` for 30% |
| `dividends` | Optional, for a stock or ETF: a list of `{ exDate, amount }`, with the ex-dividend date (not the payment date) and the cash per share |
| `dividendYield` | Optional, for an index: the average yearly dividend yield, `0.015` for 1.5% |

**The market**

| Field | |
| --- | --- |
| `valuationDate` | The day to value the option on, usually today, in its [last days](#count-the-hours-in-the-last-days) with a time |
| `rate` | Yearly risk-free interest rate: `0.04` for 4%. Usually the yield of government debt that ends at about the same time as the option |

- **Percentages are decimals.** 4% is `0.04`, not `4`. `rate` and `dividendYield` are
  continuously compounded; `Math.log(1 + 0.04)` turns 4% a year into that. The
  difference is small.
- **Dates are text**, `"YYYY-MM-DD"`, or `"YYYY-MM-DD HH:MM"` with a time. For today,
  take the date where the option is traded. For the US, this gives it (Sweden writes
  dates in this way):
  `new Date().toLocaleDateString("sv-SE", { timeZone: "America/New_York" })`.
  `new Date().toISOString()` gives the date in UTC, which in the evening in New York
  is already the next day.
- **Without dividends filled in, none are assumed.** If the stock or ETF does pay one
  before the expiration, the price is off. Fill in `dividends` or
  `dividendYield`, not both.
- **One list of dividends serves all expirations.** Those after the expiration, or
  on or before the valuation date, are left out. Later ones that have not been
  announced yet are for you to estimate.

A mistake throws an error that says what is wrong and where. So does a field that
is not in these tables, as it is usually misspelled or in the wrong place:

```text
market.rate is 4, which means 400%. Write 4% as 0.04.
option.dividends is not a known field. The fields of option are type, style, strike, expirationDate, payout, barrier.
```

**In TypeScript**, name the type of an option that you keep in a variable:

```ts
import { type Market, type Underlying, type VanillaOption, priceOption } from "option-pricer";

const option: VanillaOption = { type: "put", style: "american", strike: 95, expirationDate: "2027-01-27" };
const underlying: Underlying = { spot: 100, volatility: 0.3, dividends: [{ exDate: "2027-01-12", amount: 1 }] };
const market: Market = { valuationDate: "2026-12-28", rate: 0.04 };

const { price } = priceOption(option, underlying, market); // 1.624
```

Without `VanillaOption`, TypeScript takes `"put"` for any text and reports that
`Type 'string' is not assignable to type 'OptionType'`. A list of legs needs
`StrategyLeg[]` for the same reason. For the underlying and the market the type is
not needed, but it shows mistakes while you write. An underlying without a
volatility is an `UnderlyingWithoutVolatility`, and one without a spot price an
`UnderlyingWithoutSpot`. For `createStrategyPricer` it may have neither, and is a
`Partial<Underlying>`.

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

const expirationDate = "2027-01-27";
const result = priceStrategy(
  [
    { quantity: 1, type: "put", style: "american", strike: 90, expirationDate, volatility: 0.34 },
    { quantity: -1, type: "put", style: "american", strike: 95, expirationDate, volatility: 0.32 },
    { quantity: -1, type: "call", style: "american", strike: 105, expirationDate, volatility: 0.28 },
    { quantity: 1, type: "call", style: "american", strike: 110, expirationDate, volatility: 0.27 },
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
- **Expirations** may differ too, but all legs are on the same stock, ETF or index.

### Add shares

A leg can also be the stock or ETF itself. Its `type` is `"underlying"`, and it has no
other field than that and a `quantity`. This is a covered call, a share with a call sold
on it:

```ts
import { priceStrategy } from "option-pricer";

const result = priceStrategy(
  [
    { quantity: 1, type: "underlying" },
    { quantity: -1, type: "call", style: "american", strike: 105, expirationDate: "2027-01-27" },
  ],
  { spot: 100, volatility: 0.28, dividends: [{ exDate: "2027-01-12", amount: 1 }] },
  { valuationDate: "2026-12-28", rate: 0.04 },
);

result.price; // 98.793: the share at 100, less the call that you sold
result.delta; // 0.737: it moves like that much of a share
```

A protective put is a share with a put that you bought, and a collar is a share with both.

- **One share goes with one option**, as all prices here are per share. For 100 shares and
  one contract on 100 shares, fill in `100` and `-100`, not `100` and `-1`.
- **A share is worth `spot`**, whatever you paid for it. Its delta is 1, and its other
  Greeks are 0. Dividends that you have received are not counted.
- **An index cannot be bought**, only an ETF that follows it. That has a price and options
  of its own.

## Price a binary option

A binary option, also called a digital option, pays a fixed amount or nothing. Give
the option a `payout`, and it is one. This call pays 100 if the stock is at 100 or
higher on the last day:

```ts
import { priceOption } from "option-pricer";

const result = priceOption(
  { type: "call", style: "european", strike: 100, expirationDate: "2027-01-27", payout: 100 },
  { spot: 100, volatility: 0.3 },
  { valuationDate: "2026-12-28", rate: 0.04 },
);

result.price; // 49.65
result.delta; // 4.62
```

- **The price is in the unit of `payout`.** Fill in what one contract pays, and you
  get the price of one contract. Do not multiply it by 100 again.
- **A call pays at the strike or above it, a put below it.** Only the last day
  counts, so `style` has to be `"european"`.
- **Vega, theta and gamma can be above or below 0.** As a rule, an option that would
  pay as things stand gains when time passes and loses when volatility rises. For one
  that would not pay, it is the other way round.
- **Delta and gamma get very large** in the last days if the stock is near the
  strike. The delta above is 4.62 with 30 days left, and 25.40 with one day left.
- **It works in the other functions too**, but not in `solveImpliedVolatility`: the
  same price often fits two volatilities.
- **In TypeScript**, the type is `BinaryOption`. It reports a `payout` that you forgot;
  without one, the option is priced as an ordinary one.

**The price can differ from the market's** when the volatility comes from the market.
Take that of an ordinary option with the same strike and expiration. It gives the
right price for that option, but does not say how likely the stock is to end above
the strike. That also depends on how volatility changes from strike to strike.

To count that in, build the binary option from two ordinary ones, with strikes just
below and just above and a volatility for each. The quantity is the payout divided by
the distance between the strikes. Here volatility falls by 0.4 percentage points when
the strike rises by 1:

```ts
import { priceStrategy } from "option-pricer";

const expirationDate = "2027-01-27";
const result = priceStrategy(
  [
    { quantity: 100, type: "call", style: "european", strike: 99.5, expirationDate, volatility: 0.302 },
    { quantity: -100, type: "call", style: "european", strike: 100.5, expirationDate, volatility: 0.298 },
  ],
  { spot: 100 },
  { valuationDate: "2026-12-28", rate: 0.04 },
);

result.price; // 54.20
```

## Price a barrier option

A barrier option ends, or only starts to count, when the share price hits a level
before the expiration. Give the option a `barrier`, and it is one. This call ends if
the stock closes at 120 or higher on any day until then:

```ts
import { priceOption } from "option-pricer";

const result = priceOption(
  {
    type: "call",
    style: "european",
    strike: 100,
    expirationDate: "2027-03-26",
    barrier: { level: 120, type: "up-and-out", monitoring: "daily" },
  },
  { spot: 100, volatility: 0.3 },
  { valuationDate: "2026-12-28", rate: 0.04 },
);

result.price; // 2.256
result.delta; // 0.056
```

Without the barrier, this call is worth 6.335.

| Field of `barrier` | |
| --- | --- |
| `level` | The share price at which the barrier is |
| `type` | `"up-and-out"`, `"up-and-in"`, `"down-and-out"` or `"down-and-in"`. Up: it is hit at the level or above. Down: at the level or below. Out: the option ends there. In: it only counts from there on |
| `monitoring` | When the share price is looked at: `"continuous"` for every moment, `"daily"` for the close of every weekday |
| `rebate` | Optional: what you get per share if the option comes to nothing because of the barrier. With out, it is paid when the barrier is hit; with in, at expiration, if it never was |

- **`monitoring` changes the price**, so look up in the contract which one it is. With
  `"continuous"`, the call above is worth 1.974.
- **If `spot` is at the barrier or past it, it has been hit.** An option that ends there
  is then worth its rebate, and one that starts there is an ordinary option. If it was
  hit on an earlier day and the price has come back since, you have to know: leave the
  `barrier` out for one that has started.
- **Delta can be below 0 for a call.** Close to the barrier, a higher share price makes
  it more likely that the option ends. At 115, the delta of the call above is -0.179.
  Delta and gamma get very large there in the last days.
- **Holidays are not known.** With `"daily"`, they count as days with a close. The last
  day always counts. If you fill in [times](#count-the-hours-in-the-last-days), the close
  of every day is at the time at which the option ends.
- **Only European options can have one**, with one level for the whole life of the
  option, and without a `payout`.
- **It works in the other functions too**, but not in `solveImpliedVolatility`: the
  same price often fits two volatilities.
- **In TypeScript**, the type is `BarrierOption`. It reports a `barrier` that you forgot;
  without one, the option is priced as an ordinary one.

**The price can differ from the market's**, more than for an ordinary option. What counts
is how likely the stock is to hit the barrier and where it ends, and one volatility only
says that roughly if volatility changes from strike to strike.

## Find the implied volatility

The spot price and the rate can be looked up; the volatility cannot. This finds
the one at which the option is worth what the market pays for it, here 1.80:

```ts
import { solveImpliedVolatility } from "option-pricer";

const volatility = solveImpliedVolatility(
  { type: "put", style: "american", strike: 95, expirationDate: "2027-01-27" },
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

## Count the hours in the last days

Without a time of day, time is counted in whole days, and on its last day an option is
worth only what exercising it pays. Add a time to both dates, and the hours and minutes
count too. This call on an index ends in six hours:

```ts
import { priceOption } from "option-pricer";

const result = priceOption(
  { type: "call", style: "european", strike: 6000, expirationDate: "2026-12-28 16:00" },
  { spot: 6000, volatility: 0.15 },
  { valuationDate: "2026-12-28 10:00", rate: 0.04 },
);

result.price; // 9.48
result.theta; // -19.12
```

- **Both dates need a time, or neither.** Write it as `"YYYY-MM-DD HH:MM"`, with 24 hours
  to a day: three in the afternoon is `15:00`, and `03:00` is at night. Seconds may follow.
- **Both are times on a clock where the option is traded.** For now in New York, this
  gives the text to fill in:
  `new Date().toLocaleString("sv-SE", { timeZone: "America/New_York" })`.
  (`"sv-SE"` is for Sweden, where dates and times happen to be written in this way.)
- **Look up when the option ends.** Most US options do at 16:00 in New York, but the
  monthly ones on the S&P 500 are settled at the opening prices of their last morning.
- **Nights and weekends count** like any other hours. Some services only count the hours
  in which the market is open, and then give another volatility for the same price. In
  the last days that makes a large difference, so find the volatility with
  [`solveImpliedVolatility`](#find-the-implied-volatility) and the same two times.
- **Theta is still for a whole day.** With less than a day left it can be more than the
  price, as above. Divide it by 24 for one hour.
- **Ex-dividend dates have no time.** The share price drops when the day starts. The last
  chance to exercise ahead of that is the close before it, which is taken to be at the
  time of day at which the option ends. Earlier on that day, `exerciseNow` is mostly
  `false` for a call, as nothing is lost by waiting: ask for the time of the close.

All five functions take these times.

## Price at many spot prices

A chart of an option's price needs it at hundreds of spot prices, and `priceOption`
would start from the beginning for each. This does the work they share once:

```ts
import { createOptionPricer } from "option-pricer";

const pricer = createOptionPricer(
  { type: "put", style: "american", strike: 95, expirationDate: "2027-01-27" },
  { volatility: 0.3, dividends: [{ exDate: "2027-01-12", amount: 1 }] },
  { valuationDate: "2026-12-28", rate: 0.04 },
);

pricer.priceAt(100); // 1.624
pricer.priceAt(90); // 6.846
const chart = [80, 85, 90, 95, 100, 105, 110].map(pricer.priceAt);
```

For a strategy, `createStrategyPricer` takes the list of legs that `priceStrategy`
takes. This is the iron condor from above:

```ts
import { createStrategyPricer } from "option-pricer";

const expirationDate = "2027-01-27";
const pricer = createStrategyPricer(
  [
    { quantity: 1, type: "put", style: "american", strike: 90, expirationDate, volatility: 0.34 },
    { quantity: -1, type: "put", style: "american", strike: 95, expirationDate, volatility: 0.32 },
    { quantity: -1, type: "call", style: "american", strike: 105, expirationDate, volatility: 0.28 },
    { quantity: 1, type: "call", style: "american", strike: 110, expirationDate, volatility: 0.27 },
  ],
  { dividends: [{ exDate: "2027-01-12", amount: 1 }] },
  { valuationDate: "2026-12-28", rate: 0.04 },
);

pricer.priceAt(100); // -1.906
pricer.priceAt(90); // -3.187
```

- **The prices are those of `priceOption` and `priceStrategy`**, without the Greeks. For
  a strategy you get the total only; for one leg by itself, use `createOptionPricer`.
- **Only the spot price is left open.** For another day, volatility or rate, create a
  new one. A `spot` in the underlying is not needed, and not used.
- **Any spot price from 0 up will do**, also one that you only know later, as in a
  search for the price at which you break even.

## Good to know

- **These are prices of a model**, which takes one volatility until the
  expiration. The market may pay something else. None of this is investment advice.
- **Time is counted in calendar days**, 365 to a year. If the dates have no time of day,
  these are whole days. In the last days that is coarse: with one day left, the price can
  be off by a tenth or more, so [fill in the times](#count-the-hours-in-the-last-days).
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
| With a barrier | Integration: from the expiration back to today, from one close or dividend to the one before | Looked at every day, 0.01 seconds over three months, about 0.1 over a year, and up to 0.6 over three years. Looked at all the time, a few milliseconds or less |
| All others | Finite differences: from the expiration back to today, on a grid of share prices | Tens of milliseconds, and more with many dividends |

Every dividend before the expiration adds to the time of finite differences. Over two
and a half years, quarterly dividends take about 0.1 seconds, and weekly ones about
0.6. An implied volatility takes two to four times as long as a price.

An option that only starts at its barrier is priced as the ordinary option less the one
that ends there, as exactly one of the two counts in the end. With cash dividends, that
takes finite differences for the ordinary one as well.

`createOptionPricer` reads all prices from one grid around the strike, as every row
of it is the answer for one share price. `createStrategyPricer` does that for each
leg: hundreds of prices of an iron condor take about 0.1 seconds over a month, and 0.4
over two and a half years with quarterly dividends.

With a barrier there is no such grid. The prices share the whole way back but the last
step, to today: hundreds for an option that is looked at every day for a year take about
0.05 seconds.

Far from the strike the grid ends, and the option pays what it is certain to pay,
where that can be shown to be right. Any other spot price gets a grid of its own. That
is rare, and takes as long as one price does otherwise: mostly for puts at a spot price
close to what the dividends add up to, and for American options at a volatility of
about 1% or less. At a volatility of 0 the share price can only move in one way, and
no grid is needed.

## How it is checked

| Against | Options | Largest difference in price |
| --- | ---: | ---: |
| QuantLib, European | 450 | below 0.0000000001 |
| QuantLib, American without cash dividends | 375 | below 0.001, and below 0.0001 for 95% of them |
| With cash dividends: a second method written for this check (104), and QuantLib (8) | 112 | below 0.0002 |
| QuantLib, binary without cash dividends | 288 | below 0.0000000001 |
| Binary with cash dividends: a second method written for this check | 56 | below 0.00001 |
| QuantLib, with a barrier looked at all the time, without cash dividends | 384 | below 0.000000001 |
| The same with cash dividends: a second method written for this check | 80 | below 0.00005 |
| With a barrier looked at every day, with and without cash dividends: another second method | 112 | below 0.00005 |
| With times of day, from five minutes to a month before the end: QuantLib (120), and second methods with cash dividends or daily closes (134) | 254 | below 0.00005 |

- The share price is 100 in all of them, so 0.001 is a tenth of a cent on a $100
  stock. The binary options pay 10.
- `createOptionPricer` is compared with `priceOption`, for 140 options drawn at random
  and 28 chosen ones: the difference is below 0.0002. It is also checked against the
  answers with cash dividends, and every third American one from QuantLib.
- `createStrategyPricer` is compared with `priceStrategy`, for ten strategies: the
  difference is below 0.00001.
- The Greeks are compared with QuantLib's too, and with prices worked out again
  with one input moved.
- Strategies are compared with the sums of QuantLib's prices, and with combinations
  whose worth is known without a model, such as a box spread, or a share with a put
  bought and a call sold.
- Six examples from the textbooks of Hull and Haug give the printed answers. They
  were taken from the documentation of the npm package options-greeks, not from the
  books themselves.

This shows that the model is worked out right, not that the market agrees with it.
The answers and where they are from are in [`tests/reference`](tests/reference).

## Scope

Binary options that pay as soon as the strike is touched are planned. Options on
interest rates, currencies and credit, live quotes, backtesting and charts are not.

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
| `src/pricer.ts` | `createOptionPricer` and `createStrategyPricer` |
| `src/method.ts` | Checks what was filled in and picks the method |
| `src/products` | What an option pays and when, without knowing how it is priced; strategies made of options and shares |
| `src/underlying.ts` | The stock, ETF or index: spot price, volatility, dividends |
| `src/market.ts` | The valuation date and the interest rate |
| `src/engines` | The pricing methods, one folder each, and the Greeks that a method does not give itself |
| `src/dates.ts` | From calendar dates and times of day to time in years |
| `src/math` | Mathematics shared by the other parts |
| `src/checks.ts` | Checks on what was filled in |
| `tests/reference` | Answers from other sources that the prices are checked against |
| `docs` | The picture at the top, and the script that draws it |

## License

[MIT](LICENSE)

Made by Jilong Jia, who also builds [Seek Returns](https://seekreturns.com/).
