import { normalCdf, normalDensity } from "../../math/index.js";
import type { Valuation } from "../valuation.js";
import type { BlackScholesInputs } from "./black-scholes.js";

export interface CashOrNothingInputs extends BlackScholesInputs {
  /** The amount that is paid, or not. */
  readonly payout: number;
}

/**
 * A European binary option on a share or an index with a steady dividend yield:
 * the payout, times the chance of getting it, discounted. The chance is that of
 * the Black-Scholes-Merton formula, N(d2).
 */
export function cashOrNothing(inputs: CashOrNothingInputs): Valuation {
  const { type, strike, time, spot, rate, dividendYield, volatility, payout } = inputs;
  const sign = type === "call" ? 1 : -1;
  const cash = payout * Math.exp(-rate * time);
  const growth = rate - dividendYield;
  const moneyness = Math.log(spot / strike) + growth * time;
  const deviation = volatility * Math.sqrt(time);

  if (deviation === 0) {
    // The outcome is certain. Exactly at the strike, the call pays.
    const price = moneyness >= 0 === sign > 0 ? cash : 0;
    const theta = time > 0 ? rate * price : 0;
    return { price, delta: 0, gamma: 0, theta, vega: 0, rho: -time * price };
  }

  const d2 = moneyness / deviation - deviation / 2;
  const d1 = d2 + deviation;
  const price = cash * normalCdf(sign * d2);
  // How the price changes with d2, which is all that the spot price and the
  // volatility act on.
  const slope = sign * cash * normalDensity(d2);
  return {
    price,
    delta: slope / (spot * deviation),
    gamma: (-slope * d1) / (spot * spot * deviation * deviation),
    theta:
      rate * price -
      slope * ((growth - (volatility * volatility) / 2) / deviation - d2 / (2 * time)),
    vega: (-slope * d1) / volatility,
    rho: (slope * time) / deviation - time * price,
  };
}
