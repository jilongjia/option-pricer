"""Writes dividends.json: options on a stock that pays cash dividends.

    uv run --no-project --with QuantLib==1.44.1 tests/reference/dividends.py

The share price drops by the dividend on the ex-dividend date.

- "integral": the price is an average over the share price on each ex-dividend
  date, worked out here with Gauss-Legendre integration and no grid. This holds
  for European options; for American calls, which with a rate of 0 or more are
  only ever exercised on the last weekday before an ex-dividend date; and for
  American puts with one
  dividend that is worth more than the interest on the strike until then, so
  that nobody exercises before it. After it they are worth what QuantLib's most
  exact method for options without dividends says.
- "QuantLib": the other American puts, on QuantLib's own grid of 4000 by 4000
  points. In the cases that both methods can do, that grid is off by up to
  0.002.
"""

import datetime
import functools
import itertools
import json
import math
import multiprocessing
import pathlib

import QuantLib as ql

VALUATION = datetime.date(2026, 12, 28)
SPOT = 100.0
REACH = 9.0  # Standard deviations to integrate over.


def legendre(count):
    """Points and weights of Gauss-Legendre integration from -1 to 1."""
    result = []
    for i in range(count):
        x = math.cos(math.pi * (i + 0.75) / (count + 0.5))
        for _ in range(100):
            before, here = 1.0, x
            for n in range(2, count + 1):
                before, here = here, ((2 * n - 1) * x * here - (n - 1) * before) / n
            slope = count * (x * here - before) / (x * x - 1)
            x, old = x - here / slope, x
            if abs(x - old) < 1e-15:
                break
        result.append((x, 2 / ((1 - x * x) * slope * slope)))
    return result


FINE = legendre(16)
COARSE = legendre(8)
# Gauss-Hermite points and weights, for the average of a smooth value over a few days.
HERMITE = [
    (-2.8569700138728056, 0.0112574113277207),
    (-1.3556261799742659, 0.2220759220056126),
    (0.0, 0.5333333333333333),
    (1.3556261799742659, 0.2220759220056126),
    (2.8569700138728056, 0.0112574113277207),
]
DAY = 1 / 365


def normal(x):
    return math.erfc(-x / math.sqrt(2)) / 2


def black_scholes(sign, spot, strike, time, rate, volatility):
    if spot <= 0:
        return 0.0 if sign > 0 else strike * math.exp(-rate * time)
    deviation = volatility * math.sqrt(time)
    d1 = (math.log(spot / strike) + rate * time) / deviation + deviation / 2
    return sign * (
        spot * normal(sign * d1)
        - strike * math.exp(-rate * time) * normal(sign * (d1 - deviation))
    )


TODAY = ql.Date(VALUATION.day, VALUATION.month, VALUATION.year)
COUNTER = ql.Actual365Fixed()


def put_without_dividends(spot, strike, time, rate, volatility):
    if spot < strike / 20:
        return strike - spot  # Far into where exercising is best.
    process = ql.BlackScholesMertonProcess(
        ql.QuoteHandle(ql.SimpleQuote(spot)),
        ql.YieldTermStructureHandle(ql.FlatForward(TODAY, 0.0, COUNTER)),
        ql.YieldTermStructureHandle(ql.FlatForward(TODAY, rate, COUNTER)),
        ql.BlackVolTermStructureHandle(
            ql.BlackConstantVol(TODAY, ql.NullCalendar(), volatility, COUNTER)
        ),
    )
    option = ql.VanillaOption(
        ql.PlainVanillaPayoff(ql.Option.Put, strike),
        ql.AmericanExercise(TODAY, TODAY + round(time * 365)),
    )
    option.setPricingEngine(
        ql.QdFpAmericanEngine(process, ql.QdFpAmericanEngine.highPrecisionScheme())
    )
    return option.NPV()


def average(spot, time, rate, volatility, points, bends, result):
    """What `result` of the share price after some time is worth now.

    Integrated in pieces, up to and from the prices where the result bends.
    """
    deviation = volatility * math.sqrt(time)
    drift = (rate - volatility * volatility / 2) * time
    edges = [(math.log(at / spot) - drift) / deviation for at in bends]
    edges = [edge for edge in edges if -REACH < edge < REACH]
    edges = sorted(edges + [k - REACH for k in range(int(2 * REACH) + 1)])
    total = 0.0
    for start, end in zip(edges, edges[1:]):
        half = (end - start) / 2
        for x, weight in points:
            z = start + half * (1 + x)
            density = math.exp(-z * z / 2) / math.sqrt(2 * math.pi)
            total += half * weight * density * result(spot * math.exp(drift + deviation * z))
    return math.exp(-rate * time) * total


def value(sign, spot, strike, time, rate, volatility, dividends, american):
    """`dividends` holds, the first first, the years until each one, how many years
    before it the last chance to exercise is, and its amount."""
    if spot <= 0:
        # A put pays the strike: at once, or only at expiration.
        wait = 0 if american else time
        return 0.0 if sign > 0 else strike * math.exp(-rate * wait)
    if not dividends:
        if american and sign < 0:
            return put_without_dividends(spot, strike, time, rate, volatility)
        return black_scholes(sign, spot, strike, time, rate, volatility)

    until, gap, amount = dividends[0]
    bends = [amount, strike + amount]
    points = COARSE if len(dividends) > 1 else FINE
    if american and sign > 0:
        terms = (strike, time - until, rate, volatility, dividends)

        def last_chance(price):
            return max(kept_over_drop(price, *terms), price - strike)

        if until - gap < 1e-9:
            return last_chance(spot)
        bends.append(exercised_above(*terms))
        return average(spot, until - gap, rate, volatility, points, bends, last_chance)

    rest = tuple((when - until, *others) for when, *others in dividends[1:])

    def after_drop(price):
        return value(
            sign, price - amount, strike, time - until, rate, volatility, rest, american
        )

    return average(spot, until, rate, volatility, points, bends, after_drop)


