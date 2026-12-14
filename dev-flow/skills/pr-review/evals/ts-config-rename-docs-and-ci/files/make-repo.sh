#!/usr/bin/env bash
# Builds ./repo: a Node/TypeScript worker on main, plus chore/rename-token-and-preview that renames
# an env var and adds a preview-deploy workflow.
set -eu
rm -rf repo && mkdir repo && cd repo
git init -q -b main
g() { git -c user.name="Caio Mendes" -c user.email="caio@example.com" "$@"; }

mkdir -p src .github/workflows
cat > package.json <<'EOF'
{
  "name": "notify-worker",
  "version": "2.3.0",
  "private": true,
  "scripts": {
    "build": "tsc -p .",
    "test": "node --test dist/"
  },
  "devDependencies": {
    "typescript": "5.6.3"
  }
}
EOF
cat > src/config.ts <<'EOF'
export interface Config {
  apiBaseUrl: string;
  apiToken: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const apiToken = env.API_TOKEN;
  if (!apiToken) {
    throw new Error("API_TOKEN is not set");
  }
  return {
    apiBaseUrl: env.API_BASE_URL ?? "https://api.example.com",
    apiToken,
  };
}
EOF
cat > src/index.ts <<'EOF'
import { loadConfig } from "./config";

const config = loadConfig();
console.log(`notify-worker started against ${config.apiBaseUrl}`);
EOF
cat > .env.example <<'EOF'
API_BASE_URL=https://api.example.com
API_TOKEN=
EOF
cat > README.md <<'EOF'
# notify-worker

Sends notification batches to the platform API.

## Configuration

| Variable | Required | Description |
|---|---|---|
| `API_TOKEN` | yes | Token used to call the platform API. The worker refuses to start without it. |
| `API_BASE_URL` | no | Defaults to `https://api.example.com`. |

In production the variables come from the `notify-worker` secret in the cluster.
EOF
cat > .github/workflows/ci.yml <<'EOF'
name: CI
on:
  pull_request:
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm ci
      - run: npm run build && npm test
EOF
g add -A && g commit -qm "notify-worker"

git checkout -qb chore/rename-token-and-preview
cat > src/config.ts <<'EOF'
export interface Config {
  apiBaseUrl: string;
  apiToken: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const apiToken = env.SERVICE_API_TOKEN;
  if (!apiToken) {
    throw new Error("SERVICE_API_TOKEN is not set");
  }
  return {
    apiBaseUrl: env.API_BASE_URL ?? "https://api.example.com",
    apiToken,
  };
}
EOF
cat > .github/workflows/preview.yml <<'EOF'
name: Preview
on:
  pull_request_target:
    types: [opened, synchronize]
jobs:
  preview:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          ref: ${{ github.event.pull_request.head.sha }}
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm ci && npm run build
      - run: echo "Deploying preview for ${{ github.event.pull_request.title }}"
      - uses: someorg/deploy-preview-action@main
        with:
          token: ${{ secrets.PREVIEW_DEPLOY_TOKEN }}
          path: dist
EOF
g add -A && g commit -qm "chore: rename API token variable and add preview deploys" -m "The platform team renamed the token to SERVICE_API_TOKEN so it matches the other services.
Also deploys a preview of every PR, including PRs from forks, so reviewers can try it."
echo "repo ready: $(pwd) on $(git branch --show-current)"
