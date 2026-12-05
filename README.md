# shumi

Self-hosted music player with a web UI.

## Docker Compose

Download the Compose file from the [latest stable release](https://github.com/XL1034/shumi/releases/latest/download/compose.yaml).

```sh
curl -fLO https://github.com/XL1034/shumi/releases/latest/download/compose.yaml
echo 'MUSIC_DIR=/absolute/path/to/music' > .env
docker compose up -d
```

Set `MUSIC_DIR` to your own directory. UID 1000 needs read access to music and traversal access to its directories. Open `http://localhost:1034`, enter the setup token from `docker compose logs shumi`, create your administrator account and open Folders to play a track.

Compose pulls `ghcr.io/xl1034/shumi:latest` by default. To pin 1.1.0, use the Compose file from the [v1.1.0 release](https://github.com/XL1034/shumi/releases/tag/v1.1.0) and add `SHUMI_IMAGE=ghcr.io/xl1034/shumi:1.1.0` to your `.env`. For a local source build, run `docker build -t shumi:local .` and set `SHUMI_IMAGE=shumi:local`. [Source repository](https://github.com/XL1034/shumi) · [Container package](https://github.com/XL1034/shumi/pkgs/container/shumi) · [Distribution and release channels](docs/distribution/README.md)

For backups, run `docker compose stop`, archive the entire shumi-data volume and run `docker compose start`. To upgrade, replace compose.yaml in the same directory, run `docker compose pull` and then `docker compose up -d`. Keep the named volume when recreating the service.

To restore or roll back, stop the service, select the matching compose file and image version and restore the entire cold backup into an empty data volume. Keep the current volume until the restored instance has been checked. Use the same Compose project directory for updates. `docker compose down` preserves named volumes; `down -v` removes them.

The default music bind is read-only. To edit tags, explicitly allow writes on the selected test or music mount and grant UID 1000 write access. For multiple sources mount each at its own container path and add those paths in Settings. For NAS libraries verify the expected filesystem is mounted and contains the expected files before startup or rescan. A disconnected mount can leave a readable empty directory, which the scanner can interpret as an empty library. Recovery from a hung SMB/NFS operation depends on the host.

For remote access terminate HTTPS at a reverse proxy. With Compose and a host-local proxy, publish `127.0.0.1:1034:1034` and forward to that port; keep the server listening on the container interface. Linux amd64 was tested with one CPU and a 768 MiB container limit. Large single-folder responses also consume browser memory. These measurements cover the tested personal-library workloads.

Third-party notices are available at [THIRD-PARTY-NOTICES.txt](apps/web/public/THIRD-PARTY-NOTICES.txt) and at `/THIRD-PARTY-NOTICES.txt` on the running server. Source locations and the written GPLv2 offer are in [THIRD-PARTY-SOURCES.md](THIRD-PARTY-SOURCES.md). The production image runs Google Distroless Node.js 24 on Debian 13 as UID/GID 1000:1000. Bookworm is used only for dependency installation and builds. Review each pinned base independently and rebuild, scan and test before updating its digest.

`shumi` is a player-first app for personal music folders. It is designed around fast playback from the place you are already browsing: folders, collections, search results, recent history, or the queue itself.

It is intentionally not a library-first media server. Folder browsing and queue management are primary workflows; artist, album, and tag metadata are useful enrichment when available.

## Product Direction

- queue-centric playback
- first-class folder browsing for large and messy music directories
- optional library metadata instead of mandatory library organization
- browser-side playback from backend stream endpoints
- simple self-hosted deployment from one runnable package

The target production shape is:

1. build the Quasar frontend into static assets
2. build the Node.js backend
3. serve the web UI and HTTP API from the backend
4. run with `shumi` on port `1034` by default

## Current Features

- login, bootstrap, password changes, and multi-user sessions
- admin user management and active session/listener views
- configurable music roots with rescan controls
- folder tree browsing with indexed track metadata
- queue operations: replace queue, play after current, and queue to end
- browser audio playback through backend `/api/stream/file` endpoints
- persisted playback session and persisted folder browser state
- collections, pinned `Favorites`, and recent playback history
- search as a first-class play context
- runtime theme palettes
- optional lyrics lookup with cached backend integration
- optional folder top-10 charts from Deezer with personal-history fallback

## Monorepo Layout

- `apps/server` - Fastify backend, SQLite state, stream/artwork endpoints, and `shumi` CLI
- `apps/web` - Quasar SPA frontend
- `shared` - shared TypeScript contracts and app constants

Important frontend areas:

- `apps/web/src/layouts/MainLayout.vue` - main shell composition
- `apps/web/src/components/layout` - shell-level pieces such as audio controller, toolbar, search, and sidebar content
- `apps/web/src/components/context` - reusable play-context headers, heroes, action menus, and page shell
- `apps/web/src/components/settings` - settings sections and reusable settings components
- `apps/web/src/css/partials` - global theme, layout, playback, queue, context, settings, and responsive styles

Important backend areas:

- `apps/server/src/index.ts` - server assembly and route registration
- `apps/server/src/cli.ts` - CLI entrypoint
- `apps/server/src/library` - SQLite-backed library index, metadata scanning, defaults, and contracts
- `apps/server/src/server/routes` - HTTP API route groups
- `apps/server/src/server/media.ts` - stream and artwork responses
- `apps/server/src/mobile` - additive mobile context, manifest, media and device-session API

Shumi 1.1.0 ships the server, web player, Docker image and Compose configuration. The mobile API is available on the same server with existing accounts and requires no activation. The Android app is in development and will be released separately; the server release contains no APK.

## Requirements

- Node.js `>=24`
- Yarn workspaces

The backend uses Node's built-in SQLite support through `node:sqlite`.

## Development

Install dependencies:

```bash
yarn install
```

Run backend and frontend together:

```bash
yarn dev
```

Run individual workspaces:

```bash
yarn dev:server
yarn dev:web
```

Build and checks:

```bash
yarn build
yarn lint
yarn typecheck
```

Run the built server locally:

```bash
yarn start
```

On a new installation, find the one-time setup token in the server console. Restarting before setup generates a new token. After the first administrator is created, ordinary sign-in requires only the username and password. Treat access to the console and container logs as administrative access.

The CLI listens on port `1034` and binds the server to `0.0.0.0` by default.

## Configuration

Environment variables:

- `SHUMI_PORT` - override the default port `1034`
- `SHUMI_HOST` - override the bind address; use `127.0.0.1` behind a local reverse proxy
- `SHUMI_DATA_DIR` - override the app data directory; default is `~/.local/share/shumi`
- `SHUMI_MUSIC_ROOTS` - comma-separated initial music root paths
- `SHUMI_MEDIA_CACHE_BYTES` - mobile streaming snapshot cache limit in bytes (default 512 MiB); immutable files use the system temporary directory and are evicted when no stream uses them

Music roots can also be managed from the web UI. Optional lyrics lookup sends track metadata to LRCLIB; external folder charts query Deezer. Local browsing and playback work without these services.

## Audio Model

For the MVP, `shumi` streams original files directly to the browser. `mp3` is the primary supported format, `flac` is best-effort, and cue sheet playback is deferred.

There is no required `ffmpeg` or transcoder dependency. If transcoding is added later, it should remain optional and pluggable.

## Architecture Notes

- The current implementation is HTTP-only.
- The backend is the source of truth for users, music roots, indexed tracks, queue/session state, collections, history, lyrics cache, and settings.
- The frontend presents the app, sends playback commands, and plays audio in the browser.
- Production should not require separate frontend and backend processes.

## License

Original Shumi Server, Web and shared code is distributed under the [MIT License](LICENSE). Third-party software, fonts, icons, visualizers and demo audio retain their respective licenses. See [notices](apps/web/public/THIRD-PARTY-NOTICES.txt), [corresponding sources](THIRD-PARTY-SOURCES.md), [brand asset notes](assets/brand/shumi/LICENSE-NOTES.md) and [demo attribution](assets/demo/LICENSE.md). The MIT grant covers project code; branding and artwork are separate assets.
