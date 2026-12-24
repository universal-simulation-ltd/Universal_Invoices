// The lines of an address or bank block. Pure, and imports nothing, so any of the lib files can use it.

/**
 * Address and bank blocks print as typed, blank lines between their lines
 * included (James, 2026-12-24: "should register the line breaks added in the
 * live editor"). Only the blank lines before the first and after the last go.
 */
export function blockLines(xs: string[]): string[] {
  const out = xs.map((x) => x.trim());
  while (out.length && !out[0]) out.shift();
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}
