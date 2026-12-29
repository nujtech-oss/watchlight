// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

/**
 * Minimal glob to RegExp: `**` crosses folders, `*` and `?` stay inside one, `{a,b}` alternates.
 * A pattern starting with double-star-slash also matches at the repo root.
 */
export function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*") {
      if (glob[i + 1] === "*") {
        const slash = glob[i + 2] === "/";
        re += slash ? "(?:.*/)?" : ".*";
        i += slash ? 2 : 1;
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else if (c === "{") {
      const close = glob.indexOf("}", i);
      if (close < 0) re += "\\{";
      else {
        re += "(?:" + glob.slice(i + 1, close).split(",").map(escape).join("|") + ")";
        i = close;
      }
    } else re += escape(c);
  }
  return new RegExp("^" + re + "$");
}

function escape(s: string): string {
  return s.replace(/[.+^$()|[\]\\]/g, "\\$&");
}

export function matchesAny(path: string, globs: string[]): boolean {
  return globs.some((g) => globToRegExp(g).test(path));
}
