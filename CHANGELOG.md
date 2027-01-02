# Changelog

What changed in each version, the newest first. While versions start with 0, names
and behavior may still change: from 0.1 to 0.2 your code may have to change, from
0.1.0 to 0.1.1 it should not.

## 0.4.0 (2027-01-02)

- **Your code has to change:** the `expiration` of an option is now called
  `expirationDate`, like `valuationDate` and `exDate`. Write the new name wherever you
  fill in an option or a leg of a strategy; the date itself stays as it is. With the old
  name you get an error that lists the new one.
- `priceStrategy` and `createStrategyPricer` take shares too. The leg
  `{ quantity: 1, type: "underlying" }` is one share of the stock or ETF, for covered
  calls, protective puts and collars. In TypeScript, a `StrategyLeg` can now be such a
  leg, so look at its `type` before you read its `strike` or `volatility`.
- `valuationDate` and `expirationDate` can have a time of day, as in `"2026-12-28 10:00"`, and
  the hours and minutes then count. On its last day an option was worth only what
  exercising it pays; now it can be priced until the minute it ends. All five functions
  take such times. Dates without one give the same prices as before.
- `createOptionPricer` and `createStrategyPricer` are more exact close to the strike for
  two kinds of American option: calls with a dividend that is large for the time left,
  and options over years at a volatility of a few percent. With a strike of 100, prices
  could be off by a few cents, and in rare cases by ten.

## 0.3.0 (2027-01-01)

- Barrier options, which end or only start to count when the share price hits a level:
  an option with a `barrier` is one. The barrier can be looked at all the time or at
  every close, and can have a rebate. `priceOption`, `priceStrategy`,
  `createOptionPricer` and `createStrategyPricer` take them, with cash dividends too.
- In TypeScript, `BarrierOption`, `Barrier`, `BarrierType` and `BarrierMonitoring` are
  new, and `StrategyLeg` allows a third kind of option.

## 0.2.1 (2026-12-30)

- `createStrategyPricer` does for a strategy what `createOptionPricer` does for one
  option: its price at hundreds of spot prices, for a chart, in a fraction of a second,
  where `priceStrategy` takes many. In TypeScript, `StrategyPricer` is new.

## 0.2.0 (2026-12-30)

- Binary options, which pay a fixed amount or nothing at expiration: an option with a
  `payout` is one. `priceOption`, `priceStrategy` and `createOptionPricer` take them,
  with cash dividends too.
- In TypeScript, `BinaryOption` is new, and `StrategyLeg` is now a type that allows
  both kinds of option. It was an interface, so an interface of your own that extends
  it has to become a type as well.

## 0.1.2 (2026-12-30)

- `createOptionPricer` takes about a millisecond or less for hundreds of prices at a
  volatility of 0, where it took about half a second for American puts.
- Prices at a volatility of 0 are exact, from `priceOption`, `priceStrategy` and
  `createOptionPricer`. With a strike of 100, they could be off by up to 0.0004, and
  an American put at its strike was worth slightly more than nothing.

## 0.1.1 (2026-12-29)

- `createOptionPricer` gives the price of one option at any number of spot prices, for
  charts and for finding where a trade breaks even. Hundreds of prices take a few
  hundredths of a second, where `priceOption` takes seconds.
- `priceOption`, `priceStrategy` and `solveImpliedVolatility` are more exact for
  American puts on a share whose dividends use up most of its price. With a strike of
  100, prices could be off by up to about a cent.

## 0.1.0 (2026-12-29)

The first version.

- `priceOption` prices an American or European call or put on a stock or an index.
  It gives the price, delta, gamma, theta, vega and rho, and says whether to
  exercise now.
- `priceStrategy` does the same for several options held together, such as an iron
  condor. Each leg can have a volatility of its own.
- `solveImpliedVolatility` finds the volatility behind a market price.
- Dividends are cash amounts on their ex-dividend dates, or an average yearly yield.
- Anything missing, impossible or misspelled in what is filled in throws an error
  that says what is wrong and where.

Known limits:

- Time is counted in whole days, so prices are coarse in an option's last days.
- An option that needs finite differences, such as an American put, takes tens of
  milliseconds. Many dividends make it slower: about 0.6 seconds with 126 of them.
