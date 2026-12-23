// WCAG contrast for the theme tests: colors as `#rrggbb` or `rgb(a)(…)`, translucent ones composited first.
/** `#rrggbb` or `rgb(a)(r,g,b[,a])` as 0-255 channels and an alpha. */
export function channels(color: string): { rgb: [number, number, number]; alpha: number } {
  if (color.startsWith('#')) {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
    return { rgb: [r, g, b], alpha: 1 };
  }
  const [r = 0, g = 0, b = 0, alpha = 1] = (/\(([^)]*)\)/.exec(color)?.[1] ?? '').split(',').map(Number);
  return { rgb: [r, g, b], alpha };
}

/** `top` painted over the opaque `bottom`, as `#rrggbb`. */
export function over(top: string, bottom: string): string {
  const { rgb, alpha } = channels(top);
  const [r, g, b] = channels(bottom).rgb;
  const mix = (value: number, base: number): string => Math.round(value * alpha + base * (1 - alpha)).toString(16).padStart(2, '0');
  return `#${mix(rgb[0], r)}${mix(rgb[1], g)}${mix(rgb[2], b)}`;
}

export function luminance(color: string): number {
  const [r = 0, g = 0, b = 0] = channels(color).rgb.map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(foreground: string, background: string): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}
