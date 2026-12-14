// Output helpers: whatever got into the fields, CSS gets an integer 0..255 channel
// and a 0..1 alpha (NaN becomes 0).
function channel(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v))) || 0;
}

function unit(v: number): number {
  return Math.max(0, Math.min(1, v)) || 0;
}

type Parsed = { r: number; g: number; b: number; a: number | null };

export class Color {
  r: number;
  g: number;
  b: number;
  alpha: number;

  // A string is #rgb, #rgba, #rrggbb, #rrggbbaa, rgb(...) or rgba(...); its own alpha
  // wins over the alpha argument. Anything else throws.
  constructor(rOrString?: number | string, g: number = 0, b: number = 0, alpha: number = 1) {
    if (typeof rOrString === "string") {
      const parsed = Color.parse(rOrString.trim());
      this.r = parsed.r;
      this.g = parsed.g;
      this.b = parsed.b;
      this.alpha = parsed.a ?? alpha;
    } else {
      // Initialize with numbers or default values if no parameters provided
      this.r = rOrString ?? 0;
      this.g = g;
      this.b = b;
      this.alpha = alpha;
    }
  }
  opacify(value:number):Color{
    return new Color(this.r, this.g, this.b, value)
  }

  // The channels as "r, g, b", for CSS like rgba(var(--color), 0.5)
  toVarString(): string {
    return `${channel(this.r)}, ${channel(this.g)}, ${channel(this.b)}`;
  }
  toArray(): [number, number, number, number] {
    return [this.r, this.g, this.b, this.alpha];
  }

  // Method to return the color as a CSS rgba string
  toRgbaString(): string {
    return `rgba(${channel(this.r)}, ${channel(this.g)}, ${channel(this.b)}, ${unit(this.alpha)})`;
  }

  // #rrggbb; the alpha is left out
  toHexString(): string {
    return `#${((1 << 24) + (channel(this.r) << 16) + (channel(this.g) << 8) + channel(this.b))
      .toString(16)
      .slice(1)}`;
  }

  /** Parse a colour and retain whether an alpha channel was explicitly supplied. */
  static parse(value: string): Parsed {
    if (value.startsWith("#")) return Color.parseHex(value);
    if (/^rgba?\(/i.test(value)) return Color.parseRgbaString(value);
    throw new Error("Invalid color string format");
  }

  private static parseHex(hex: string): Parsed {
    let digits = hex.slice(1);
    if (!/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(digits)) throw new Error(`Invalid hex color: ${hex}`);
    if (digits.length <= 4) digits = digits.split("").map(d => d + d).join("");
    const byte = (i: number) => parseInt(digits.slice(i, i + 2), 16);
    return { r: byte(0), g: byte(2), b: byte(4), a: digits.length === 8 ? byte(6) / 255 : null };
  }

  // Commas or spaces between channels, "," or "/" before the alpha, which may be a percentage.
  private static parseRgbaString(rgba: string): Parsed {
    const match = rgba.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*(?:[,\/]\s*([\d.]+)(%?)\s*)?\)$/i);
    const values = match ? [match[1], match[2], match[3]].map(Number) : [];
    const a = match && match[4] !== undefined ? Number(match[4]) / (match[5] ? 100 : 1) : null;
    if (!match || values.some(isNaN) || (a !== null && isNaN(a))) throw new Error(`Invalid rgba color: ${rgba}`);
    return { r: values[0], g: values[1], b: values[2], a };
  }
  static random():Color{
    return new Color(Math.round(Math.random()*255), Math.round(Math.random()*255), Math.round(Math.random()*255), 1)
  }

  static fromHsl(h: number, s: number, l: number, alpha: number = 1): Color {
    let hue = ((h % 360) + 360) % 360;
    const sat = Math.max(0, Math.min(1, s));
    const lit = Math.max(0, Math.min(1, l));

    const c = (1 - Math.abs(2 * lit - 1)) * sat;
    const hp = hue / 60;
    const x = c * (1 - Math.abs((hp % 2) - 1));
    let r1 = 0, g1 = 0, b1 = 0;

    if (hp >= 0 && hp < 1) { r1 = c; g1 = x; b1 = 0; }
    else if (hp >= 1 && hp < 2) { r1 = x; g1 = c; b1 = 0; }
    else if (hp >= 2 && hp < 3) { r1 = 0; g1 = c; b1 = x; }
    else if (hp >= 3 && hp < 4) { r1 = 0; g1 = x; b1 = c; }
    else if (hp >= 4 && hp < 5) { r1 = x; g1 = 0; b1 = c; }
    else if (hp >= 5 && hp < 6) { r1 = c; g1 = 0; b1 = x; }

    const m = lit - c / 2;
    return new Color(
      Math.round((r1 + m) * 255),
      Math.round((g1 + m) * 255),
      Math.round((b1 + m) * 255),
      alpha
    );
  }
}

// WCAG relative luminance of the colour's channels (alpha left out)
export function relativeLuminance(c: Color): number {
  const lin = (v: number) => {
    const s = channel(v) / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

// WCAG contrast ratio, 1..21
export function contrastRatio(a: Color, b: Color): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// `top` laid over `bottom` with opacity t (0..1), as an opaque colour
export function mixColors(top: Color, bottom: Color, t: number): Color {
  const k = unit(t);
  return new Color(
    top.r * k + bottom.r * (1 - k),
    top.g * k + bottom.g * (1 - k),
    top.b * k + bottom.b * (1 - k),
    1
  );
}

/** Apply one edit to each original colour, preserving the untouched channels. */
export type ColorChange =
  | { readonly type: 'rgb', readonly color: Color }
  | { readonly type: 'alpha', readonly alpha: number }
  | { readonly type: 'set', readonly color: Color }

export function applyColorChange(initial: Color, change: ColorChange): Color {
  if (change.type === 'alpha') return initial.opacify(unit(change.alpha))
  return change.color.opacify(change.type === 'rgb' ? initial.alpha : change.color.alpha)
}

/** Bare hex is accepted too. Only an explicit alpha replaces the target opacity. */
export function parseColorChange(text: string): ColorChange | null {
  const value = text.trim()
  try {
    const source = /^[0-9a-f]+$/i.test(value) ? '#' + value : value
    const { r, g, b, a } = Color.parse(source)
    if ([r, g, b].some(n => n < 0 || n > 255) || (a !== null && a > 1)) return null
    const color = new Color(r, g, b, a ?? 1)
    return a === null ? { type: 'rgb', color } : { type: 'set', color }
  } catch {
    return null
  }
}
