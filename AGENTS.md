# AGENTS.md

## Git Workflow

These rules are mandatory for every development task and session.

- Before starting any task, check the current branch with `git status --short --branch`. Switch to `ci` before making changes.
- Use `ci` as the working branch for all development, including fixes, features and documentation. Agents may create local commits on `ci`. Push to `ci` only when explicitly instructed by the project owner.
- Never commit directly to `main`, merge `ci` into `main`, or push to `main` on your own. The project owner alone promotes changes to `main`.
- Never create or publish release tags on your own. The project owner alone initiates stable releases.

## Project Intent

`shumi` is a self-hosted music player with a web UI.

This project is intentionally **not** a typical library-first media server like Navidrome, Plex, Jellyfin, Airsonic, or Ampache.

The product goal is:

- player-first UX
- folder-first workflow
- optional library features
- remote access through a web interface
- one-command local start for self-hosting

Core idea:

- do not build "a music library app that can also play music"
- build "a music player that can also use library metadata when useful"

## Primary Product Principles

When making product, UX, API, or architecture decisions, prefer these priorities:

1. Queue-centric playback
2. Fast path from current context to playback
3. First-class folder browsing
4. Library metadata as an enrichment layer, not the main navigation model
5. Simple self-hosted deployment

`Folders` are a primary mode, not a fallback.

`Library` is optional and secondary.

`Collections` are user-curated views over tracks.

`Queue` is a core entity and should remain highly visible in the UI.

## Target Use Cases

The system must work well for large, messy personal music folders, including cases where:

- a folder contains tens of thousands of tracks
- many artists appear only once
- tags are inconsistent or incomplete
- the user wants to listen to a folder as-is without reorganizing metadata

Example mindset:

- opening a folder and playing it immediately is a first-class workflow
- a folder full of one-off tracks is valid and should not force artist/album-centric UX

## Supported Interaction Model

Playback should be based on a `play context`.

A play context may be:

- folder
- collection
- search result
- album
- artist
- genre/tag
- manually assembled queue

The playback pipeline should treat these contexts uniformly.

Expected actions for any context:

- play now / replace queue
- play from selected track
- play next
- add to queue
- shuffle context

## Architecture Direction

The project is a web application, not an Electron or native desktop app.

Recommended high-level architecture:

- frontend: Quasar web UI
- backend: Node.js
- database: SQLite for local metadata/state
- transport: HTTP API

Note:

- the current implementation is HTTP-only
- do not assume a WebSocket layer exists unless it is explicitly added
- if realtime updates are needed, describe them as a future architectural choice, not a current subsystem

The backend is the source of truth for:

- configured music folders
- scanned tracks and metadata
- queue state
- playback sessions
- history
- collections
- settings

The frontend is responsible for:

- presenting the UI
- sending playback commands
- playing audio in the browser/client

## Audio Model

Do not design the MVP around OS-level audio output.

This is not a Linux desktop audio player bound to ALSA/Pulse/PipeWire.

The intended model is:

- server indexes music
- server exposes stream endpoints
- client plays audio
- server tracks playback state and queue

For MVP:

- prefer direct streaming of original files
- `mp3` is the primary supported format
- `flac` is best-effort
- `cue` is explicitly deferred

Do not make `ffmpeg` or any other external transcoder a required dependency for the first version.

Transcoding, if ever added, should be optional and pluggable.

## Packaging and Distribution

Target distribution model:

- installable through Docker Compose
- runnable with `docker compose up -d`
- serves the web UI locally, default port `1034`

Use a monorepo if helpful, but ship a single runnable package to end users.

The frontend should be built into static assets and served by the backend in production.

Do not require users to run separate frontend and backend processes in production.

### Public delivery

The canonical repository is `XL1034/shumi` and the image is `ghcr.io/xl1034/shumi`. Keep Compose on the stable `latest` channel by default and preserve the `SHUMI_IMAGE` override. The `ci` branch publishes `dev`, and `main` publishes `edge`. Stable version tags publish a version, `latest` and a GitHub Release. Release candidates publish only their versioned image. Pull requests run verification without publishing.

Keep registry and release credentials out of verification jobs. Publish the exact image archive that passed smoke testing and scanning. Keep a version heading in CHANGELOG.md for each stable tag. See [distribution](docs/distribution/README.md).

## UX Guidance

Prefer layouts where these areas are persistently accessible:

- left navigation for modes
- central current context view
- visible queue panel
- persistent player controls

Avoid turning the app into a metadata browser with playback bolted on.

The user should be able to go from "I found the folder/list I want" to "music is playing" in one or two actions.

## MVP Boundaries

Prioritize:

- login
- music folder configuration
- filesystem tree browsing
- track list for selected folder
- queue management
- playback controls
- stream endpoint
- search
- collections
- recently played/history

Defer:

- mandatory transcoding pipeline
- cue sheet playback
- recommendations
- waveform rendering
- collaborative features
- advanced analytics
- DLNA / CarPlay / Android Auto
- multi-user permission complexity

## Decision Heuristics

When uncertain, choose the option that:

