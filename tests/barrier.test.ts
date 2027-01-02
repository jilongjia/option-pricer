import { describe, expect, test } from "vitest";
import {
  type Barrier,
  type BarrierOption,
  type BarrierType,
  type VanillaOption,
  createOptionPricer,
  createStrategyPricer,
  priceOption,
  priceStrategy,
  solveImpliedVolatility,
} from "../src/index.js";
import { methodFor } from "../src/method.js";
import { type Inputs, SLOW, apart } from "./helpers.js";
import reference from "./reference/barrier.json" with { type: "json" };

const plain: VanillaOption = {
  type: "call",
  style: "european",
  strike: 100,
  expirationDate: "2027-03-28",
};
const base: Inputs = { valuationDate: "2026-12-28", spot: 100, rate: 0.04, volatility: 0.3 };
// A Tuesday and a Saturday.
const stock: Inputs = {
  ...base,
  dividends: [
    { exDate: "2027-01-12", amount: 1 },
    { exDate: "2027-02-20", amount: 1 },
  ],
};
const greeks = ["delta", "gamma", "theta", "vega", "rho"] as const;
const numbers = ["price", ...greeks] as const;
const nothing = { delta: 0, gamma: 0, theta: 0, vega: 0, rho: 0, exerciseNow: false };
const kinds = ["up-and-out", "up-and-in", "down-and-out", "down-and-in"] as const;
const monitorings = ["continuous", "daily"] as const;

const withBarrier = (barrier: Barrier, option: VanillaOption = plain): BarrierOption => ({
  ...option,
  style: "european",
  barrier,
});
const levelOf = (type: BarrierType) => (type.startsWith("up") ? 120 : 90);
const discount = (days: number) => Math.exp((-0.04 * days) / 365);

describe("answers from elsewhere", () => {
  const { valuationDate, spot } = reference;

  /** How far off the price for one of them is, with `priceOption` and with `createOptionPricer`. */
  function errors(one: (typeof reference)["quantlib" | "dividends" | "daily"][0]) {
    const { type, strike, expirationDate, barrier, price, ...inputs } = one;
    const option = withBarrier(barrier as Barrier, {
      ...plain,
      type: type as "call" | "put",
      strike,
      expirationDate,
    });
    const [underlying, market] = apart({ valuationDate, ...inputs });
    // Without the Greeks, which take most of the time.
    const { priceAt } = methodFor(option, { ...underlying, spot }, market);
    return [
      Math.abs(priceAt(one.volatility) - price),
      Math.abs(createOptionPricer(option, underlying, market).priceAt(spot) - price),
    ];
  }

  test.each([
    ["at every moment, by QuantLib's formula", "quantlib", 384, 1e-9],
    ["at every moment, with dividends, priced without a grid", "dividends", 80, 0.00005],
    ["at every close, with and without dividends, by Fourier transforms", "daily", 112, 0.00005],
  ] as const)("%s", SLOW, (_name, which, count, largest) => {
    expect(reference[which]).toHaveLength(count);
    for (const one of reference[which]) {
      for (const error of errors(one)) expect(error, JSON.stringify(one)).toBeLessThan(largest);
    }
  });
});

describe("what has to hold for any of them", () => {
  const each = monitorings.flatMap((monitoring) =>
    [base, stock].map(
      (inputs) =>
        [`${monitoring}${inputs.dividends ? ", with dividends" : ""}`, monitoring, inputs] as const,
    ),
  );

  test.each(each)(
    "one that ends and one that starts there make a plain option: %s",
    (_name, monitoring, inputs) => {
      for (const side of ["up", "down"] as const) {
        for (const type of ["call", "put"] as const) {
          const level = side === "up" ? 120 : 90;
          const option = { ...plain, type };
          const [ends, starts] = (["out", "in"] as const).map((kind) =>
            priceOption(
              withBarrier({ level, type: `${side}-and-${kind}`, monitoring }, option),
              ...apart(inputs),
            ),
          );
          const whole = priceOption(option, ...apart(inputs));
          for (const name of numbers) {
            expect(ends![name] + starts![name], name).toBeCloseTo(whole[name], 10);
          }
        }
      }
    },
  );

  test.each(each)(
    "a barrier out of reach leaves a plain option or its rebate: %s",
    (_name, monitoring, inputs) => {
      const whole = priceOption(plain, ...apart(inputs));
      for (const [side, level] of [
        ["up", 5000],
        ["down", 2],
      ] as const) {
        const option = (kind: "in" | "out") =>
          withBarrier({ level, type: `${side}-and-${kind}`, monitoring, rebate: 3 });
        const ends = priceOption(option("out"), ...apart(inputs));
        for (const name of numbers) expect(ends[name], name).toBeCloseTo(whole[name], 4);
        const starts = priceOption(option("in"), ...apart(inputs));
        expect(starts.price).toBeCloseTo(3 * discount(90), 4);
        expect(starts.delta).toBeCloseTo(0, 4);
        expect(starts.theta).toBeCloseTo((0.04 * starts.price) / 365, 4);
      }
    },
  );

  test("the more often it is looked at, the less is left of one that ends there", () => {
    for (const type of ["up-and-out", "down-and-out"] as const) {
      for (const inputs of [base, stock]) {
        const price = (monitoring: Barrier["monitoring"]) =>
          priceOption(withBarrier({ level: levelOf(type), type, monitoring }), ...apart(inputs))
            .price;
        expect(price("continuous")).toBeLessThan(price("daily") - 0.01);
        expect(price("daily")).toBeLessThan(priceOption(plain, ...apart(inputs)).price - 0.01);
      }
    }
  });

  test("twice the rebate adds twice as much", SLOW, () => {
    for (const type of kinds) {
      for (const monitoring of monitorings) {
        const price = (rebate?: number) =>
          priceOption(
            withBarrier({ level: levelOf(type), type, monitoring, rebate }),
            ...apart(stock),
          ).price;
        expect(price(0)).toBe(price());
        expect(price(4) - price()).toBeCloseTo(2 * (price(2) - price()), 10);
        expect(price(2) - price()).toBeGreaterThan(0.1);
      }
    }
  });
});

