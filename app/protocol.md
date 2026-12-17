# beads-ui WebSocket Protocol (v2.0.0)

Note (2025-10-26)

- The server no longer implements legacy read RPCs `list-issues` and
  `epic-status`. Clients must use the push-only protocol described in
  `docs/protocol/issues-push-v2.md` (subscribe-list with per-subscription events
  snapshot/upsert/delete). The shapes below are retained for historical
  reference of v1.

This document defines the JSON messages exchanged between the browser client and
the local server.

- Transport: single WebSocket connection
- Encoding: JSON text frames
- Correlation: all request/response pairs share the same `id`

## Envelope Shapes

- RequestEnvelope: `{ id: string, type: string, payload?: any }`
- ReplyEnvelope:
  `{ id: string, ok: boolean, type: string, payload?: any, error?: { code: string, message: string, details?: any } }`

Server may send unsolicited events (e.g., subscription
`snapshot`/`upsert`/`delete`) using the ReplyEnvelope shape with `ok: true` and
a generated `id`.

## Message Types

- Removed in v2: `list-issues` (use subscriptions + push stores)
- `update-status` payload:
  `{ id: string, status: 'open'|'in_progress'|'blocked'|'deferred'|'closed' }`
  (bd's `pinned` and `hooked` statuses are machine-managed and rejected here)
- `move-issue` payload:
  `{ id: string, status: 'open'|'in_progress'|'blocked'|'deferred'|'closed', add_labels: string[], remove_labels: string[] }`.
  Reply payload is `{ id: string }`.
- `edit-text` payload:
  `{ id: string, field: 'title'|'description'|'acceptance'|'notes'|'design', value: string }`
- `update-priority` payload: `{ id: string, priority: 0|1|2|3|4 }`
- `create-issue` payload:
  `{ title: string, type?: 'bug'|'feature'|'task'|'epic'|'chore', priority?: 0|1|2|3|4, description?: string, status?: string, labels?: string[], parent?: string }`.
  Reply payload is `{ created: true, id: string, warning: string }`; `warning`
  is empty unless the issue was created but its status could not be set.
- `list-ready` payload: `{}`
- Removed in v2: `subscribe-updates` and the `issues-changed` event. All list
  and detail updates flow via per-subscription push envelopes
  (`snapshot`/`upsert`/`delete`).
- `dep-add` payload: `{ a: string, b: string, view_id?: string }` where `a`
  depends on `b` (i.e., `a` is blocked by `b`). Reply payload is the updated
  issue for `view_id` (or `a` when omitted).
- `dep-remove` payload: `{ a: string, b: string, view_id?: string }` removing
  the `a` depends on `b` link. Reply payload is the updated issue for `view_id`
  (or `a`).

## Mapping to `bd` CLI

- Removed in v2: `list-issues` → use subscriptions and push
  (`docs/protocol/issues-push-v2.md`)
- `update-status` → `bd update <id> --status <status>`
- `move-issue` →
  `bd update <id> --status <status> --defer "" --add-label <l> --remove-label <l>`
- `edit-text` → `bd update <id> --title <t>` or `--description <d>` or
  `--acceptance-criteria <a>` or `--notes <n>` or `--design <z>`
- `update-priority` → `bd update <id> --priority <n>`
- `create-issue` →
  `bd create --title=<title> -t <type> -p <prio> -d <desc> -l <labels> --parent <id> --no-inherit-labels --silent`
- `list-ready` → `bd ready --json`

## Errors

Errors follow the shape `{ code, message, details? }`. Common codes:

- `bad_request` – malformed payload or unknown type
- `not_found` – entity not found (e.g., issue id)
- `bd_error` – underlying `bd` command failed
