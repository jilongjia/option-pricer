import { describe, expect, test } from "vitest";
import readme from "../README.md?raw";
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
    ["implied volatility", 3, ["volatility"]],
    ["many spot prices", 4, ["pricer.priceAt(100)", "pricer.priceAt(90)"]],
  ] as const)("%s", (_name, index, names) => {
    const { claims } = run(examples[index]!);
    expect(claims.map(({ name }) => name)).toEqual(names);
    for (const { name, value, said } of claims) expect(written(value, said), name).toBe(said);
  });

  test("there are no others", () => {
    expect(examples).toHaveLength(5);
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

test("the errors it shows are the ones that come", () => {
  const option = { type: "put", style: "american", strike: 95, expiration: "2027-01-27" } as const;
  const underlying = { spot: 100, volatility: 0.3 };
  const market = { valuationDate: "2026-12-28", rate: 0.04 };
  const shown = blocks("text").flatMap((block) => block.trim().split("\n"));
  expect(shown).toHaveLength(2);
  expect(() => api.priceOption(option, underlying, { ...market, rate: 4 })).toThrow(shown[0]!);
  expect(() => api.priceOption({ ...option, dividends: [] } as never, underlying, market)).toThrow(
    shown[1]!,
  );
});

test("its way to write today's date gives one that is accepted", () => {
  const today = /`(new Date\(\)\.toLocaleDateString\([^`]+)`/.exec(readme)![1]!;
  const date: unknown = new Function(`return ${today};`)();
  expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});
