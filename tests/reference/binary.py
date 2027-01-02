"""Writes binary.json: binary options, which pay 10 or nothing at expiration.

    uv run --no-project --with QuantLib==1.44.1 tests/reference/binary.py

- "quantlib": without cash dividends, priced by QuantLib. The numbers are as
  QuantLib gives them: theta per year, vega and rho per 1.00 of volatility and
  rate.
- "dividends": on a stock that pays cash dividends. The price is an average over
  the share price on each ex-dividend date, worked out by integration without a
  grid, with the tools of dividends.py.
"""

import datetime
import itertools
import json
import math
import pathlib

import QuantLib as ql
from dividends import COARSE, FINE, MARKETS, SPOT, STRIKES, VALUATION, average, date, normal

PAYOUT = 10.0
DAYS = [1, 30, 365, 1095]
VOLATILITIES = [0.1, 0.3, 0.8]
RATES_AND_YIELDS = [(0.04, 0.0), (0.05, 0.015), (-0.01, 0.03)]


def by_quantlib(kind, strike, days, volatility, rate, dividend_yield):
    today = ql.Date(VALUATION.day, VALUATION.month, VALUATION.year)
    counter = ql.Actual365Fixed()
    process = ql.BlackScholesMertonProcess(
        ql.QuoteHandle(ql.SimpleQuote(SPOT)),
        ql.YieldTermStructureHandle(ql.FlatForward(today, dividend_yield, counter)),
        ql.YieldTermStructureHandle(ql.FlatForward(today, rate, counter)),
        ql.BlackVolTermStructureHandle(
            ql.BlackConstantVol(today, ql.NullCalendar(), volatility, counter)
        ),
    )
    option = ql.VanillaOption(
        ql.CashOrNothingPayoff(
            ql.Option.Call if kind == "call" else ql.Option.Put, strike, PAYOUT
        ),
        ql.EuropeanExercise(today + days),
    )
    option.setPricingEngine(ql.AnalyticEuropeanEngine(process))
    return {
        "type": kind,
        "strike": strike,
        "expirationDate": date(days),
        "volatility": volatility,
        "rate": rate,
        "dividendYield": dividend_yield,
        "price": option.NPV(),
        "delta": option.delta(),
        "gamma": option.gamma(),
        "theta": option.theta(),
        "vega": option.vega(),
        "rho": option.rho(),
    }


def value(sign, spot, strike, time, rate, volatility, dividends):
    """`dividends` holds, the first first, the years until each one and its amount."""
    if spot <= 0:
        return 0.0 if sign > 0 else PAYOUT * math.exp(-rate * time)
    if not dividends:
        deviation = volatility * math.sqrt(time)
        d2 = (math.log(spot / strike) + rate * time) / deviation - deviation / 2
        return PAYOUT * math.exp(-rate * time) * normal(sign * d2)

    until, amount = dividends[0]
    rest = [(when - until, cash) for when, cash in dividends[1:]]
    return average(
        spot,
        until,
        rate,
        volatility,
        COARSE if rest else FINE,
        [amount, strike + amount],
        lambda price: value(sign, price - amount, strike, time - until, rate, volatility, rest),
    )


def by_integration(market, strike, kind):
    days, dividends, rate, volatility = market
    timed = [(day / 365, cash) for day, cash in dividends]
    sign = 1 if kind == "call" else -1
    return {
        "type": kind,
        "strike": strike,
        "expirationDate": date(days),
        "rate": rate,
        "volatility": volatility,
        "dividends": [{"exDate": date(day), "amount": cash} for day, cash in dividends],
        "price": round(value(sign, SPOT, strike, days / 365, rate, volatility, timed), 8),
    }


ql.Settings.instance().evaluationDate = ql.Date(VALUATION.day, VALUATION.month, VALUATION.year)
quantlib = [
    by_quantlib(kind, strike, days, volatility, *rates)
    for kind, strike, days, volatility, rates in itertools.product(
        ["call", "put"], STRIKES, DAYS, VOLATILITIES, RATES_AND_YIELDS
    )
]
integrated = [by_integration(*wanted) for wanted in itertools.product(MARKETS, STRIKES, ["call", "put"])]


def lines(cases):
    return ",\n".join("    " + json.dumps(case) for case in cases)


source = (
    f"QuantLib {ql.__version__}, AnalyticEuropeanEngine with CashOrNothingPayoff, Actual/365 Fixed; "
    f"with dividends tests/reference/binary.py, by integration"
)
pathlib.Path(__file__).with_suffix(".json").write_text(
    f'{{\n  "source": "{source}",\n'
    f'  "units": "theta per year; vega and rho per 1.00",\n'
    f'  "valuationDate": "{VALUATION.isoformat()}",\n'
    f'  "spot": {SPOT},\n  "payout": {PAYOUT},\n'
    f'  "quantlib": [\n{lines(quantlib)}\n  ],\n'
    f'  "dividends": [\n{lines(integrated)}\n  ]\n}}\n'
)
print(f"{len(quantlib)} cases by QuantLib, {len(integrated)} with dividends")