describe("once the barrier is hit", () => {
  test.each(kinds)("%s", (type) => {
    const level = levelOf(type);
    const beyond = type.startsWith("up") ? 130 : 80;
    for (const monitoring of monitorings) {
      for (const inputs of [base, stock]) {
        for (const spot of [level, beyond]) {
          const option = withBarrier({ level, type, monitoring, rebate: 2 });
          const result = priceOption(option, ...apart({ ...inputs, spot }));
          expect(result).toEqual(
            type.endsWith("out")
              ? { ...nothing, price: 2 }
              : priceOption(plain, ...apart({ ...inputs, spot })),
          );
          const [underlying, market] = apart(inputs);
          expect(createOptionPricer(option, underlying, market).priceAt(spot)).toBeCloseTo(
            result.price,
            5,
          );
        }
      }
    }
    if (type.endsWith("out")) {
      const without = withBarrier({ level, type, monitoring: "daily" });
      expect(priceOption(without, ...apart({ ...base, spot: beyond }))).toEqual({
        ...nothing,
        price: 0,
      });
    }
  });

  test("a dividend can be what takes the price there", () => {
    const still = { ...base, rate: 0, volatility: 0 };
    const dividends = [{ exDate: "2027-01-12", amount: 11 }];
    for (const monitoring of monitorings) {
      const option = withBarrier({ level: 90, type: "down-and-out", monitoring, rebate: 7 });
      expect(priceOption({ ...option, strike: 80 }, ...apart(still)).price).toBe(20);
      expect(priceOption({ ...option, strike: 80 }, ...apart({ ...still, dividends })).price).toBe(
        7,
      );
    }
  });
});

describe("which closes count", () => {
  // If only the last day does, the option is put together from a plain and a
  // binary one: what it pays ends where the barrier is.
  const pieces = (expirationDate: string, inputs: Inputs) =>
    priceStrategy(
      [
        { ...plain, expirationDate, quantity: 1 },
        { ...plain, expirationDate, strike: 102, quantity: -1 },
        { ...plain, style: "european", expirationDate, strike: 102, payout: 2, quantity: -1 },
      ],
      ...apart(inputs),
    );

  test.each([
    ["a Tuesday, from Monday", "2026-12-28", "2026-12-29", true],
    ["a Saturday, from Friday", "2027-01-08", "2027-01-09", true],
    ["a Sunday, from Friday", "2027-01-08", "2027-01-10", true],
    ["a Monday, from Friday", "2027-01-08", "2027-01-11", true],
    ["a Wednesday, from Monday", "2026-12-28", "2026-12-30", false],
    ["a Tuesday, from Friday", "2027-01-08", "2027-01-12", false],
  ])("until %s", (_name, valuationDate, expirationDate, onlyLast) => {
    const inputs = { ...base, valuationDate };
    const option = withBarrier(
      { level: 102, type: "up-and-out", monitoring: "daily" },
      { ...plain, expirationDate },
    );
    const result = priceOption(option, ...apart(inputs));
    const whole = pieces(expirationDate, inputs);
    if (!onlyLast) {
      expect(result.price).toBeLessThan(whole.price - 0.001);
      return;
    }
    for (const name of ["price", "delta", "gamma", "theta"] as const) {
      expect(result[name], name).toBeCloseTo(whole[name], 8);
    }
    for (const name of ["vega", "rho"] as const) {
      expect(result[name], name).toBeCloseTo(whole[name], 5);
    }
  });

  test("the price after the dividend counts on an ex-dividend date", () => {
    const expirationDate = "2026-12-29";
    const option = withBarrier({ level: 102, type: "up-and-out", monitoring: "daily" });
    const dividends = [{ exDate: expirationDate, amount: 1 }];
    const result = priceOption({ ...option, expirationDate }, ...apart({ ...base, dividends }));
    expect(result.price).toBeCloseTo(pieces(expirationDate, { ...base, dividends }).price, 6);
  });
});

