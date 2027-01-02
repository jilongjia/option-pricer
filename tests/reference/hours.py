"""Writes hours.json: options whose dates have a time of day.

    uv run --no-project --with QuantLib==1.44.1 --with scipy==1.18.1 tests/reference/hours.py

Time is counted in calendar hours, nights and weekends too. The share price drops
by a dividend when the ex-dividend date starts, at 00:00, and the market closes at
the time of day at which the option expires.

QuantLib counts in whole days here. What an option is worth only depends on the
volatility times the square root of the time, and on the rate and the yield times
the time. So each one is priced by it as an option over a year, with these three
changed to fit.

- "QuantLib": no cash dividends, and no barrier or one that counts at every moment.
- "integral": with cash dividends, by the methods of dividends.py and barrier.py,
  which take QuantLib's answer after the last dividend.
- "grid": the barrier counts at every close, by the method of barrier.py.
"""

import datetime
import functools
import itertools
import json
import math
import multiprocessing
import pathlib

import QuantLib as ql

import barrier as barriers
import dividends as plain

VALUATION = "2026-12-28 10:00"
SPOT = plain.SPOT
YEAR = 365


def days_until(text):
    """Calendar days from the valuation, with the hours as a part of a day."""
    gap = datetime.datetime.fromisoformat(text) - datetime.datetime.fromisoformat(VALUATION)
    return gap.total_seconds() / 86400


def over_a_year(days, rate, dividend_yield, volatility):
    years = days / YEAR
    return rate * years, dividend_yield * years, volatility * math.sqrt(years)


def without_dividends(sign, spot, strike, days, rate, dividend_yield, volatility, american):
    rate, dividend_yield, volatility = over_a_year(days, rate, dividend_yield, volatility)
    process = ql.BlackScholesMertonProcess(
        ql.QuoteHandle(ql.SimpleQuote(spot)),
        ql.YieldTermStructureHandle(ql.FlatForward(plain.TODAY, dividend_yield, plain.COUNTER)),
        ql.YieldTermStructureHandle(ql.FlatForward(plain.TODAY, rate, plain.COUNTER)),
        ql.BlackVolTermStructureHandle(
            ql.BlackConstantVol(plain.TODAY, ql.NullCalendar(), volatility, plain.COUNTER)
        ),
    )
    end = plain.TODAY + YEAR
    option = ql.VanillaOption(
        ql.PlainVanillaPayoff(ql.Option.Call if sign > 0 else ql.Option.Put, strike),
        ql.AmericanExercise(plain.TODAY, end) if american else ql.EuropeanExercise(end),
    )
    option.setPricingEngine(
        ql.QdFpAmericanEngine(process, ql.QdFpAmericanEngine.highPrecisionScheme())
        if american
        else ql.AnalyticEuropeanEngine(process)
    )
    return option.NPV()


def put_without_dividends(spot, strike, time, rate, volatility):
    if spot < strike / 20:
        return strike - spot  # Far into where exercising is best.
    return without_dividends(-1, spot, strike, time * 365, rate, 0.0, volatility, True)


whole_days = barriers.quantlib_option


@functools.cache
def quantlib_option(kind, strike, days, rate, dividend_yield, volatility, *barrier):
    changed = over_a_year(days, rate, dividend_yield, volatility)
    return whole_days(kind, strike, YEAR, *changed, *barrier)


# The methods of the other two files then take parts of a day.
plain.put_without_dividends = put_without_dividends
barriers.quantlib_option = quantlib_option


def closes_until(expiration):
    """The days from the valuation to each close: on weekdays, at the time of the expiration."""
    first = days_until(f"{VALUATION[:10]} {expiration[11:]}")
    last = days_until(expiration)
    all_days = [first + day for day in range(round(last - first) + 1)]
    return [day for day in all_days if day > 0 and is_weekday(day)]


def is_weekday(day):
    moment = datetime.datetime.fromisoformat(VALUATION) + datetime.timedelta(days=day)
    return moment.weekday() < 5


