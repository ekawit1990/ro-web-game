# Music Land — Initial Code Audit

Date: 2026-12-14
Repository: `ekawit1990/ro-web-game`
Baseline: `main` at `efc18f8bc3b320b34c70137b3c34dae356769396`
Working branch: `audit/initial-code-review`

## Scope reviewed

Inspected the repository tree (754 tracked files) and read the root/server package manifests and lockfiles, deployment configuration, service worker, account/authentication routes, database adapter, game-room lifecycle and selected gameplay handlers, client bootstrap/session/store modules, guest-account UI, and SQL migration entry points.

This is an initial static review, not a claim that every line of every asset, SQL statement, or gameplay module has been exhaustively verified. Runtime/build checks are pending CI.

## Confirmed deployment issue

### Server runtime dependency omitted from production image

- `Dockerfile` installs server dependencies with `npm ci --omit=dev`.
- The server start command invokes `npx tsx src/index.ts`.
- `server/package.json` originally declared `tsx` only in `devDependencies`.
- Therefore the production image intentionally omitted the executable required to start the server. Depending on npm/npx behavior, startup could fail or attempt an unintended on-demand package download.

**Change made:** moved `tsx` into server runtime dependencies and synchronized `server/package-lock.json`. This makes the runtime executable available after the production-only install.

## Verification gap

The root build script type-checks and builds only the browser app (`tsc --noEmit && vite build`). The server has a separate `typecheck` script, but there was no repository CI workflow to ensure it runs on pushes and pull requests.

**Change made:** added a GitHub Actions workflow that runs the frontend production build and server TypeScript check independently on Node.js 22.

## Areas requiring deeper follow-up

- Authentication and account recovery: verify reset-flow authorization and abuse resistance with integration tests.
- Multiplayer room lifecycle: test duplicate sessions, disconnect/reconnect, cross-map transfers, and save ordering under concurrent events.
- Database/RPC layer: verify every RPC argument and SQL authorization/transaction boundary against the migrations actually applied in production.
- Client/server trust boundary: systematically test movement, combat, inventory, trade, guild, and GM message validation.
- 3D asset loading and performance: validate missing/corrupt asset fallbacks and mobile memory/network behavior.
- SQL migrations: verify clean-database installation and upgrade paths, including optional feature migrations.

## Not yet verified

No local npm install, TypeScript check, Vite build, server startup, database migration, or live multiplayer test was executed during this static review. The new CI workflow must complete successfully before the changes are treated as verified.
