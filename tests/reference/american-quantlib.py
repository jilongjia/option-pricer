"""Writes american-quantlib.json: American options priced by QuantLib.

    uv run --no-project --with QuantLib==1.44.1 tests/reference/american-quantlib.py

No cash dividends. QuantLib's most exact method for these options gives prices
only, so the Greeks are the slopes of its prices with one input moved. Units:
theta per year, vega and rho per 1.00 of volatility and rate.
"""

import datetime
import itertools
import json
import math
import pathlib

import QuantLib as ql

VALUATION = datetime.date(2026, 12, 28)
SPOT = 100.0
STRIKES = [60.0, 90.0, 100.0, 110.0, 160.0]
DAYS = [1, 30, 182, 365, 1095]
VOLATILITIES = [0.1, 0.3, 0.8]
# Only where exercising early can pay; otherwise the option is worth a European one.
KINDS = [
    ("put", 0.04, 0.0),
    ("put", 0.05, 0.015),
    ("call", 0.05, 0.015),
    ("call", 0.0, 0.04),
    ("call", -0.01, 0.03),
]

TODAY = ql.Date(VALUATION.day, VALUATION.month, VALUATION.year)
COUNTER = ql.Actual365Fixed()


def price(kind, strike, days, spot, volatility, rate, dividend_yield):
    process = ql.BlackScholesMertonProcess(
        ql.QuoteHandle(ql.SimpleQuote(spot)),
        ql.YieldTermStructureHandle(ql.FlatForward(TODAY, dividend_yield, COUNTER)),
        ql.YieldTermStructureHandle(ql.FlatForward(TODAY, rate, COUNTER)),
        ql.BlackVolTermStructureHandle(
            ql.BlackConstantVol(TODAY, ql.NullCalendar(), volatility, COUNTER)
        ),
    )
    option = ql.VanillaOption(
        ql.PlainVanillaPayoff(
            ql.Option.Call if kind == "call" else ql.Option.Put, strike
        ),
        ql.AmericanExercise(TODAY, TODAY + days),
    )
    option.setPricingEngine(
        ql.QdFpAmericanEngine(process, ql.QdFpAmericanEngine.highPrecisionScheme())
    )
    return option.NPV()


def case(kind, rate, dividend_yield, strike, days, volatility):
    time = days / 365

    def at(spot=SPOT, vol=volatility, r=rate, q=dividend_yield):
        return price(kind, strike, days, spot, vol, r, q)

    def slope(name, value, move):
        return (at(**{name: value + move}) - at(**{name: value - move})) / (2 * move)

    here = at()
    step = 0.02 * SPOT * volatility * math.sqrt(time)
    vega = slope("vol", volatility, 0.01 * volatility)
    rho = slope("r", rate, 0.0005)
    # The price depends on time only through rate * time, yield * time and
    # volatility^2 * time, so its slope in time follows from the other slopes.
    by_yield = slope("q", dividend_yield, 0.0005)
    by_time = (rate * rho + dividend_yield * by_yield + volatility / 2 * vega) / time
    return {
        "type": kind,
        "strike": strike,
        "expirationDate": (VALUATION + datetime.timedelta(days=days)).isoformat(),
        "volatility": volatility,
        "rate": rate,
        "dividendYield": dividend_yield,
        "price": round(here, 8),
        "delta": round(slope("spot", SPOT, step), 6),
        "gamma": round((at(spot=SPOT + step) - 2 * here + at(spot=SPOT - step)) / step**2, 6),
        "theta": round(-by_time, 5),
        "vega": round(vega, 5),
        "rho": round(rho, 5),
    }


ql.Settings.instance().evaluationDate = TODAY
cases = [
    case(*kind, strike, days, volatility)
    for kind, strike, days, volatility in itertools.product(
        KINDS, STRIKES, DAYS, VOLATILITIES
    )
]
lines = ",\n".join("    " + json.dumps(one) for one in cases)
source = f"QuantLib {ql.__version__}, QdFpAmericanEngine, high precision scheme, Actual/365 Fixed"
pathlib.Path(__file__).with_suffix(".json").write_text(
    f'{{\n  "source": "{source}",\n'
    f'  "units": "theta per year; vega and rho per 1.00",\n'
    f'  "valuationDate": "{VALUATION.isoformat()}",\n'
    f'  "spot": {SPOT},\n  "cases": [\n{lines}\n  ]\n}}\n'
)
print(f"{len(cases)} cases, {source}")
