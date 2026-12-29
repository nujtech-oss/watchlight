// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0
// Renames the bundles and adds a shebang to the CLI so `npx watchlight` works.
import { readFileSync, writeFileSync, renameSync, chmodSync } from "node:fs";
renameSync("dist/main.js", "dist/cli.js");
const cli = readFileSync("dist/cli.js", "utf8");
if (!cli.startsWith("#!")) writeFileSync("dist/cli.js", "#!/usr/bin/env node\n" + cli);
chmodSync("dist/cli.js", 0o755);
