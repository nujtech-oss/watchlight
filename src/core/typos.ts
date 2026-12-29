// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

/**
 * "Did you mean ...?" for package names one or two keystrokes away from a very popular package.
 * Typosquats sit on exactly these names, and an agent that half-remembers a name lands on them.
 * Lists are a hand-picked slice of each registry's most downloaded packages (2026-12-16); a short
 * list keeps false alarms down, because a long tail of popular names makes everything look close.
 */
import type { Ecosystem } from "./deps";

const NPM = `react react-dom react-router react-router-dom next vue vuex nuxt svelte angular @angular/core preact
express koa fastify hono axios node-fetch undici got superagent request lodash underscore ramda moment dayjs date-fns luxon
typescript ts-node tsx esbuild webpack vite rollup parcel babel-loader @babel/core eslint prettier jest vitest mocha chai sinon
jsdom puppeteer playwright cypress commander yargs chalk debug dotenv uuid nanoid classnames clsx tailwindcss postcss autoprefixer
sass less styled-components @emotion/react redux @reduxjs/toolkit zustand mobx rxjs immer zod yup joi ajv graphql apollo-server
@apollo/client mongoose mongodb mysql mysql2 pg sequelize prisma @prisma/client typeorm knex redis ioredis socket.io ws
body-parser cors helmet morgan cookie-parser multer passport jsonwebtoken bcrypt bcryptjs nodemailer winston pino
cross-env rimraf glob minimatch semver fs-extra mkdirp chokidar nodemon concurrently husky lint-staged inquirer ora
openai @anthropic-ai/sdk langchain @langchain/core ai @modelcontextprotocol/sdk aws-sdk @aws-sdk/client-s3 firebase
stripe twilio sharp jimp cheerio marked markdown-it highlight.js three d3 chart.js socket.io-client electron
react-native expo @tanstack/react-query swr formik react-hook-form framer-motion antd @mui/material bootstrap jquery
core-js regenerator-runtime tslib rxjs-compat source-map-support yaml js-yaml xml2js qs query-string form-data
http-proxy-middleware webpack-dev-server html-webpack-plugin css-loader style-loader file-loader url-loader
node-cron cron bull bullmq kafkajs amqplib ethers web3 crypto-js big.js bignumber.js decimal.js validator`;

const PYPI = `requests urllib3 httpx aiohttp certifi idna charset-normalizer numpy pandas scipy matplotlib seaborn plotly
scikit-learn tensorflow keras torch torchvision transformers datasets tokenizers huggingface-hub accelerate
openai anthropic langchain langchain-core langchain-openai llama-index tiktoken pydantic fastapi starlette uvicorn
gunicorn flask django djangorestframework celery redis sqlalchemy alembic psycopg2 psycopg2-binary pymysql pymongo
boto3 botocore awscli google-cloud-storage azure-storage-blob pyyaml toml tomli python-dotenv click typer rich tqdm
colorama jinja2 markupsafe beautifulsoup4 lxml selenium playwright scrapy pillow opencv-python pytest pytest-cov
mock coverage tox black flake8 pylint mypy ruff isort setuptools wheel pip virtualenv poetry six attrs packaging
python-dateutil pytz arrow pendulum cryptography pyjwt bcrypt paramiko pyopenssl jsonschema marshmallow
protobuf grpcio websockets websocket-client pyzmq docker kubernetes networkx sympy statsmodels xgboost lightgbm
catboost nltk spacy gensim streamlit gradio dash bokeh jupyter notebook ipython ipykernel mcp`;

const CRATES = `serde serde_json serde_derive tokio futures async-trait anyhow thiserror clap rand regex lazy_static once_cell
log env_logger tracing tracing-subscriber reqwest hyper axum actix-web warp tower chrono time uuid bytes itertools
rayon crossbeam parking_lot syn quote proc-macro2 base64 sha2 hex ring rustls openssl sqlx diesel tonic prost
toml config dirs tempfile walkdir glob num_cpus libc bitflags byteorder memchr indexmap hashbrown smallvec`;

const LISTS: Record<Ecosystem, Set<string>> = {
  npm: new Set(NPM.split(/\s+/).filter(Boolean)),
  pypi: new Set(PYPI.split(/\s+/).filter(Boolean)),
  crates: new Set(CRATES.split(/\s+/).filter(Boolean)),
  go: new Set(),
};

/** Optimal string alignment distance (Levenshtein plus swapping two neighbours), capped at max+1. */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length]![b.length]!;
}

/** Same name once separators and case are ignored: "react_dom", "ReactDom" vs "react-dom". */
const squash = (s: string) => s.toLowerCase().replace(/[-_.]/g, "");

/** The popular package this name looks like a slip of, if any. */
export function lookalike(ecosystem: Ecosystem, name: string): string | undefined {
  const list = LISTS[ecosystem];
  if (list.has(name) || name.startsWith("@types/")) return undefined;
  const n = name.toLowerCase();
  let best: { name: string; d: number } | undefined;
  for (const p of list) {
    if (p.length < 5) continue; // short names are too close to everything
    const allowed = p.length >= 10 ? 2 : 1;
    const d = squash(n) === squash(p) ? 0.5 : editDistance(n, p, allowed);
    // A popular name with a scope or suffix bolted on ("react-dom-x") is a different package, not a slip.
    if (d <= allowed && (!best || d < best.d)) best = { name: p, d };
  }
  // Scope swaps: "@anthropic/sdk" for "@anthropic-ai/sdk".
  if (!best && name.startsWith("@")) {
    const [scope, rest] = name.split("/");
    for (const p of list) {
      if (!p.startsWith("@")) continue;
      const [ps, pr] = p.split("/");
      if (pr === rest && ps !== scope && editDistance(scope!, ps!, 3) <= 3) return p;
    }
  }
  return best?.name;
}
