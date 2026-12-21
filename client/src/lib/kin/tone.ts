import type { ColorStopHex } from "@/config/themeConfig";

export type RgbTuple = [number, number, number];
export type ColorStopRgb = [number, RgbTuple];

const toLinear = (c: number): number =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

const toSRGB = (c: number): number =>
  c <= 31308e-7 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;

export function parseColorStops(stops: readonly ColorStopHex[]): ColorStopRgb[] {
  return stops.map(({ pos, hex }) => {
    const n = parseInt(hex.slice(1), 16);
    const rgb: RgbTuple = [
      ((n >> 16) & 255) / 255,
      ((n >> 8) & 255) / 255,
      (n & 255) / 255,
    ];
    return [pos, rgb];
  });
}

export function oklab(rgb: RgbTuple): RgbTuple {
  const [r, g, b] = rgb.map(toLinear) as RgbTuple;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function linearFromOklch(L: number, C: number, h: number): RgbTuple {
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function soften(stops: readonly ColorStopRgb[], share: number): ColorStopRgb[] {
  return stops.map(([pos, rgb]) => {
    const [L, a, b] = oklab(rgb);
    const softened = linearFromOklch(
      L,
      Math.hypot(a, b) * share,
      Math.atan2(b, a)
    ).map((v) => toSRGB(Math.min(1, Math.max(0, v)))) as RgbTuple;
    return [pos, softened];
  });
}
