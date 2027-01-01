/**
 * Checks on what the caller filled in. Every message names the field, so that
 * the mistake can be found without reading this package.
 */

/** The largest volatility taken as input or given as an answer: 10 is 1000%. */
export const MAX_VOLATILITY = 10;

export function checkGiven(name: string, value: unknown): void {
  if (value === undefined || value === null) {
    throw new TypeError(`${name} is missing.`);
  }
}

/** For a field that may be left out: `null` is no way to do that. */
export function checkNotNull(name: string, value: unknown): void {
  if (value === null) {
    throw new TypeError(`${name} is null. It is optional, so leave it out if there is none.`);
  }
}

export function checkNumber(name: string, value: unknown): asserts value is number {
  checkGiven(name, value);
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a number, but is ${show(value)}.`);
  }
}

export function checkPositive(name: string, value: unknown): asserts value is number {
  checkNumber(name, value);
  if (value <= 0) {
    throw new RangeError(`${name} must be above 0, but is ${value}.`);
  }
}

export function checkNotNegative(name: string, value: unknown): asserts value is number {
  checkNumber(name, value);
  if (value < 0) {
    throw new RangeError(`${name} must not be below 0, but is ${value}.`);
  }
}

/**
 * A yearly rate written as a decimal. A size above `limit` is taken for a
 * percentage that was not turned into a decimal, such as 4 for 4%.
 */
export function checkDecimal(name: string, value: unknown, limit: number): asserts value is number {
  checkNumber(name, value);
  if (Math.abs(value) > limit) {
    const percent = Number((value * 100).toPrecision(12));
    const decimal = Number((value / 100).toPrecision(12));
    throw new RangeError(
      `${name} is ${value}, which means ${percent}%. Write ${value}% as ${decimal}.`,
    );
  }
}

export function checkOneOf<T extends string>(
  name: string,
  value: unknown,
  allowed: readonly T[],
): asserts value is T {
  checkGiven(name, value);
  if (!(allowed as readonly unknown[]).includes(value)) {
    const choices = allowed.map((choice) => `"${choice}"`);
    const last = choices.pop();
    throw new TypeError(`${name} must be ${choices.join(", ")} or ${last}, but is ${show(value)}.`);
  }
}

/** The fields that `T` has, the optional ones too. The compiler asks for every one of them. */
export type Fields<T> = Readonly<Record<keyof T, true>>;

/**
 * An object with no other fields than these. A field that is misspelled or in
 * the wrong place would have no effect, and the price would be wrong without a
 * word. One that is `undefined` counts as not given.
 */
export function checkObject(
  name: string,
  value: unknown,
  fields: Readonly<Record<string, true>>,
): asserts value is object {
  checkGiven(name, value);
  if (typeof value !== "object") {
    throw new TypeError(`${name} must be an object, but is ${show(value)}.`);
  }
  for (const [field, given] of Object.entries(value as object)) {
    if (given !== undefined && !Object.hasOwn(fields, field)) {
      const known = Object.keys(fields).join(", ");
      throw new TypeError(
        `${name}.${field} is not a known field. The fields of ${name} are ${known}.`,
      );
    }
  }
}

export function show(value: unknown): string {
  return typeof value === "string" ? `"${value}"` : String(value);
}
