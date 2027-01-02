"""Writes barrier.json: options with a barrier.

    uv run --no-project --with QuantLib==1.44.1 --with scipy==1.18.1 tests/reference/barrier.py

- "quantlib": the barrier counts at every moment, and there are no cash
  dividends. Priced by QuantLib's formula.
- "dividends": the same with cash dividends. The price is an average over the
  share price on each ex-dividend date and over whether the barrier was hit on
  the way there, worked out by integration without a grid, with the tools of
  dividends.py. After the last dividend it is QuantLib's formula.
- "daily": the barrier counts at the close of every weekday, with and without
  cash dividends. Values for an even grid of share prices are taken back from one
  close to the one before by Fourier transforms. This is done twice, the second
  time on a grid twice as fine, and how much that changes tells what is left.

An option that only starts at the barrier is followed here in two states, before
and after the hit. The package prices it in another way: as the plain option less
the one that ends at the barrier.
"""

import datetime
import functools
import itertools
import json
import math
import multiprocessing
import pathlib

import numpy as np
import QuantLib as ql
import scipy
from dividends import COARSE, COUNTER, FINE, SPOT, TODAY, VALUATION, average, date, normal
from dividends import value as plain_value
from scipy.interpolate import CubicSpline
from scipy.signal import fftconvolve

TYPES = {
    "up-and-out": ql.Barrier.UpOut,
    "up-and-in": ql.Barrier.UpIn,
    "down-and-out": ql.Barrier.DownOut,
    "down-and-in": ql.Barrier.DownIn,
}


@functools.cache
def quantlib_option(kind, strike, days, rate, dividend_yield, volatility, level, hit, rebate):
    """The option, and the share price to set before it is asked for its price."""
    spot = ql.SimpleQuote(SPOT)
    process = ql.BlackScholesMertonProcess(
        ql.QuoteHandle(spot),
        ql.YieldTermStructureHandle(ql.FlatForward(TODAY, dividend_yield, COUNTER)),
        ql.YieldTermStructureHandle(ql.FlatForward(TODAY, rate, COUNTER)),
        ql.BlackVolTermStructureHandle(
            ql.BlackConstantVol(TODAY, ql.NullCalendar(), volatility, COUNTER)
        ),
    )
    option = ql.BarrierOption(
        TYPES[hit],
        level,
        rebate,
        ql.PlainVanillaPayoff(ql.Option.Call if kind == "call" else ql.Option.Put, strike),
        ql.EuropeanExercise(TODAY + days),
    )
    option.setPricingEngine(ql.AnalyticBarrierEngine(process))
    return option, spot


def by_quantlib(kind, strike, days, volatility, rates, barrier):
    (rate, dividend_yield, rebate), (hit, level) = rates, barrier
    option, _ = quantlib_option(
        kind, strike, days, rate, dividend_yield, volatility, level, hit, rebate
    )
    return {
        "type": kind,
        "strike": strike,
        "expirationDate": date(days),
        "barrier": {"level": level, "type": hit, "monitoring": "continuous", "rebate": rebate},
        "volatility": volatility,
        "rate": rate,
        "dividendYield": dividend_yield,
        "price": option.NPV(),
    }


def paid_at_hit(spot, level, side, time, rate, volatility):
    """What 1 is worth if it is paid when the barrier is hit, by Rubinstein and Reiner."""
    variance = volatility * volatility
    a = (rate - variance / 2) / variance
    b = math.sqrt(a * a + 2 * rate / variance)
    deviation = volatility * math.sqrt(time)
    z = math.log(level / spot) / deviation + b * deviation
    return (level / spot) ** (a + b) * normal(-side * z) + (level / spot) ** (a - b) * normal(
        -side * (z - 2 * b * deviation)
    )