def kept_over_drop(price, strike, left, rate, volatility, dividends):
    """An American call at the last chance before an ex-date, if it is not exercised."""
    until, gap, amount = dividends[0]
    rest = tuple((when - until, *others) for when, *others in dividends[1:])

    def after_drop(at):
        return value(1, at - amount, strike, left, rate, volatility, rest, True)

    if left < 10 * DAY:
        bends = [amount, strike + amount]
        return average(price, gap, rate, volatility, COARSE, bends, after_drop)
    deviation = volatility * math.sqrt(gap)
    drift = (rate - volatility * volatility / 2) * gap
    return math.exp(-rate * gap) * sum(
        weight * after_drop(price * math.exp(drift + deviation * z)) for z, weight in HERMITE
    )


@functools.cache
def exercised_above(strike, *terms):
    """The share price from which exercising the call at the last chance is best."""
    low, high = strike, strike * 1e4
    if kept_over_drop(high, strike, *terms) > high - strike:
        return high
    for _ in range(60):
        middle = (low + high) / 2
        if kept_over_drop(middle, strike, *terms) > middle - strike:
            low = middle
        else:
            high = middle
    return high


def quantlib(sign, strike, days, rate, volatility, dividends, american, size):
    process = ql.BlackScholesMertonProcess(
        ql.QuoteHandle(ql.SimpleQuote(SPOT)),
        ql.YieldTermStructureHandle(ql.FlatForward(TODAY, 0.0, COUNTER)),
        ql.YieldTermStructureHandle(ql.FlatForward(TODAY, rate, COUNTER)),
        ql.BlackVolTermStructureHandle(
            ql.BlackConstantVol(TODAY, ql.NullCalendar(), volatility, COUNTER)
        ),
    )
    option = ql.VanillaOption(
        ql.PlainVanillaPayoff(ql.Option.Call if sign > 0 else ql.Option.Put, strike),
        ql.AmericanExercise(TODAY, TODAY + days)
        if american
        else ql.EuropeanExercise(TODAY + days),
    )
    schedule = ql.DividendSchedule(
        [ql.FixedDividend(amount, TODAY + day) for day, amount in dividends]
    )
    option.setPricingEngine(
        ql.FdBlackScholesVanillaEngine(process, schedule, size, size, 10)
    )
    return option.NPV()


ql.Settings.instance().evaluationDate = TODAY

# Days to expiration, days to each dividend and its amount, rate, volatility.
MARKETS = [
    (30, [(15, 1.0)], 0.04, 0.3),
    (30, [(1, 1.0)], 0.04, 0.3),
    (30, [(29, 1.0)], 0.04, 0.3),
    (182, [(45, 0.5), (136, 0.5)], 0.04, 0.2),
    (365, [(180, 7.0)], 0.06, 0.3),
    (365, [(91, 2.0), (270, 2.0)], 0.02, 0.6),
    (1095, [(400, 25.0)], 0.05, 0.4),
]
STRIKES = [80.0, 95.0, 100.0, 120.0]


def last_weekday_before(day):
    """Options can only be exercised while the market is open."""
    day -= 1
    while (VALUATION + datetime.timedelta(days=day)).weekday() >= 5:
        day -= 1
    return day


def date(days):
    return (VALUATION + datetime.timedelta(days=days)).isoformat()


def case(market, strike, kind, style):
    days, dividends, rate, volatility = market
    sign = 1 if kind == "call" else -1
    american = style == "american"
    first, amount = dividends[0]
    waits = len(dividends) == 1 and strike * (math.exp(rate * first / 365) - 1) < amount
    if american and kind == "put" and not waits:
        method = "QuantLib"
        price = quantlib(sign, strike, days, rate, volatility, dividends, True, 4000)
    else:
        method = "integral"
        timed = tuple(
            (day / 365, (day - last_weekday_before(day)) / 365, cash) for day, cash in dividends
        )
        price = value(sign, SPOT, strike, days / 365, rate, volatility, timed, american)
    return {
        "method": method,
        "type": kind,
        "style": style,
        "strike": strike,
        "expirationDate": date(days),
        "rate": rate,
        "volatility": volatility,
        "dividends": [{"exDate": date(day), "amount": cash} for day, cash in dividends],
        "price": round(price, 8),
    }


if __name__ == "__main__":
    wanted = itertools.product(MARKETS, STRIKES, ["call", "put"], ["european", "american"])
    with multiprocessing.Pool(4) as pool:
        cases = pool.starmap(case, wanted, chunksize=1)
    lines = ",\n".join("    " + json.dumps(one) for one in cases)
    source = (
        f"tests/reference/dividends.py, by integration; some American puts by QuantLib "
        f"{ql.__version__}, FdBlackScholesVanillaEngine, 4000 x 4000"
    )
    pathlib.Path(__file__).with_suffix(".json").write_text(
        f'{{\n  "source": "{source}",\n'
        f'  "valuationDate": "{VALUATION.isoformat()}",\n'
        f'  "spot": {SPOT},\n  "cases": [\n{lines}\n  ]\n}}\n'
    )
    print(f"{len(cases)} cases")