describe("the Greeks say what the price does", () => {
  // Each Greek against prices worked out again with one input moved both ways.
  test.each(
    kinds.flatMap((type) =>
      monitorings.flatMap((monitoring) =>
        [
          ["", { ...base, dividendYield: 0.015 }],
          [", with dividends", stock],
        ].map(
          ([name, inputs]) =>
            [
              `${type}, ${monitoring}${name as string}`,
              type,
              monitoring,
              inputs as Inputs,
            ] as const,
        ),
      ),
    ),
  )("%s", (_name, type, monitoring, inputs) => {
    for (const option of [plain, { ...plain, type: "put" } as const]) {
      const one = withBarrier({ level: levelOf(type), type, monitoring, rebate: 2 }, option);
      const result = priceOption(one, ...apart(inputs));
      const price = (change: Partial<Inputs>) =>
        priceOption(one, ...apart({ ...inputs, ...change })).price;
      const [up, down] = [price({ spot: 100.1 }), price({ spot: 99.9 })];
      expect((up - down) / 0.2).toBeCloseTo(result.delta, 4);
      expect((up - 2 * result.price + down) / 0.01).toBeCloseTo(result.gamma, 3);
      expect(price({ volatility: 0.305 }) - price({ volatility: 0.295 })).toBeCloseTo(
        result.vega,
        3,
      );
      expect(price({ rate: 0.045 }) - price({ rate: 0.035 })).toBeCloseTo(result.rho, 3);
      expect(
        (price({ valuationDate: "2026-12-29" }) - price({ valuationDate: "2026-12-27" })) / 2,
      ).toBeCloseTo(result.theta, 3);
      expect(result.exerciseNow).toBe(false);
    }
  });

  test("a call that ends above loses value when the share nears the barrier", () => {
    const option = withBarrier({ level: 120, type: "up-and-out", monitoring: "daily" });
    const result = priceOption(option, ...apart({ ...base, spot: 118 }));
    expect(result.delta).toBeLessThan(-0.05);
  });
});

describe("limits", () => {
  test("on the expiration date it is what it pays", () => {
    const today = { ...base, valuationDate: plain.expirationDate, spot: 110 };
    for (const monitoring of monitorings) {
      const price = (type: BarrierType, level: number) =>
        priceOption(withBarrier({ level, type, monitoring, rebate: 2 }), ...apart(today));
      expect(price("up-and-out", 120)).toEqual({
        ...nothing,
        price: 10,
        delta: expect.any(Number),
      });
      expect(price("up-and-out", 110).price).toBe(2);
      expect(price("up-and-in", 120).price).toBe(2);
      expect(price("up-and-in", 110).price).toBe(10);
      expect(price("down-and-out", 90).price).toBe(10);
      expect(price("down-and-in", 90).price).toBe(2);
    }
  });

  test("without volatility the outcome is certain", () => {
    // The share rises by 4% a year, and reaches 100.5 after 45.5 days: a Thursday.
    const still = { ...base, volatility: 0 };
    const grown = 100 - 100 * discount(90);
    const price = (barrier: Barrier) => priceOption(withBarrier(barrier), ...apart(still)).price;
    const hit = (365 * Math.log(1.005)) / 0.04;
    expect(hit).toBeCloseTo(45.5, 1);
    const near = { level: 100.5, rebate: 2 };
    expect(price({ ...near, type: "up-and-out", monitoring: "continuous" })).toBeCloseTo(
      2 * discount(hit),
      10,
    );
    expect(price({ ...near, type: "up-and-out", monitoring: "daily" })).toBeCloseTo(
      2 * discount(46),
      10,
    );
    for (const monitoring of monitorings) {
      expect(price({ ...near, type: "up-and-in", monitoring })).toBeCloseTo(grown, 10);
      const far = { level: 102, rebate: 2, monitoring };
      expect(price({ ...far, type: "up-and-out" })).toBeCloseTo(grown, 10);
      expect(price({ ...far, type: "up-and-in" })).toBeCloseTo(2 * discount(90), 10);
    }
  });

  test("next to no volatility gives nearly the same as none", () => {
    for (const type of kinds) {
      for (const monitoring of monitorings) {
        for (const inputs of [base, stock]) {
          const option = withBarrier({ level: levelOf(type), type, monitoring, rebate: 2 });
          const [none, little] = [0, 1e-6].map(
            (volatility) => priceOption(option, ...apart({ ...inputs, volatility })).price,
          );
          expect(little).toBeCloseTo(none!, 3);
        }
      }
    }
  });

  test("every number stays finite, and the price between 0 and what can be paid", SLOW, () => {
    for (const type of kinds) {
      for (const monitoring of monitorings) {
        for (const volatility of [1e-9, 0.001, 0.05, 1, 10]) {
          for (const expirationDate of ["2026-12-29", "2027-06-28"]) {
            for (const inputs of [base, stock]) {
              for (const level of type.startsWith("up") ? [100.01, 150, 1e6] : [99.99, 50, 1e-3]) {
                const barrier = { level, type, monitoring, rebate: 1 };
                const option = withBarrier(barrier, { ...plain, type: "put", expirationDate });
                const result = priceOption(option, ...apart({ ...inputs, volatility }));
                const label = JSON.stringify({ barrier, volatility, expirationDate });
                for (const name of numbers) {
                  expect(Number.isFinite(result[name]), `${name} of ${label}`).toBe(true);
                }
                expect(result.price, label).toBeGreaterThanOrEqual(0);
                expect(result.price, label).toBeLessThanOrEqual(101);
              }
            }
          }
        }
      }
    }
  });
});

