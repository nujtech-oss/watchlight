// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

/**
 * GitHub Actions workflow mistakes that hand a stranger's pull request the repo's secrets.
 * Agents write workflows by pattern-matching examples, and these are the patterns GitHub's own
 * security guidance warns about (checked 2026-12-16):
 * - "Keeping your GitHub Actions and workflows secure: preventing pwn requests"
 *   (pull_request_target or workflow_run plus a checkout of the pull request's code)
 * - "Security hardening for GitHub Actions: understanding the risk of script injections"
 *   (untrusted event fields inside run: or script:)
 */
import type { AddedLine, Finding } from "./types";

const WORKFLOW = /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/;

export const isWorkflow = (path: string) => WORKFLOW.test(path);

/** Event fields anyone who opens an issue or pull request controls. */
const UNTRUSTED = new RegExp(
  String.raw`\$\{\{[^}]*\b(?:` +
    [
      String.raw`github\.event\.(?:issue|pull_request|discussion)\.(?:title|body)`,
      String.raw`github\.event\.(?:comment|review|review_comment)\.body`,
      String.raw`github\.event\.pages\.[^}]*\.page_name`,
      String.raw`github\.event\.commits\.[^}]*\.(?:message|author\.(?:email|name))`,
      String.raw`github\.event\.head_commit\.(?:message|author\.(?:email|name))`,
      String.raw`github\.event\.pull_request\.head\.(?:ref|label|repo\.default_branch)`,
      String.raw`github\.event\.workflow_run\.(?:head_branch|display_title|head_commit\.message)`,
      String.raw`github\.head_ref`,
    ].join("|") +
    String.raw`)\b[^}]*\}\}`,
);

const PR_CODE_REF = /\bref:\s*["']?(?:refs\/pull\/)?\$\{\{\s*(?:github\.event\.(?:pull_request\.|issue\.)?number|github\.event\.pull_request\.head\.(?:sha|ref)|github\.head_ref|github\.event\.workflow_run\.head_(?:sha|branch)|format\([^}]*pull\/)/;
const PRIVILEGED_TRIGGER = /^[^#\n]*\b(?:pull_request_target|workflow_run)\b/m;

/** Lines (1-based) that sit inside a `run:` or github-script `script:` value. */
export function scriptLines(text: string): Set<number> {
  const lines = text.split("\n");
  const out = new Set<number>();
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*(?:-\s+)?)(run|script):\s*(.*)$/.exec(lines[i]!);
    if (!m) continue;
    const indent = m[1]!.length; // column of the key itself, after any "- "
    const value = m[3]!.trim();
    if (value && !/^[|>][-+0-9]*$/.test(value)) {
      out.add(i + 1);
      continue;
    }
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j]!;
      if (l.trim() === "") continue;
      if (l.length - l.trimStart().length <= indent) break;
      out.add(j + 1);
    }
  }
  return out;
}

export function scanWorkflow(file: string, before: string | undefined, after: string | undefined, added: AddedLine[]): Finding[] {
  if (!isWorkflow(file) || after === undefined) return [];
  const out: Finding[] = [];
  const mine = added.filter((l) => l.file === file);
  const inScript = scriptLines(after);

  for (const l of mine) {
    if (inScript.has(l.line) && UNTRUSTED.test(l.text)) {
      out.push({
        check: "workflow",
        rule: "workflow-script-injection",
        severity: "block",
        file,
        line: l.line,
        message: "Text from an issue or pull request is pasted straight into a script, so whoever writes that text can run commands in this workflow",
        hint: "Pass it through env: (for example TITLE: ${{ github.event.issue.title }}) and use \"$TITLE\" in the script.",
      });
    }
    if (/\$\{\{\s*toJSON\(\s*secrets\s*\)\s*\}\}/i.test(l.text)) {
      out.push({ check: "workflow", rule: "workflow-all-secrets", severity: "block", file, line: l.line, message: "Every repository secret is passed to one step with toJSON(secrets)", hint: "Pass only the secrets the step needs, one by one." });
    }
    if (/^\s*permissions:\s*write-all\s*$/.test(l.text)) {
      out.push({ check: "workflow", rule: "workflow-write-all", severity: "warn", file, line: l.line, message: "The workflow token can now write to everything in the repository", hint: "Grant only the permissions the job needs, such as contents: read." });
    }
  }

  // Pwn request: a privileged trigger together with a checkout of the pull request's own code.
  const pwn = (t: string | undefined) => !!t && PRIVILEGED_TRIGGER.test(t) && PR_CODE_REF.test(t);
  if (pwn(after) && !pwn(before)) {
    const ref = mine.find((l) => PR_CODE_REF.test(l.text)) ?? mine.find((l) => /pull_request_target|workflow_run/.test(l.text));
    out.push({
      check: "workflow",
      rule: "workflow-pwn-request",
      severity: "block",
      file,
      line: ref?.line,
      message: "A pull_request_target or workflow_run workflow checks out the pull request's code. It runs with this repo's secrets and write token, so any fork can run code with them",
      hint: "Use the pull_request trigger for anything that builds or runs the pull request's code, or split it into an unprivileged job.",
    });
  }
  return out;
}