def case(option, market, barrier=None, monitoring=None):
    (kind, style, strike), (expiration, drops, rate, dividend_yield, volatility) = option, market
    sign = 1 if kind == "call" else -1
    american = style == "american"
    days = days_until(expiration)
    timed = [(days_until(f"{date} 00:00"), amount) for date, amount in drops]
    if barrier is None and not drops:
        method = "QuantLib"
        price = without_dividends(
            sign, SPOT, strike, days, rate, dividend_yield, volatility, american
        )
    elif barrier is None:
        method = "integral"
        closes = [0.0, *closes_until(expiration)]
        terms = tuple(
            (day / 365, (day - max(close for close in closes if close < day)) / 365, amount)
            for day, amount in timed
        )
        price = plain.value(sign, SPOT, strike, days / 365, rate, volatility, terms, american)
    else:
        terms = (kind, strike), (days, timed, rate, volatility), barrier
        if monitoring == "daily":
            method = "grid"
            closes = {*closes_until(expiration), days}
            coarse, fine = (barriers.daily(*terms, size, closes) for size in (2**14, 2**15))
            price = fine + (fine - coarse) / 3
        else:
            method = "integral" if drops else "QuantLib"
            price = barriers.continuous(SPOT, 0, *terms)
    answer = {"method": method, "type": kind, "style": style, "strike": strike}
    answer["expirationDate"] = expiration
    if barrier:
        hit, level, rebate = barrier
        answer["barrier"] = {
            "level": level,
            "type": hit,
            "monitoring": monitoring,
            "rebate": rebate,
        }
    answer |= {"volatility": volatility, "rate": rate}
    if drops:
        answer["dividends"] = [{"exDate": date, "amount": amount} for date, amount in drops]
    else:
        answer["dividendYield"] = dividend_yield
    return answer | {"price": round(price, 9)}


ql.Settings.instance().evaluationDate = plain.TODAY

# The expiration, the ex-dividend dates with the amounts, rate, dividend yield, volatility.
WITHOUT_DIVIDENDS = [
    (expiration, [], *others)
    for expiration in [
        "2026-12-28 10:05",
        "2026-12-28 16:00",
        "2026-12-29 09:30",
        "2026-12-31 16:00",
        "2027-01-29 16:00",
    ]
    for others in [(0.04, 0.0, 0.15), (0.02, 0.05, 0.5)]
]
# 2027-01-04 is a Monday: the last close before it is on Friday.
WITH_DIVIDENDS = [
    ("2026-12-29 16:00", [("2026-12-29", 1.0)], 0.04, 0.0, 0.3),
    ("2026-12-31 16:00", [("2026-12-30", 0.5)], 0.04, 0.0, 0.5),
    ("2027-01-05 12:30", [("2027-01-04", 2.0)], 0.04, 0.0, 0.2),
    ("2027-01-29 16:00", [("2026-12-29", 1.0), ("2027-01-19", 1.0)], 0.02, 0.0, 0.3),
]
OPTIONS = list(itertools.product(["call", "put"], ["european", "american"], [97.0, 101.0]))
WITH_BARRIER = [("call", "european", 99.0), ("put", "european", 101.0)]
BARRIERS = [
    ("up-and-out", 104.0, 1.0),
    ("up-and-in", 102.0, 0.0),
    ("down-and-out", 97.0, 0.0),
    ("down-and-in", 95.0, 1.0),
]


def has_answer(option, market):
    """American puts need one dividend: see dividends.py."""
    return option[:2] != ("put", "american") or len(market[1]) < 2


if __name__ == "__main__":
    wanted = [
        pair
        for pair in itertools.product(OPTIONS, [*WITHOUT_DIVIDENDS, *WITH_DIVIDENDS])
        if has_answer(*pair)
    ]
    no_yield = [market for market in WITHOUT_DIVIDENDS if market[3] == 0]
    wanted += itertools.product(
        WITH_BARRIER, [*no_yield, *WITH_DIVIDENDS], BARRIERS, ["continuous", "daily"]
    )
    with multiprocessing.Pool(6) as pool:
        cases = pool.starmap(case, wanted, chunksize=1)
    lines = ",\n".join("    " + json.dumps(one) for one in cases)
    source = (
        f"tests/reference/hours.py: QuantLib {ql.__version__}, with the time changed to a year, "
        f"and integration and a grid for dividends and daily closes"
    )
    pathlib.Path(__file__).with_suffix(".json").write_text(
        f'{{\n  "source": "{source}",\n'
        f'  "valuationDate": "{VALUATION}",\n'
        f'  "spot": {SPOT},\n  "cases": [\n{lines}\n  ]\n}}\n'
    )
    print(f"{len(cases)} cases")