def continuous(spot, now, option, market, barrier):
    """The value on a day, `now`, if the barrier has not been hit before it."""
    (kind, strike), (days, dividends, rate, volatility) = option, market
    hit, level, rebate = barrier
    side = 1 if hit.startswith("up") else -1
    sign = 1 if kind == "call" else -1
    out = hit.endswith("out")
    dividends = [(day, cash) for day, cash in dividends if day > now]

    def after_hit(price, day):
        if out:
            return rebate
        left = tuple(((when - day) / 365, 0, cash) for when, cash in dividends if when > day)
        return plain_value(sign, price, strike, (days - day) / 365, rate, volatility, left, False)

    if side * (spot - level) >= 0:
        return after_hit(spot, now)
    if spot <= 0:
        # A barrier above is out of reach for good.
        return math.exp(-rate * (days - now) / 365) * (max(0, -sign * strike) if out else rebate)
    if not dividends:
        priced, quote = quantlib_option(
            kind, strike, days - now, rate, 0.0, volatility, level, hit, rebate
        )
        quote.setValue(spot)
        return priced.NPV()

    day, cash = dividends[0]
    time = (day - now) / 365
    distance = 2 * math.log(level / spot) / (volatility * volatility * time)

    def at_dividend(price):
        # The share of paths to this price that touched the barrier on the way.
        if side * (price - level) >= 0:
            touched = 1.0
        else:
            touched = math.exp(-distance * math.log(level / price))
        result = 0.0
        if touched < 1:
            result += (1 - touched) * continuous(price - cash, day, option, market, barrier)
        # What is paid at the hit is counted below, and not on this day.
        if not out:
            result += touched * after_hit(price - cash, day)
        return result

    bends = [cash, strike + cash, level, level + cash]
    points = COARSE if len(dividends) > 1 else FINE
    result = average(spot, time, rate, volatility, points, bends, at_dividend)
    if out and rebate > 0:
        result += rebate * paid_at_hit(spot, level, side, time, rate, volatility)
    return result


def daily(option, market, barrier, size, closes=None):
    """On a grid of `size` share prices, even in their logarithms, with one at the barrier.

    `closes` are the days from now at which it counts, if they are not whole ones."""
    (kind, strike), (days, dividends, rate, volatility) = option, market
    hit, level, rebate = barrier
    side = 1 if hit.startswith("up") else -1
    sign = 1 if kind == "call" else -1
    out = hit.endswith("out")
    cash = dict(dividends)
    closes = closes or {day for day in range(1, days) if weekday(day) < 5} | {days}

    edge = math.log(level)
    width = 9 * volatility * math.sqrt(days / 365) + 0.3
    low = min(math.log(SPOT), edge) - width
    step = (max(math.log(SPOT), edge) + width - low) / size
    x = edge + step * (np.arange(size) - round((edge - low) / step))

    moments = sorted(closes | set(cash))
    for day, before in reversed(list(zip(moments, [0, *moments]))):
        drop = cash.get(day, 0.0)
        if day == days:
            # Averaged over each cell, as the payoff bends at the strike.
            inside = ((np.arange(64) + 0.5) / 64 - 0.5) * step
            after = sum(
                np.maximum(0, sign * (np.maximum(0, np.exp(x + at) - drop) - strike))
                for at in inside
            ) / len(inside)
            waiting = after if out else np.full(size, rebate)
        elif drop > 0:
            left = np.log(np.maximum(np.exp(x) - drop, math.exp(x[0])))
            after, waiting = CubicSpline(x, after)(left), CubicSpline(x, waiting)(left)
        if day in closes:
            # The part of each cell that is at the barrier or past it.
            past = np.clip(side * (x - math.log(level + drop)) / step + 0.5, 0, 1)
            waiting = (1 - past) * waiting + past * (rebate if out else after)

        time = (day - before) / 365
        deviation = volatility * math.sqrt(time)
        drift = (rate - volatility * volatility / 2) * time
        reach = math.ceil((9 * deviation + abs(drift)) / step)
        z = (np.arange(-reach, reach + 1) * step - drift) / deviation
        density = np.exp(-z * z / 2) * step / (deviation * math.sqrt(2 * math.pi))
        density *= math.exp(-rate * time)
        after, waiting = (
            fftconvolve(np.pad(values, reach, mode="edge"), density[::-1], mode="valid")
            for values in (after, waiting)
        )
    return float(CubicSpline(x, waiting)(math.log(SPOT)))


def weekday(day):
    return (VALUATION + datetime.timedelta(days=day)).weekday()


