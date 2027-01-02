import { describe, expect, test } from "vitest";
import readme from "../README.md?raw";
import dark from "../docs/american-put-dark.svg?raw";
import light from "../docs/american-put-light.svg?raw";
import * as api from "../src/index.js";

// The README itself is run here, so that its examples and numbers stay right.

/** The code blocks in one language. */
function blocks(language: string): string[] {
  return [...readme.matchAll(new RegExp(`^\`\`\`${language}\\n([\\s\\S]*?)^\`\`\``, "gm"))].map(
    (found) => found[1]!,
  );
}

interface Claim {
  readonly name: string;
  readonly value: unknown;
  /** The number, or `true` or `false`, in the comment. */
  readonly said: string;
}

/**
 * Runs an example and gives its `result`, if it has one, and every value that a
 * comment says something about, as in `result.price; // 1.624`. Imports and
 * the types of constants are all that has to go to make it plain JavaScript.
 */
function run(example: string): { claims: Claim[]; result: unknown } {
  const plain = example.replace(/^import .*$/gm, "").replace(/^const (\w+): \w+ =/gm, "const $1 =");
  const commented = /^(.*); \/\/ (-?\d+\.\d+|true|false)\b.*$/gm;
  const code = plain.replace(commented, (line, statement: string, said: string, at: number) => {
    if (/^(result|pricer)\./.test(statement))
      return `claim("${statement}", ${statement}, "${said}");`;
    // The end of `const price = ...` or `const { price } = ...`.
    const name = [...plain.slice(0, at + line.length).matchAll(/^const (?:\{ )?(\w+)/gm)].at(
      -1,
    )![1]!;
    return `${statement}; claim("${name}", ${name}, "${said}");`;
  });
  const claims: Claim[] = [];
  const claim = (name: string, value: unknown, said: string) => claims.push({ name, value, said });
  const body = `"use strict";${code}\nreturn typeof result === "undefined" ? undefined : result;`;
  const result: unknown = new Function(...Object.keys(api), "claim", body)(
    ...Object.values(api),
    claim,
  );
  return { claims, result };
}

/** A value written with as many decimals as the README gives. */
function written(value: unknown, said: string): string {
  return typeof value === "number" ? value.toFixed(said.split(".")[1]?.length ?? 0) : String(value);
}

describe("the examples give what their comments say", () => {
  const examples = blocks("ts");

  test.each([
    ["Quick start", 0, ["result.price", "result.delta", "result.exerciseNow"]],
    ["with types", 1, ["price"]],
    ["a strategy", 2, ["result.price", "result.theta", "result.legs[1].price"]],
    ["a strategy with a share", 3, ["result.price", "result.delta"]],
    ["a binary option", 4, ["result.price", "result.delta"]],
    ["a binary option from two ordinary ones", 5, ["result.price"]],
    ["a barrier option", 6, ["result.price", "result.delta"]],
    ["implied volatility", 7, ["volatility"]],
    ["the last hours", 8, ["result.price", "result.theta"]],
    ["many spot prices", 9, ["pricer.priceAt(100)", "pricer.priceAt(90)"]],
    ["many spot prices of a strategy", 10, ["pricer.priceAt(100)", "pricer.priceAt(90)"]],
  ] as const)("%s", (_name, index, names) => {
    const { claims } = run(examples[index]!);
    expect(claims.map(({ name }) => name)).toEqual(names);
    for (const { name, value, said } of claims) expect(written(value, said), name).toBe(said);
  });

  test("there are no others", () => {
    expect(examples).toHaveLength(11);
  });
});

test("the table of what comes back is the Quick start's result", () => {
  const section = readme.split("\n## What you get back\n")[1]!.split("\n## ")[0]!;
  const rows = [...section.matchAll(/^\| `(\w+)` \| `?([^`|]+?)`? \|/gm)].map(
    ([, name, said]) => [name!, said!] as const,
  );
  const result = run(blocks("ts")[0]!).result as Record<string, unknown>;
  expect(rows.map(([name]) => name)).toEqual(Object.keys(result));
  for (const [name, said] of rows) expect(written(result[name], said), name).toBe(said);
});

test("the delta of a binary option on its last day but one", () => {
  const said = /The delta above is (\S+) with 30 days left, and (\S+) with one day left/.exec(
    readme,
  )!;
  const at = (valuationDate: string) =>
    api.priceOption(
      { type: "call", style: "european", strike: 100, expirationDate: "2027-01-27", payout: 100 },
      { spot: 100, volatility: 0.3 },
      { valuationDate, rate: 0.04 },
    ).delta;
  expect([at("2026-12-28"), at("2027-01-26")].map((delta) => delta.toFixed(2))).toEqual(
    said.slice(1),
  );
});

test("what it says of the barrier option without its barrier, with the other monitoring and near it", () => {
  const section = readme.split("\n## Price a barrier option\n")[1]!.split("\n## ")[0]!;
  const price = (monitoring?: "continuous" | "daily", spot = 100) =>
    api.priceOption(
      {
        type: "call",
        style: "european",
        strike: 100,
        expirationDate: "2027-03-26",
        ...(monitoring && { barrier: { level: 120, type: "up-and-out", monitoring } }),
      },
      { spot, volatility: 0.3 },
      { valuationDate: "2026-12-28", rate: 0.04 },
    );
  const said = (pattern: RegExp) => pattern.exec(section)![1]!;
  expect(price().price.toFixed(3)).toBe(said(/Without the barrier, this call is worth (\S+)\.\n/));
  expect(price("continuous").price.toFixed(3)).toBe(said(/the call above is worth (\S+)\.\n/));
  expect(price("daily", 115).delta.toFixed(3)).toBe(
    said(/At 115, the delta of the call above is (\S+)\.\n/),
  );
});

test("the picture at the top, and what is said below it", () => {
  const price = (style: "american" | "european") =>
    api.priceOption(
      { type: "put", style, strike: 100, expirationDate: "2027-12-28" },
      { spot: 70, volatility: 0.2 },
      { valuationDate: "2026-12-28", rate: 0.04 },
    );
  const [american, formula] = [price("american"), price("european")];
  expect(american.exerciseNow).toBe(true);
  expect(readme).toContain(`this put is worth ${american.price.toFixed(2)}, which`);
  expect(readme).toContain(`The formula says ${formula.price.toFixed(2)}.`);
  for (const picture of [light, dark]) {
    expect(picture).toContain(`>Exercising now pays ${american.price.toFixed(2)}<`);
    expect(picture).toContain(`>The formula says ${formula.price.toFixed(2)}<`);
  }
});

test("the errors it shows are the ones that come", () => {
  const option = {
    type: "put",
    style: "american",
    strike: 95,
    expirationDate: "2027-01-27",
  } as const;
  const underlying = { spot: 100, volatility: 0.3 };
  const market = { valuationDate: "2026-12-28", rate: 0.04 };
  const shown = blocks("text").flatMap((block) => block.trim().split("\n"));
  expect(shown).toHaveLength(2);
  expect(() => api.priceOption(option, underlying, { ...market, rate: 4 })).toThrow(shown[0]!);
  expect(() => api.priceOption({ ...option, dividends: [] } as never, underlying, market)).toThrow(
    shown[1]!,
  );
});

test("its ways to write today's date and the time now give text that is accepted", () => {
  const written = (pattern: RegExp) =>
    new Function(`return ${pattern.exec(readme)![1]};`)() as string;
  const today = written(/`(new Date\(\)\.toLocaleDateString\([^`]+)`/);
  const now = written(/`(new Date\(\)\.toLocaleString\([^`]+)`/);
  expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(now).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  for (const date of [today, now]) {
    const option = { type: "put", style: "american", strike: 95, expirationDate: date } as const;
    const market = { valuationDate: date, rate: 0.04 };
    expect(api.priceOption(option, { spot: 90, volatility: 0.3 }, market).price).toBe(5);
  }
});