- preserves folder-first usability
- reduces friction between choosing music and hearing music
- keeps queue behavior explicit and predictable
- avoids external runtime dependencies for MVP
- keeps remote/self-hosted access simple

If a feature improves library management but harms player workflow, reject or postpone it.

## Current Implemented Architecture

The independent Android client consumes /api/mobile/v1. Maintain the canonical specification in docs/mobile/openapi.yaml and run node scripts/mobile-contract.mjs. When changing the API or theme catalog, sync the private client explicitly using its documented procedure. Normal builds are independent.

The current codebase already includes these real subsystems and they should be preserved and extended, not re-invented casually:

- backend HTTP API in `apps/server`
- Quasar SPA frontend in `apps/web`
- SQLite-backed library index and app state
- browser-side audio playback with backend stream endpoints
- persisted playback session state
- persisted folder browser state
- collections, favorites, and recent playback history
- runtime theme palettes

Important existing backend responsibilities:

- music roots configuration
- folder tree API
- indexed track metadata
- stream and artwork endpoints
- collections and favorites storage
- recent history storage
- playback session persistence

Important existing frontend responsibilities:

- left navigation rail
- central play-context views
- queue sidebar
- playback bar
- folder, collection, recent, and settings pages
- runtime theme switching
- login page
- search page
- optional lyrics panel in the right column

## Current UI Composition

The UI has already been refactored toward reusable context-driven components.

Prefer extending these shared components instead of duplicating page markup:

- `PlaybackBar`
- `QueueSidebar`
- `TrackListView`
- `ContextTrackPageShell`
- `ContextPageHeader`
- `ContextHero`
- `ContextActionMenu`
- `FolderTreeView`
- `SidebarSelectableList`
- `SettingsCard`
- `SettingsItem`

The intended direction is:

- pages differ mainly by data source and callbacks
- shared context UI should stay structurally consistent across folders, collections, search, and recent where the current component set supports that

If two pages show the same conceptual play-context block, prefer making them use the same component rather than re-creating slightly different markup.

Current concrete page/component shape:

- routing/pages currently include folder/index, collections, search, recent, settings, and placeholder pages
- primary shell composition is currently centered in `MainLayout.vue`
- shell layout is now split into smaller components under `apps/web/src/components/layout`
- shared dialogs live under `apps/web/src/components/dialogs`
- queue item composition lives under `apps/web/src/components/queue`
- admin settings are split into feature cards under `apps/web/src/components/settings/admin`
- settings pages are split into sections under `apps/web/src/components/settings/sections`
- global frontend styles are split into partials under `apps/web/src/css/partials`
- navigation is still composed from shell/layout components plus `FolderTreeView` and `SidebarSelectableList`, not a standalone `NavigationRail` component

## Theme System

The app now supports runtime theme palettes.

Theme rules:

- all palette colors must flow through global CSS variables
- do not hardcode page-specific theme colors in individual pages/components unless unavoidable
- new pages/components should inherit theme behavior automatically from shared variables
- active/hover/focus states must remain readable in both light and dark themes
- avoid gradients for main surfaces unless explicitly reintroduced as a product decision

When adding new UI:

- use existing semantic variables such as panel/background/text/accent variables
- prefer the semantic sizing and spacing tokens defined in `apps/web/src/css/partials/_tokens.scss`
- verify contrast in both a light and a dark palette
- avoid introducing one-off colors that bypass the theme system

## Existing Product Features

These workflows already exist and should be respected when adding new features:

- folder tree browsing with large nested folders
- indexed track metadata from audio files
- browser-streamed playback with persisted player session
- admin user/session/listener management
- queue operations:
  - play now / replace
  - after current
  - queue to end
- hotkey `q` to queue to end in folder view
- collections workflow
- pinned system `Favorites`
- recent history page
- optional lyrics lookup and cached lyrics display
- optional folder top-10 charts with Deezer popularity and personal-history fallback
- persisted last visited page

Current runtime/configuration facts:

- default CLI port is `1034`
- `SHUMI_PORT` overrides the port
- `SHUMI_DATA_DIR` overrides the app data directory
- `SHUMI_MUSIC_ROOTS` provides comma-separated initial music roots
- the server binds to `0.0.0.0` and logs the local URL

Do not regress these behaviors when refactoring.

## Search Direction

Search is a valid play context and should follow the same interaction model as folders and collections.

When implementing or extending search:

- treat search results as a first-class play context
- preserve queue actions and play-from-selection behavior
- reuse shared context UI instead of building a special-case page layout

## Operational Discipline

Be explicit and honest about repository state.

Rules:

- do not claim a commit was created unless it was actually created
- do not claim the worktree is clean unless it was actually checked
- after significant file edits, verify with build/tests where practical
- when reporting status, prefer facts from current git/build output over memory
- keep README and AGENTS aligned with the real repo structure when refactors move or remove major subsystems
- use conventional commit-style prefixes in commit messages, such as `fix:`, `feat:`, `chore:`, `refactor:`, and similar clear intent markers

This project has already had friction around false commit/status reports. Avoid repeating that.
