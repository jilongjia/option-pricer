/**
 * The package's public API. Everything a user may import is named here, one by
 * one: adding a name later is easy, taking one away breaks someone's code.
 */
export { type OptionResult, type StrategyResult, priceOption, priceStrategy } from "./price.js";
export { solveImpliedVolatility } from "./implied-volatility.js";
export {
  type OptionPricer,
  type StrategyPricer,
  createOptionPricer,
  createStrategyPricer,
} from "./pricer.js";
export type {
  Barrier,
  BarrierMonitoring,
  BarrierOption,
  BarrierType,
  BinaryOption,
  OptionStyle,
  OptionType,
  StrategyLeg,
  VanillaOption,
} from "./products/index.js";
export type {
  Dividend,
  Underlying,
  UnderlyingWithoutSpot,
  UnderlyingWithoutVolatility,
} from "./underlying.js";
export type { Market } from "./market.js";
