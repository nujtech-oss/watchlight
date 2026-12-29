// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { fingerprint, redact } from "./diff";
import type { AddedLine, Finding, Severity } from "./types";

export interface SecretRule {
  id: string;
  re: RegExp;
  severity: Severity;
  /** Which capture group holds the secret itself (0 = whole match). */
  group?: number;
}

/**
 * High-confidence patterns only: a false alarm on every PR teaches people to ignore the check.
 * The first block is shared with Lamplighter (src/core/guards.ts). Order matters: a more specific
 * rule must come before a looser one that would match the same text (Anthropic before OpenAI).
 * Patterns checked against each vendor's published token format on 2026-12-07.
 */
export const SECRET_RULES: SecretRule[] = [
  // Shared with Lamplighter
  { id: "aws-access-key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, severity: "block" },
  { id: "github-token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/g, severity: "block" },
  { id: "anthropic-key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g, severity: "block" },
  // OpenRouter keys also start with "sk-", so they come before the OpenAI rule
  { id: "openrouter-key", re: /\bsk-or-v1-[0-9a-f]{64}\b/g, severity: "block" },
  { id: "openai-key", re: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}/g, severity: "block" },
  { id: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g, severity: "block" },
  { id: "slack-token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, severity: "block" },
  { id: "stripe-live-key", re: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/g, severity: "block" },
  { id: "private-key-block", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/g, severity: "block" },
  { id: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, severity: "warn" },
  // Added for Watchlight
  { id: "gitlab-token", re: /\b(?:glpat|glptt|gldt|glrt|glft|glcbt|glimt|glagent|glsoat|gloas)-[A-Za-z0-9_-]{20,}\b/g, severity: "block" },
  { id: "npm-token", re: /\bnpm_[A-Za-z0-9]{36}\b/g, severity: "block" },
  { id: "pypi-token", re: /\bpypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{50,}/g, severity: "block" },
  { id: "huggingface-token", re: /\bhf_[A-Za-z]{34,}\b/g, severity: "block" },
  { id: "google-oauth-secret", re: /\bGOCSPX-[A-Za-z0-9_-]{28}\b/g, severity: "block" },
  { id: "sendgrid-key", re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g, severity: "block" },
  { id: "slack-webhook", re: /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{20,}/g, severity: "block" },
  { id: "discord-webhook", re: /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{50,}/g, severity: "block" },
  // Added in 0.1.0 hardening (2026-12-16): AI providers and the hosting and developer services
  // agents most often wire up. Every one has a documented, distinctive prefix.
  { id: "groq-key", re: /\bgsk_[A-Za-z0-9]{48,}\b/g, severity: "block" },
  { id: "xai-key", re: /\bxai-[A-Za-z0-9]{70,}\b/g, severity: "block" },
  { id: "perplexity-key", re: /\bpplx-[A-Za-z0-9]{40,}\b/g, severity: "block" },
  { id: "replicate-token", re: /\br8_[A-Za-z0-9]{37}\b/g, severity: "block" },
  { id: "slack-app-token", re: /\bxapp-\d-[A-Z0-9]+-\d+-[a-f0-9]{32,}\b/g, severity: "block" },
  { id: "shopify-token", re: /\bshp(?:at|ss|ca|pa)_[a-fA-F0-9]{32}\b/g, severity: "block" },
  { id: "digitalocean-token", re: /\bdo[opr]_v1_[a-f0-9]{64}\b/g, severity: "block" },
  { id: "doppler-token", re: /\bdp\.(?:pt|st|sa|ct|scim|audit)\.[A-Za-z0-9]{40,}\b/g, severity: "block" },
  { id: "databricks-token", re: /\bdapi[a-f0-9]{32}(?:-\d)?\b/g, severity: "block" },
  { id: "vault-token", re: /\bhv[sb]\.[A-Za-z0-9_-]{90,}/g, severity: "block" },
  { id: "terraform-token", re: /\b[A-Za-z0-9]{14}\.atlasv1\.[A-Za-z0-9_=-]{60,}/g, severity: "block" },
  { id: "linear-key", re: /\blin_api_[A-Za-z0-9]{40}\b/g, severity: "block" },
  { id: "docker-hub-token", re: /\bdckr_pat_[A-Za-z0-9_-]{27,}/g, severity: "block" },
  { id: "sentry-token", re: /\bsntry[us]_[A-Za-z0-9+/=_-]{60,}/g, severity: "block" },
  { id: "grafana-token", re: /\bglsa_[A-Za-z0-9]{32}_[A-Fa-f0-9]{8}\b|\bglc_[A-Za-z0-9+/]{32,}={0,2}/g, severity: "block" },
  { id: "postman-key", re: /\bPMAK-[a-f0-9]{24}-[a-f0-9]{34}\b/g, severity: "block" },
  { id: "newrelic-key", re: /\bNRAK-[A-Z0-9]{27}\b/g, severity: "block" },
  { id: "supabase-token", re: /\bsbp_[a-f0-9]{40}\b|\bsb_secret_[A-Za-z0-9_-]{30,}/g, severity: "block" },
  { id: "figma-token", re: /\bfigd_[A-Za-z0-9_-]{40,}/g, severity: "block" },
  { id: "notion-token", re: /\bntn_[A-Za-z0-9]{40,}\b/g, severity: "block" },
  { id: "pulumi-token", re: /\bpul-[a-f0-9]{40}\b/g, severity: "block" },
  { id: "stripe-webhook-secret", re: /\bwhsec_[A-Za-z0-9+/=]{32,}/g, severity: "block" },
  { id: "mapbox-secret-token", re: /\bsk\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g, severity: "block" },
  { id: "telegram-bot-token", re: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g, severity: "block" },
  { id: "twilio-api-key", re: /\bSK[0-9a-f]{32}\b/g, severity: "block" },
  { id: "age-secret-key", re: /\bAGE-SECRET-KEY-1[QPZRY9X8GF2TVDW0S3JN54KHCE6MUA7L]{58}\b/g, severity: "block" },
  { id: "azure-storage-key", re: /\bAccountKey=([A-Za-z0-9+/]{86}==)/g, severity: "block", group: 1 },
  { id: "database-url-password", re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s:/@'"]+:([^\s@/'"]{6,})@[^\s'"]+/g, severity: "warn", group: 1 },
];

/** Values that are clearly documentation, not a real key. */
const PLACEHOLDER = /EXAMPLE|example|xxxxx|XXXXX|your[-_]?|<[^>]*>|\$\{|\{\{|changeme|placeholder|dummy|redacted|\*{4}|^password$/;

/** A database URL that points at the developer's own machine holds a dev password, not a leak. */
const LOCAL_DB = /@(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?:[:/]|$)/;

const ENV_FILE = /(^|\/)\.env(\.[A-Za-z0-9_-]+)?$/;
const ENV_TEMPLATE = /\.(example|sample|template|dist|defaults)$/;

/** Code that reads or checks keys mentions the header line too. Only a header with key text after it is a key. */
function keyFollows(l: AddedLine, end: number, next: AddedLine | undefined): boolean {
  const rest = l.text.slice(end).replace(/^(\\r|\\n|\s)+/, "");
  if (/^[A-Za-z0-9+/=]{16}/.test(rest)) return true;
  if (!/^["'`,;+\\\s]*$/.test(rest) || next?.file !== l.file || next.line !== l.line + 1) return false;
  return /^[\s"'`>|+-]*([A-Za-z0-9+/=]{16}|(Proc-Type|DEK-Info|Version|Comment):)/.test(next.text) || next.text.trim() === "";
}

export function scanSecrets(lines: AddedLine[]): Finding[] {
  const findings: Finding[] = [];
  lines.forEach((l, at) => {
    const taken: Array<[number, number]> = [];
    for (const rule of SECRET_RULES) {
      rule.re.lastIndex = 0;
      for (let m = rule.re.exec(l.text); m; m = rule.re.exec(l.text)) {
        const start = m.index;
        const end = start + m[0].length;
        if (taken.some(([a, b]) => start < b && end > a)) continue;
        const secret = m[rule.group ?? 0] ?? m[0];
        if (PLACEHOLDER.test(secret)) continue;
        if (rule.id === "private-key-block" && !keyFollows(l, end, lines[at + 1])) continue;
        if (rule.id === "database-url-password" && LOCAL_DB.test(m[0])) continue;
        taken.push([start, end]);
        findings.push({
          check: "secret",
          rule: rule.id,
          severity: rule.severity,
          file: l.file,
          line: l.line,
          column: start + 1,
          message: `${rule.id}: ${redact(secret)}`,
          hint: "Remove it from the change, rotate the key, and load it from the environment or a secret store instead.",
          fingerprint: fingerprint(secret),
        });
      }
    }
  });
  return findings;
}

/** A real .env file in a commit is almost always a mistake, even when no known key pattern matches. */
export function scanEnvFiles(changed: string[]): Finding[] {
  return changed
    .filter((f) => ENV_FILE.test(f) && !ENV_TEMPLATE.test(f))
    .map((f) => ({
      check: "env-file" as const,
      rule: "env-file-committed",
      severity: "warn" as const,
      file: f,
      message: `${f} is being committed`,
      hint: "Add it to .gitignore and commit a .env.example with empty values instead.",
    }));
}