def case(monitoring, market, option, barrier):
    (kind, strike), (days, dividends, rate, volatility) = option, market
    hit, level, rebate = barrier
    if monitoring == "daily":
        coarse, fine = (daily(option, market, barrier, size) for size in (2**14, 2**15))
        # Half the step leaves a quarter of the error.
        price, left = fine + (fine - coarse) / 3, abs(fine - coarse) / 3
    else:
        price, left = continuous(SPOT, 0, option, market, barrier), 0
    return left, {
        "type": kind,
        "strike": strike,
        "expirationDate": date(days),
        "barrier": {"level": level, "type": hit, "monitoring": monitoring, "rebate": rebate},
        "rate": rate,
        "volatility": volatility,
        "dividends": [{"exDate": date(day), "amount": amount} for day, amount in dividends],
        "price": round(price, 8),
    }


ql.Settings.instance().evaluationDate = TODAY

# Days to expiration, days to each dividend and its amount, rate, volatility. Day 40 is a Saturday.
MARKETS = [
    (30, [(15, 1.0)], 0.04, 0.3),
    (91, [(40, 3.0)], 0.0, 0.2),
    (182, [(45, 0.5), (136, 0.5)], 0.05, 0.25),
    (365, [(180, 7.0)], 0.06, 0.3),
    (365, [(91, 2.0), (270, 2.0)], 0.02, 0.6),
]
WITHOUT_DIVIDENDS = [(30, [], 0.04, 0.3), (365, [], -0.01, 0.2)]
OPTIONS = [("call", 95.0), ("put", 105.0)]
BARRIERS = [
    ("up-and-out", 105.0, 0.0),
    ("up-and-out", 130.0, 2.0),
    ("up-and-in", 105.0, 2.0),
    ("up-and-in", 130.0, 0.0),
    ("down-and-out", 95.0, 2.0),
    ("down-and-out", 75.0, 0.0),
    ("down-and-in", 95.0, 0.0),
    ("down-and-in", 75.0, 2.0),
]


def lines(cases):
    return ",\n".join("    " + json.dumps(case) for case in cases)


if __name__ == "__main__":
    quantlib = [
        by_quantlib(*wanted)
        for wanted in itertools.product(
            ["call", "put"],
            [90.0, 100.0, 115.0],
            [30, 365],
            [0.15, 0.5],
            # The rate, the dividend yield and the rebate.
            [(0.04, 0.0, 0.0), (0.02, 0.05, 3.0)],
            [
                (hit, level)
                for hit in TYPES
                for level in ([110.0, 140.0] if hit.startswith("up") else [92.0, 65.0])
            ],
        )
    ]
    wanted = [
        *itertools.product(["continuous"], MARKETS, OPTIONS, BARRIERS),
        *itertools.product(["daily"], [*WITHOUT_DIVIDENDS, *MARKETS], OPTIONS, BARRIERS),
    ]
    with multiprocessing.Pool(6) as pool:
        answers = pool.starmap(case, wanted, chunksize=1)
    others = [answer for _, answer in answers]
    dividends = [one for one in others if one["barrier"]["monitoring"] == "continuous"]
    closes = [one for one in others if one["barrier"]["monitoring"] == "daily"]
    source = (
        f"QuantLib {ql.__version__}, AnalyticBarrierEngine, Actual/365 Fixed; with dividends and for "
        f"daily closes tests/reference/barrier.py, by integration and on a grid"
    )
    pathlib.Path(__file__).with_suffix(".json").write_text(
        f'{{\n  "source": "{source}",\n'
        f'  "valuationDate": "{VALUATION.isoformat()}",\n'
        f'  "spot": {SPOT},\n'
        f'  "quantlib": [\n{lines(quantlib)}\n  ],\n'
        f'  "dividends": [\n{lines(dividends)}\n  ],\n'
        f'  "daily": [\n{lines(closes)}\n  ]\n}}\n'
    )
    print(f"{len(quantlib)} by QuantLib, {len(dividends)} with dividends, {len(closes)} daily")
    print(f"scipy {scipy.__version__}; on the grids off by up to about {max(left for left, _ in answers):.1e}")
