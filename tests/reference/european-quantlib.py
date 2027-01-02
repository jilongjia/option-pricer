"""Writes european-quantlib.json: European options priced by QuantLib.

    uv run --no-project --with QuantLib==1.44.1 tests/reference/european-quantlib.py

The numbers are as QuantLib gives them: theta per year, vega and rho per 1.00
of volatility and rate.
"""

import datetime
import itertools
import json
import pathlib

import QuantLib as ql

VALUATION = datetime.date(2026, 12, 28)
SPOT = 100.0
STRIKES = [60.0, 90.0, 100.0, 110.0, 160.0]
DAYS = [1, 30, 182, 365, 1095]
VOLATILITIES = [0.1, 0.3, 0.8]
RATES_AND_YIELDS = [(0.04, 0.0), (0.05, 0.015), (-0.01, 0.03)]


def ql_date(date):
    return ql.Date(date.day, date.month, date.year)


def price(kind, strike, days, volatility, rate, dividend_yield):
    today = ql_date(VALUATION)
    expiration = VALUATION + datetime.timedelta(days=days)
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
        ql.PlainVanillaPayoff(
            ql.Option.Call if kind == "call" else ql.Option.Put, strike
        ),
        ql.EuropeanExercise(ql_date(expiration)),
    )
    option.setPricingEngine(ql.AnalyticEuropeanEngine(process))
    return {
        "type": kind,
        "strike": strike,
        "expirationDate": expiration.isoformat(),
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


ql.Settings.instance().evaluationDate = ql_date(VALUATION)
cases = [
    price(kind, strike, days, volatility, *rates)
    for kind, strike, days, volatility, rates in itertools.product(
        ["call", "put"], STRIKES, DAYS, VOLATILITIES, RATES_AND_YIELDS
    )
]
lines = ",\n".join("    " + json.dumps(case) for case in cases)
source = f"QuantLib {ql.__version__}, AnalyticEuropeanEngine, Actual/365 Fixed"
path = pathlib.Path(__file__).with_suffix(".json")
path.write_text(
    f'{{\n  "source": "{source}",\n'
    f'  "units": "theta per year; vega and rho per 1.00",\n'
    f'  "valuationDate": "{VALUATION.isoformat()}",\n'
    f'  "spot": {SPOT},\n  "cases": [\n{lines}\n  ]\n}}\n'
)
print(f"{len(cases)} cases, {source}")
