<h1 align="center">
  Beads UI
</h1>
<p align="center">
  <b>Local UI for the <code>bd</code> CLI – <a href="https://github.com/steveyegge/beads">Beads</a></b><br>
  Collaborate on issues with your coding agent.
</p>
<div align="center">
  <a href="https://www.npmjs.com/package/beads-ui"><img src="https://img.shields.io/npm/v/beads-ui.svg" alt="npm Version"></a>
  <a href="https://semver.org"><img src="https://img.shields.io/:semver-%E2%9C%93-blue.svg" alt="SemVer"></a>
  <a href="https://github.com/mantoni/beads-ui/actions/worflows/ci.yml"><img src="https://github.com/mantoni/eslint_d.js/actions/workflows/ci.yml/badge.svg" alt="Build Status"></a>
  <a href="https://opensource.org/licenses/MIT"><img src="https://img.shields.io/npm/l/eslint_d.svg" alt="MIT License"></a>
  <br>
  <br>
</div>

## Features

- ✨ **Zero setup** – just run `bdui start`
- 📺 **Live updates** – Monitors the beads database for changes
- 🙋 **For you view** – Everything that waits for a person
- 🔎 **Issues view** – Filter and search issues, edit inline
- ⛰️ **Epics view** – Show progress per epic, expand rows, edit inline
- 🏂 **Board view** – Columns you can show, hide and order
- ⌨️ **Keyboard navigation** – Navigate and edit without touching the mouse
- 🔀 **Multi-workspace** – Switch between projects via dropdown, auto-registers
  workspaces

## Setup

```sh
npm i beads-ui -g
# In your project directory:
bdui start --open
```

See `bdui --help` for options.

## Screenshots

**Issues**

![Issues view](https://github.com/mantoni/beads-ui/raw/main/media/bdui-issues.png)

**Epics**

![Epics view](https://github.com/mantoni/beads-ui/raw/main/media/bdui-epics.png)

**Board**

![Board view](https://github.com/mantoni/beads-ui/raw/main/media/bdui-board.png)

## Environment variables

- `BD_BIN`: path to the `bd` binary.
- `BDUI_ALLOWED_HOSTS`: domain names under which a reverse proxy serves the UI,
  separated by commas. All other names are then refused.
- `BDUI_ATTACHMENTS_DIR`: folder with images for issues. Defaults to a folder
  named `attachments` next to the workspace. Show an image with
  `![name](/attachments/path/in/that/folder.png)`.
- `BDUI_RUNTIME_DIR`: override runtime directory for PID/logs. Defaults to
  `$XDG_RUNTIME_DIR/beads-ui` or the system temp dir.
- `BDUI_SYNC_CONFIG`: settings of `bdui sync`. Defaults to
  `~/.config/bdui/sync.json`.
- `BDUI_WORKSPACES`: the only workspaces that the server opens, separated by
  colons.
- `HOST`: overrides the bind address (default `127.0.0.1`).
- `PORT`: overrides the listen port (default `3000`).

These can also be set via CLI options: `bdui start --host 0.0.0.0 --port 8080`

## Images

Paste or drop an image into a description, or use "Add image". Agents can use
the command line, in the folder of the workspace:

```sh
bdui attach <issue> screenshot.png          # into the notes
bdui attach <issue> mockup.png --to description
bdui import-asana <task id or URL>          # needs ASANA_ACCESS_TOKEN
```

Videos and `.zip` traces that `bdui attach` adds are deleted after 30 days by
`bdui sync`.

## Sync with a server

`bdui sync` exchanges the databases and images of two computers through a bare
git repository, and `bdui sync --loop` keeps doing that. Agents keep writing to
the database on their own computer. When both sides change the same field, the
value from the server is kept and the other one becomes a comment. Notes from
both sides are joined.

The addresses and workspaces are in the file of `BDUI_SYNC_CONFIG`. See
[`server/sync/config.js`](server/sync/config.js) for its fields, and
[`Dockerfile`](Dockerfile) to run the UI in a container. There is no login, so
only serve it on a network you trust.

## Platform notes

- macOS/Linux are fully supported. On Windows, the CLI uses `cmd /c start` to
  open URLs and relies on Node’s `process.kill` semantics for stopping the
  daemon.

## Developer Workflow

- 🔨 Clone the repo and run `npm install`.
- 🚀 Start the dev server with `npm start`.
- 🔗 Alternatively, use `npm link` to link the package globally and run
  `bdui start` from any project.

## Debug Logging

- The codebase uses the `debug` package with namespaces like `beads-ui:*`.
- Enable logs in the browser by running in DevTools:
  - `localStorage.debug = 'beads-ui:*'` then reload the page
- Enable logs for Node/CLI (server, build scripts) by setting `DEBUG`:
  - `DEBUG=beads-ui:* bdui start`
  - `DEBUG=beads-ui:* node scripts/build-frontend.js`

## License

MIT
