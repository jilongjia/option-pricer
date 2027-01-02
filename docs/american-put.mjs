/**
 * Draws the picture at the top of the README: an American put priced by the
 * Black-Scholes formula, which is for European options, and by this package.
 * Run it again when a price, a color or a word changes:
 *
 *     npm run build && node docs/american-put.mjs
 *
 * It writes one picture for light pages and one for dark ones. Each has its own
 * background, so that it can be read on any page.
 */
import { writeFileSync } from "node:fs";
import { createOptionPricer } from "../dist/index.js";

const STRIKE = 100;
/** The share price at which the two values are written out. */
const MARKED = 70;
const put = { type: "put", strike: STRIKE, expirationDate: "2027-12-28" };
const underlying = { volatility: 0.2 };
const market = { valuationDate: "2026-12-28", rate: 0.04 };

const american = createOptionPricer({ ...put, style: "american" }, underlying, market).priceAt;
const formula = createOptionPricer({ ...put, style: "european" }, underlying, market).priceAt;
const exercise = (spot) => Math.max(0, STRIKE - spot);

const WIDTH = 760;
const HEIGHT = 480;
const PLOT = { left: 60, right: 732, top: 146, bottom: 420 };
const SPOTS = { from: 50, to: 120 };
const HIGHEST = 50;

const x = (spot) =>
  PLOT.left + ((spot - SPOTS.from) / (SPOTS.to - SPOTS.from)) * (PLOT.right - PLOT.left);
const y = (value) => PLOT.bottom - (value / HIGHEST) * (PLOT.bottom - PLOT.top);
const range = (from, to, step) =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const points = (value, spots) =>
  spots.map((spot) => `${x(spot).toFixed(1)},${y(value(spot)).toFixed(1)}`).join(" ");

const spots = range(SPOTS.from, SPOTS.to, 0.5);
/** Where the formula gives less than exercising now pays. */
const tooLow = spots.filter((spot) => formula(spot) < exercise(spot));

function picture({ surface, text, quiet, grid, ours, theirs }) {
  const line = (value, over, color) =>
    `<polyline points="${points(value, over)}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  const dot = (value, color) =>
    `<circle cx="${x(MARKED)}" cy="${y(value).toFixed(1)}" r="5" fill="${color}" stroke="${surface}" stroke-width="2"/>`;
  const label = (left, top, words, more = "") =>
    `<text x="${left}" y="${top}" ${more}>${words}</text>`;
  const key = (left, color, words, more = "") =>
    `<line x1="${left}" y1="95" x2="${left + 22}" y2="95" stroke="${color}" stroke-width="2.5" ${more}/>` +
    label(left + 30, 100, words);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" font-family="system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="15" fill="${text}">
<rect width="${WIDTH}" height="${HEIGHT}" rx="8" fill="${surface}"/>
${label(24, 40, "The Black-Scholes formula prices an American put too low", 'font-size="21" font-weight="600"')}
${label(24, 66, "Strike 100, one year left, volatility 20%, interest rate 4%, no dividends", `fill="${quiet}"`)}
${key(24, ours, "option-pricer")}
${key(176, theirs, "Black-Scholes formula")}
${key(392, quiet, "What exercising now pays", 'stroke-dasharray="6 4"')}
${range(0, HIGHEST, 10)
  .map(
    (value) =>
      `<line x1="${PLOT.left}" y1="${y(value)}" x2="${PLOT.right}" y2="${y(value)}" stroke="${grid}"/>` +
      label(PLOT.left - 10, y(value) + 5, value, `text-anchor="end" fill="${quiet}"`),
  )
  .join("\n")}
${range(SPOTS.from, SPOTS.to, 10)
  .map((spot) => label(x(spot), PLOT.bottom + 22, spot, `text-anchor="middle" fill="${quiet}"`))
  .join("\n")}
${label(24, PLOT.top - 15, "Price of the put", `fill="${quiet}"`)}
${label(PLOT.right, PLOT.bottom + 45, "Share price", `text-anchor="end" fill="${quiet}"`)}
<polygon points="${points(exercise, tooLow)} ${points(formula, [...tooLow].reverse())}" fill="${theirs}" fill-opacity="0.16"/>
<line x1="${x(SPOTS.from)}" y1="${y(exercise(SPOTS.from))}" x2="${x(STRIKE)}" y2="${y(0)}" stroke="${quiet}" stroke-width="1.5" stroke-dasharray="6 4"/>
${line(formula, spots, theirs)}
${line(american, spots, ours)}
${dot(formula(MARKED), theirs)}
${dot(american(MARKED), ours)}
${label(x(MARKED) + 12, y(american(MARKED)) - 8, `Exercising now pays ${exercise(MARKED).toFixed(2)}`)}
${label(x(MARKED) - 12, y(formula(MARKED)) + 26, `The formula says ${formula(MARKED).toFixed(2)}`, 'text-anchor="end"')}
</svg>
`;
}

const write = (name, colors) =>
  writeFileSync(new URL(`american-put-${name}.svg`, import.meta.url), picture(colors));

write("light", {
  surface: "#ffffff",
  text: "#191919",
  quiet: "#666666",
  grid: "#e6e6e6",
  ours: "#257de0",
  theirs: "#f47230",
});
write("dark", {
  surface: "#0d1117",
  text: "#efefef",
  quiet: "#9c9c9c",
  grid: "#2a2f37",
  ours: "#338ced",
  theirs: "#e76624",
});