describe("at many spot prices", () => {
  test.each(kinds.flatMap((type) => monitorings.map((monitoring) => [type, monitoring] as const)))(
    "%s, %s: those that each gets by itself",
    (type, monitoring) => {
      for (const inputs of [base, stock, { ...stock, volatility: 0 }]) {
        const option = withBarrier({ level: levelOf(type), type, monitoring, rebate: 2 });
        const [{ spot: _spot, ...underlying }, market] = apart(inputs);
        const { priceAt } = createOptionPricer(option, underlying, market);
        for (const spot of [3, 20, 60, 85, 90, 90.1, 95, 100, 105, 119.9, 120, 140, 250, 1000]) {
          const alone = methodFor(option, { ...underlying, spot }, market).priceAt(
            inputs.volatility,
          );
          expect(priceAt(spot), `at ${spot}`).toBeCloseTo(alone, 5);
        }
      }
    },
  );

  test("on a share worth nothing", () => {
    const [underlying, market] = apart(base);
    for (const monitoring of monitorings) {
      const at0 = (barrier: Omit<Barrier, "monitoring">, type: "call" | "put") =>
        createOptionPricer(
          withBarrier({ ...barrier, monitoring, rebate: 2 }, { ...plain, type }),
          underlying,
          market,
        ).priceAt(0);
      expect(at0({ level: 120, type: "up-and-out" }, "put")).toBeCloseTo(100 * discount(90), 10);
      expect(at0({ level: 120, type: "up-and-out" }, "call")).toBe(0);
      expect(at0({ level: 120, type: "up-and-in" }, "put")).toBeCloseTo(2 * discount(90), 10);
      expect(at0({ level: 90, type: "down-and-out" }, "put")).toBe(2);
      expect(at0({ level: 90, type: "down-and-in" }, "put")).toBeCloseTo(100 * discount(90), 10);
    }
  });
});

test("in a strategy, next to a plain option with a volatility of its own", () => {
  const [underlying, market] = apart(base);
  const option = withBarrier({ level: 120, type: "up-and-out", monitoring: "daily" });
  const legs = [
    { ...option, quantity: -2 },
    { ...plain, quantity: 1, volatility: 0.35 },
  ];
  const result = priceStrategy(legs, underlying, market);
  const barrier = priceOption(option, underlying, market);
  const ordinary = priceOption(plain, { ...underlying, volatility: 0.35 }, market);
  expect(result.legs).toEqual([barrier, ordinary]);
  expect(result.price).toBeCloseTo(ordinary.price - 2 * barrier.price, 12);
  expect(result.vega).toBeCloseTo(ordinary.vega - 2 * barrier.vega, 12);
  expect(createStrategyPricer(legs, underlying, market).priceAt(100)).toBeCloseTo(result.price, 6);
});

test("its implied volatility is refused, as two of them can give the same price", () => {
  const [underlying, market] = apart(base);
  const option = withBarrier({ level: 120, type: "up-and-out", monitoring: "continuous" });
  const price = (volatility: number) =>
    priceOption(option, { ...underlying, volatility }, market).price;
  expect(price(0.1)).toBeCloseTo(2.49, 2);
  expect(price(0.2492)).toBeCloseTo(2.49, 2);
  expect(() => solveImpliedVolatility(option, underlying, market, 2.49)).toThrow(
    "option.barrier is given, but solveImpliedVolatility does not take options with a barrier",
  );
});
