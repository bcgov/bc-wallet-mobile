# IAS fake

> **NOT PRODUCTION.** A test double only. It holds synthetic personas and fake keys, and keeps all state in memory.

An in-memory fake of the BC Services Card identity API (IAS). The BCSC mobile app can run against it instead of a real IAS environment, for development and tests.

It answers every call the app makes with a response of the shape IAS sends (signed and encrypted where IAS does). It matches the shape of the real responses, not the rules behind them: it accepts what the app sends and verifies no token. It is for testing the app, and never evidence of how IAS behaves.

It is its own Yarn project, separate from the app and from `e2e`, with its own lockfile and Docker build context.

## Quick start

```sh
cd e2e/ias-fake
corepack enable
yarn install
yarn dev        # http://localhost:3000
```

Then open the control page at <http://localhost:3000/__fake/ui>, or use the CLI: `yarn fake --help`.

| Doc                                                  | What it covers                                                               |
| ---------------------------------------------------- | ---------------------------------------------------------------------------- |
| [`docs/develop.md`](docs/develop.md)                 | Configuration, endpoints, the control API, its CLI and web page, and tests   |
| [`docs/fault-catalogue.md`](docs/fault-catalogue.md) | The named faults, and the screen or alert each one should produce in the app |
| [`docs/design-system.md`](docs/design-system.md)     | How the control page is styled                                               |

## Run in Docker

The image is small, runs as a non-root user and needs no secrets, mounts or volumes: the signing key is a committed fake.

```sh
docker build --build-arg GIT_SHA=$(git rev-parse HEAD) -t ias-fake:local .
docker run --rm --read-only -p 3000:3000 ias-fake:local
```

Or build and run in one step:

```sh
GIT_SHA=$(git rev-parse HEAD) docker compose up --build   # http://localhost:3000
IAS_FAKE_PORT=4000 docker compose up                      # publish on another host port
```

An image built without `GIT_SHA` reports `dev` from `/__fake/version`. Check that it is up:

```sh
curl localhost:3000/__fake/health
curl localhost:3000/__fake/version
```

Leave `PUBLIC_BASE_URL` unset, so each caller gets URLs on the host it called. Set it (`-e PUBLIC_BASE_URL=https://...`) only for a proxy or tunnel that rewrites `Host`.

## Reset

All state is in memory. Restart the container (`docker compose restart` or `docker restart <name>`) or the `yarn dev` process to reset everything, or `curl -X POST localhost:3000/__fake/reset` to reset without a restart. Under `yarn dev`, state is cleared whenever the app restarts, which happens after an edit to code the app loads, even one with a type error. An edit to a file the app doesn't load (a new unimported file, say) doesn't restart it, so use `POST /__fake/reset` for a guaranteed reset. For per-client reset, see the [Control API](docs/develop.md#control-api) in `docs/develop.md`.

## Base URL per target

Point the app's IAS base URL at the fake:

| Target           | Base URL                    |
| ---------------- | --------------------------- |
| iOS Simulator    | `http://localhost:3000`     |
| Android emulator | `http://10.0.2.2:3000`      |
| Physical device  | `http://<your LAN IP>:3000` |

One running fake serves all of them at once: each caller sees discovery URLs on the host it called.
