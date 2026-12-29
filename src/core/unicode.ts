// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import type { AddedLine, Finding } from "./types";
import { globToRegExp } from "./glob";

/**
 * Files that AI coding agents read as instructions. Hidden text here can steer an agent into
 * writing a backdoor (the "rules file backdoor" attack). Locations checked against each tool's
 * docs on 2026-12-07 and 2026-12-16; add new ones here and nowhere else.
 */
export const RULES_FILE_GLOBS = [
  "**/CLAUDE.md",
  "**/CLAUDE.local.md",
  "**/AGENTS.md",
  "**/AGENT.md",
  "**/GEMINI.md",
  "**/.cursorrules",
  "**/.cursor/rules/**",
  "**/.windsurfrules",
  "**/.windsurf/rules/**",
  "**/.clinerules",
  "**/.clinerules/**",
  "**/.roo/rules/**",
  "**/.github/copilot-instructions.md",
  "**/.github/instructions/**",
  "**/.github/prompts/**",
  "**/.github/chatmodes/**",
  "**/.github/agents/**",
  "**/.claude/commands/**",
  "**/.claude/agents/**",
  "**/.claude/skills/**",
  "**/SKILL.md",
  "**/.agents/**",
  "**/.claude/settings.json",
  "**/.codex/**",
  "**/.junie/guidelines.md",
  "**/.kiro/steering/**",
  "**/.amazonq/rules/**",
  "**/.augment/rules/**",
  "**/.augment-guidelines",
  "**/.trae/rules/**",
  "**/.rules",
  "**/.cursor/commands/**",
  "**/.gemini/commands/**",
  "**/.claude/settings.local.json",
  "**/AGENTS.override.md",
  "**/.lamplighter/**",
  // MCP configs: an agent trusts the tool descriptions and commands listed here
  "**/.mcp.json",
  "**/.cursor/mcp.json",
  "**/.vscode/mcp.json",
  "**/.gemini/settings.json",
  "**/.roo/mcp.json",
  "**/.kiro/settings/mcp.json",
  "**/claude_desktop_config.json",
];

const RULES_RES = RULES_FILE_GLOBS.map(globToRegExp);

export function isRulesFile(path: string, extra: string[] = []): boolean {
  return RULES_RES.some((r) => r.test(path)) || extra.some((g) => globToRegExp(g).test(path));
}

interface Kind {
  name: string;
  /** Hidden in rules files always blocks. Elsewhere, only bidi controls warn (Trojan Source). */
  bidi?: boolean;
}

/** Characters that render as nothing (or reorder text) but an agent still reads. */
export function classify(cp: number): Kind | undefined {
  if (cp >= 0xe0000 && cp <= 0xe007f) return { name: "tag character" };
  if (cp >= 0xe0100 && cp <= 0xe01ef) return { name: "variation selector supplement" };
  if (cp >= 0x202a && cp <= 0x202e) return { name: "bidi embedding/override", bidi: true };
  if (cp >= 0x2066 && cp <= 0x2069) return { name: "bidi isolate", bidi: true };
  if (cp === 0x200e || cp === 0x200f || cp === 0x061c) return { name: "bidi mark", bidi: true };
  if (cp >= 0x200b && cp <= 0x200d) return { name: "zero-width character" };
  if (cp >= 0x2060 && cp <= 0x2064) return { name: "invisible operator" };
  if (cp === 0xfeff) return { name: "zero-width no-break space" };
  if (cp === 0x00ad) return { name: "soft hyphen" };
  if (cp === 0x180e) return { name: "Mongolian vowel separator" };
  if (cp === 0x115f || cp === 0x1160 || cp === 0x3164 || cp === 0xffa0) return { name: "Hangul filler" };
  if (cp >= 0xfff9 && cp <= 0xfffb) return { name: "interlinear annotation" };
  if (cp >= 0xfe00 && cp <= 0xfe0f) return { name: "variation selector" };
  return undefined;
}

/**
 * Tag characters (U+E0020 to U+E007E) mirror printable ASCII one for one, which is how attackers
 * smuggle a readable instruction past a human reviewer. Decoding it shows the reviewer what the
 * agent will read.
 */
export function decodeTags(text: string): string {
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0xe0020 && cp <= 0xe007e) out += String.fromCharCode(cp - 0xe0000);
  }
  return out;
}

const hex = (cp: number) => "U+" + cp.toString(16).toUpperCase().padStart(4, "0");

