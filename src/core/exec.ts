// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

/**
 * Shell text that downloads something and runs it straight away ("curl ... | sh"). In a hook,
 * an install script or an MCP launch command this runs on every teammate's machine with no review.
 */
export const DOWNLOAD_AND_RUN = new RegExp(
  [
    String.raw`\b(?:curl|wget)\b[^|;&\n]*\|\s*(?:sudo\s+)?(?:ba|z|da|k)?sh\b`,
    String.raw`\b(?:curl|wget)\b[^|;&\n]*\|\s*(?:sudo\s+)?(?:python3?|node|perl|ruby|bun|deno)\b`,
    String.raw`\b(?:ba|z)?sh\s+-c\s+["']?\$\(\s*(?:curl|wget)\b`,
    String.raw`\b(?:ba|z)?sh\s+<\(\s*(?:curl|wget)\b`,
    String.raw`\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^|;\n]*\|\s*(?:iex|Invoke-Expression)\b`,
    String.raw`\bbase64\s+(?:-d|--decode|-D)\b[^|;\n]*\|\s*(?:ba|z)?sh\b`,
  ].join("|"),
  "i",
);

/** 1-based line of the first line that contains `needle`, if any. */
export function lineOf(text: string | undefined, needle: string): number | undefined {
  if (!text) return undefined;
  const i = text.split("\n").findIndex((l) => l.includes(needle));
  return i >= 0 ? i + 1 : undefined;
}

export function short(s: string, n = 120): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? one.slice(0, n - 1) + "…" : one;
}
