/**
 * Random colour schemes. OKLCH keeps every hue equally light, so black type reads on all of them.
 */
const toGamma = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function linearRgb(lightness, chroma, hue) {
  const angle = (hue * Math.PI) / 180;
  const a = chroma * Math.cos(angle);
  const b = chroma * Math.sin(angle);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** An sRGB colour as three numbers from 0 to 1, with chroma lowered until the screen can show it. */
export function oklch(lightness, chroma, hue) {
  let rgb;
  for (let c = chroma; c >= 0; c -= 0.005) {
    rgb = linearRgb(lightness, c, hue);
    if (rgb.every((v) => v >= -0.0005 && v <= 1.0005)) break;
  }
  return rgb.map((v) => toGamma(Math.min(1, Math.max(0, v))));
}

const css = (rgb) => `rgb(${rgb.map((v) => Math.round(v * 255)).join(' ')})`;

function sheet(hue, lightness = 0.83) {
  const paper = oklch(lightness, 0.135, hue);
  return { hue, paper, ink: oklch(0.5, 0.15, hue), css: css(paper) };
}

const HOME_STEPS = [0, 34, -34, 68, -68, 100];
const INNER_STEPS = [0, 28, -28, 56, -56, 84];
const INNER_LIGHT = [0.86, 0.8, 0.83];

/**
 * Neighbouring hues around a random one. `odd` gets the complement instead: it marks the
 * quadrant the visitor just came back from.
 */
export function homeScheme(count, odd, base = Math.random() * 360) {
  let next = 0;
  return Array.from({ length: count }, (_, i) =>
    sheet(i === odd ? base + 180 : base + HOME_STEPS[next++ % HOME_STEPS.length]));
}

/** Shades around the hue of the quadrant that was opened. */
export const innerScheme = (count, hue) =>
  Array.from({ length: count }, (_, i) =>
    sheet(hue + INNER_STEPS[i % INNER_STEPS.length], INNER_LIGHT[i % INNER_LIGHT.length]));
