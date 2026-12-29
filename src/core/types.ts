// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

export type Severity = "block" | "warn";

export type CheckId = "secret" | "package" | "unicode" | "mcp-config" | "env-file" | "agent-config" | "workflow" | "install-script" | "lockfile";

export interface Finding {
  check: CheckId;
  /** Stable rule id, such as "github-token" or "package-missing". */
  rule: string;
  severity: Severity;
  file: string;
  line?: number;
  column?: number;
  message: string;
  /** What to do about it, in one sentence. */
  hint?: string;
  /** Short hash of the matched text, for allow-listing a known false alarm. */
  fingerprint?: string;
  /** Extra machine-readable details for other tools (shown in JSON output only). */
  meta?: Record<string, string>;
}

export interface AddedLine {
  file: string;
  line: number;
  text: string;
}

/**
 * Where the checks read from. A staged commit, a PR range and a plain folder scan
 * all look the same to the checks.
 */
export interface ChangeSource {
  /** Unified diff of the change (added lines are what the line checks look at). */
  diff(): Promise<string>;
  /** Paths added or modified by the change, relative to the repo root. */
  changedFiles(): Promise<string[]>;
  /** File content before the change, or undefined if the file is new. */
  readBefore(path: string): Promise<string | undefined>;
  /** File content after the change, or undefined if it was deleted. */
  readAfter(path: string): Promise<string | undefined>;
  /** Every tracked file, not a change: there is no "before" to take the settings from. */
  wholeTree?: boolean;
  /** Names of the npm packages the repo itself holds. */
  localPackages?(): Promise<Set<string>>;
}