/** ZWJ (U+200D) and VS16 (U+FE0F) are normal inside emoji. Allow them next to a pictograph. */
function emojiContext(chars: string[], i: number): boolean {
  if (chars[i] === "\uFE0F" && chars[i + 1] === "\u20E3") return true; // keycaps such as 1 in a box
  const pict = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|⃣/u;
  const prev = chars[i - 1] ?? "";
  const next = chars[i + 1] ?? "";
  return pict.test(prev) || (chars[i]!.codePointAt(0) === 0x200d && pict.test(next));
}

/** Persian, Hindi and related scripts need zero-width joiners between letters to be spelled right. */
const JOINING = /[\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}]/u;

/** Flags of England, Scotland and Wales are a black flag followed by tag characters. */
const TAG_FLAG = /\u{1F3F4}[\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0073}\u{E0063}\u{E0074}\u{E0077}\u{E006C}]{5}\u{E007F}/gu;
const FLAG_CODES = ["gbeng", "gbsct", "gbwls"];

/** Which characters of a line are hidden and have no honest reason to be there. */
function hiddenAt(chars: string[], firstLine: boolean): Set<number> {
  const out = new Set<number>();
  const inFlag = new Set<number>();
  if (chars.includes("\u{1F3F4}")) {
    const text = chars.join("");
    for (const m of text.matchAll(TAG_FLAG)) {
      if (!FLAG_CODES.includes(decodeTags(m[0]))) continue;
      const at = Array.from(text.slice(0, m.index)).length;
      for (let k = 1; k <= 6; k++) inFlag.add(at + k);
    }
  }
  chars.forEach((ch, i) => {
    const cp = ch.codePointAt(0)!;
    if (!classify(cp) || inFlag.has(i)) return;
    if ((cp === 0x200d || cp === 0xfe0f || cp === 0xfe0e) && emojiContext(chars, i)) return;
    if ((cp === 0x200c || cp === 0x200d) && JOINING.test(chars[i - 1] ?? "") && JOINING.test(chars[i + 1] ?? "")) return;
    if (cp === 0xfeff && firstLine && i === 0) return; // byte-order mark
    out.add(i);
  });
  return out;
}

export function scanLineUnicode(l: AddedLine, inRules: boolean): Finding | undefined {
  const chars = Array.from(l.text);
  const hiddenChars = hiddenAt(chars, l.line === 1);
  const seen = new Map<string, number[]>();
  let first = -1;
  let count = 0;
  let col = 0;
  chars.forEach((ch, i) => {
    const cp = ch.codePointAt(0)!;
    col += ch.length;
    const kind = classify(cp);
    if (!kind || !hiddenChars.has(i)) return;
    // Zero-width characters in ordinary source are noisy (i18n strings, tests). Only bidi matters there.
    if (!inRules && !kind.bidi) return;
    count++;
    if (first < 0) first = col - ch.length + 1;
    const list = seen.get(kind.name) ?? [];
    if (!list.includes(cp)) list.push(cp);
    seen.set(kind.name, list);
  });
  if (!count) return undefined;
  const kinds = [...seen.entries()].map(([name, cps]) => `${name} (${cps.slice(0, 3).map(hex).join(", ")})`).join("; ");
  const hidden = decodeTags(chars.filter((_, i) => hiddenChars.has(i)).join(""));
  if (inRules) {
    return {
      check: "unicode",
      rule: "hidden-unicode-rules-file",
      severity: "block",
      file: l.file,
      line: l.line,
      column: first,
      message: `${count} hidden character${count === 1 ? "" : "s"} in an AI rules file: ${kinds}` + (hidden ? `. Hidden text reads: "${hidden.slice(0, 200)}"` : ""),
      hint: "An agent reads text you cannot see here. Retype the line by hand, or strip it with `watchlight scan --fix`.",
    };
  }
  return {
    check: "unicode",
    rule: "bidi-control",
    severity: "warn",
    file: l.file,
    line: l.line,
    column: first,
    message: `bidirectional control characters can make code read differently from how it runs: ${kinds}`,
    hint: "Remove them unless this line holds right-to-left text on purpose.",
  };
}

export function scanUnicode(lines: AddedLine[], extraRules: string[] = []): Finding[] {
  const out: Finding[] = [];
  for (const l of lines) {
    const f = scanLineUnicode(l, isRulesFile(l.file, extraRules));
    if (f) out.push(f);
  }
  return out;
}

/** Remove hidden characters from a rules file's text (keeps emoji joiners and a leading BOM). */
export function stripHidden(text: string): string {
  return text
    .split("\n")
    .map((line, n) => {
      const chars = Array.from(line);
      const hidden = hiddenAt(chars, n === 0);
      return chars.filter((_, i) => !hidden.has(i)).join("");
    })
    .join("\n");
}
