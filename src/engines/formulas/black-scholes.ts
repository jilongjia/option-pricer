import { normalCdf, normalDensity } from "../../math/index.js";
import type { OptionType } from "../../products/index.js";
import type { Valuation } from "../valuation.js";

export interface BlackScholesInputs {
  readonly type: OptionType;
  readonly strike: number;
  /** Years to expiration. */
  readonly time: number;
  readonly spot: number;
  /** Continuously compounded, as a decimal. */
  readonly rate: number;
  /** Continuously compounded, as a decimal. */
  readonly dividendYield: number;
  readonly volatility: number;
}

/**
 * The Black-Scholes-Merton formula: a European option on a share or an index
 * with a steady dividend yield.
 */
export function blackScholes(inputs: BlackScholesInputs): Valuation {
  const { type, strike, time, spot, rate, dividendYield, volatility } = inputs;
  const sign = type === "call" ? 1 : -1;

  if (time === 0) return atExpiration(sign, spot, strike);

  // Present values of one share delivered at expiration, and of the strike.
  const share = spot * Math.exp(-dividendYield * time);
  const cash = strike * Math.exp(-rate * time);

  const rootTime = Math.sqrt(time);
  const deviation = volatility * rootTime;
  const moneyness = Math.log(spot / strike) + (rate - dividendYield) * time;
  // Without volatility the outcome is certain: d1 and d2 go to plus or minus
  // infinity, or to 0 when the forward price is exactly the strike.
  const d1 =
    deviation > 0
      ? moneyness / deviation + deviation / 2
      : moneyness === 0
        ? 0
        : moneyness * Infinity;
  const d2 = d1 - deviation;

  const shareChance = normalCdf(sign * d1);
  const cashChance = normalCdf(sign * d2);
  const density = normalDensity(d1);

  return {
    // The two parts nearly cancel when the option is almost worthless, and
    // rounding could then leave a tiny negative price.
    price: Math.max(0, sign * (share * shareChance - cash * cashChance)),
    delta: sign * Math.exp(-dividendYield * time) * shareChance,
    gamma: deviation > 0 ? (share * density) / (spot * spot * deviation) : 0,
    theta:
      (-share * density * volatility) / (2 * rootTime) +
      sign * (dividendYield * share * shareChance - rate * cash * cashChance),
    vega: share * density * rootTime,
    rho: sign * time * cash * cashChance,
  };
}

/** On the expiration date only the payoff is left, and nothing else moves it. */
function atExpiration(sign: 1 | -1, spot: number, strike: number): Valuation {
  const payoff = sign * (spot - strike);
  return {
    price: Math.max(0, payoff),
    // Exactly at the strike the slope is 0 on one side and 1 on the other.
    delta: payoff > 0 ? sign : payoff === 0 ? sign / 2 : 0,
    gamma: 0,
    theta: 0,
    vega: 0,
    rho: 0,
  };
}
