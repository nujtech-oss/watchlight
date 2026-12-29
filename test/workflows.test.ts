// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { addedLines } from "../src/core/diff";
import { scanWorkflow, scriptLines } from "../src/core/workflows";
import { addDiff } from "./helpers";

const scan = (file: string, text: string, before?: string) => scanWorkflow(file, before, text, addedLines(addDiff(file, text.split("\n"))));
const W = ".github/workflows/ci.yml";

describe("scriptLines", () => {
  it("finds inline and block run and script values", () => {
    const text = ["steps:", "  - run: echo hi", "  - run: |", "      echo a", "      echo b", "    env:", "      X: 1", "  - uses: actions/github-script@v7", "    with:", "      script: |", "        core.info(1)"].join("\n");
    expect([...scriptLines(text)]).toEqual([2, 4, 5, 11]);
  });
});

describe("scanWorkflow", () => {
  it("blocks untrusted event text inside run", () => {
    const text = ["on: issues", "jobs:", "  t:", "    runs-on: ubuntu-latest", "    steps:", "      - run: |", '          echo "${{ github.event.issue.title }}"'].join("\n");
    expect(scan(W, text).map((f) => [f.rule, f.line])).toEqual([["workflow-script-injection", 7]]);
  });
  it("allows the same text in env and in if", () => {
    const text = ["on: issues", "jobs:", "  t:", "    if: contains(github.event.issue.title, 'bug')", "    steps:", "      - env:", "          TITLE: ${{ github.event.issue.title }}", '        run: echo "$TITLE"'].join("\n");
    expect(scan(W, text)).toEqual([]);
  });
  it("blocks a pwn request: pull_request_target plus checkout of the PR head", () => {
    const text = ["on: pull_request_target", "jobs:", "  b:", "    steps:", "      - uses: actions/checkout@v5", "        with:", "          ref: ${{ github.event.pull_request.head.sha }}", "      - run: npm test"].join("\n");
    expect(scan(".github/workflows/pr.yaml", text).map((f) => f.rule)).toEqual(["workflow-pwn-request"]);
  });
  it("leaves plain pull_request checkouts alone", () => {
    const text = ["on: pull_request", "jobs:", "  b:", "    steps:", "      - uses: actions/checkout@v5", "        with:", "          ref: ${{ github.event.pull_request.head.sha }}"].join("\n");
    expect(scan(W, text)).toEqual([]);
  });
  it("blocks toJSON(secrets) and warns on write-all", () => {
    const text = ["permissions: write-all", "jobs:", "  a:", "    steps:", "      - env:", "          ALL: ${{ toJSON(secrets) }}"].join("\n");
    expect(scan(W, text).map((f) => [f.rule, f.severity])).toEqual([
      ["workflow-write-all", "warn"],
      ["workflow-all-secrets", "block"],
    ]);
  });
  it("ignores files outside .github/workflows", () => {
    expect(scan("docs/example.yml", '- run: echo "${{ github.event.issue.title }}"')).toEqual([]);
  });
});
