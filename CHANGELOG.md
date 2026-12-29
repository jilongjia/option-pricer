# Changelog

What changed in each version, the newest first. While versions start with 0, names
and behavior may still change: from 0.1 to 0.2 your code may have to change, from
0.1.0 to 0.1.1 it should not.

## 0.1.0 (not released yet)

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
