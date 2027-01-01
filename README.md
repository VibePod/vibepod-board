# vibepod-board

Planning board for organizing projects, refining tasks, marking ready work onto a Kanban board, and storing detailed notes or execution plans. The same state is exposed through the browser UI, REST API, and an MCP Streamable HTTP endpoint for Claude Code, Codex, and other MCP clients.

## Stack

- **Backend** (`backend/`): Python 3.12, [FastAPI](https://fastapi.tiangolo.com/) for the REST API, [FastMCP](https://gofastmcp.com/) for the MCP endpoint, [SQLModel](https://sqlmodel.tiangolo.com/) on SQLAlchemy 2 with psycopg 3 for PostgreSQL, and [Alembic](https://alembic.sqlalchemy.org/) for migrations. Managed with [uv](https://docs.astral.sh/uv/).
- **Client** (`src/client/`): React 18, Mantine 8, built with Vite and served by the backend.
- **Storage**: PostgreSQL 16.

The OpenAPI schema is served at `/openapi.json`, with interactive docs at `/docs` (Swagger UI) and `/redoc`. The **Authorize** button in Swagger UI takes a project token and sends it as `Authorization: Bearer <token>` on "Try it out".

The MCP tools are documented at `/mcp-docs`: a searchable page with every tool's description, parameters and schemas, generated from the running server. The same catalog is served as JSON at `GET /api/mcp-tools`. Both need no login, like `/docs`.

## Run with Docker

```bash
docker compose up --build
```

Open `http://localhost:3000` on the host running Docker, or `http://<machine-ip>:3000` from another machine on the same network.

State is stored in PostgreSQL in the `vibepod-board-postgres-data` Docker volume. Compose starts both the board service and a `postgres:16-alpine` service.

Set admin credentials before starting the board:

```bash
ADMIN_USERNAME=admin
ADMIN_PASSWORD=change-me
docker compose up --build
```

Admins sign in through the browser UI and can create project-scoped API/MCP tokens from **API Tokens**, each with its own [permissions](#token-permissions). Under **Users** the admin creates accounts for other people and assigns them projects; see [Users](#users).

The backend applies database migrations on startup. Set `ALEMBIC_AUTO_UPGRADE=false` to run them yourself with `uv run alembic upgrade head` from `backend/`. A database created by the earlier TypeScript server is adopted in place: it is brought up to the baseline revision and stamped, without recreating any data.

The container joins the shared VibePod Docker network named `vibepod-network` by default. See [docs/integration-guide.md](docs/integration-guide.md) for MCP and VibePod container wiring.

## GitHub Issue Sync

Tasks can be linked to a GitHub issue. The link, the issue state (open/closed) and the last sync time are stored on the task and shown as a badge that opens the issue in a new tab.

- **Link by hand:** paste the issue URL into **GitHub Issue URL** in the task dialog (empty unlinks), or send `githubIssueUrl` with `POST /api/ideas`/`PATCH /api/ideas/:id` or the `update_idea` MCP tool.
- **Push / Pull buttons** in the task view (also `POST /api/ideas/:id/github/push|pull`, MCP `push_github_issue`/`pull_github_issue`):
  - Push creates the issue for an unlinked task, otherwise updates its title, body and labels. It refuses (`409`) when the issue changed on GitHub since the last sync — pull first. It never opens or closes the issue.
  - Pull refreshes title, labels and state. The issue body only fills empty task details, so local refinement is kept. Task status and board column never change.
- **Agent import:** the `upsert_github_issue` MCP tool creates a task for an issue the agent fetched, or refreshes the task already linked to that repository and number. One issue links to at most one task per project.

Push and Pull need a token on the server:

```bash
GITHUB_TOKEN=ghp_xxx            # fine-grained token with Issues read/write, Pull requests
                                # read/write and Contents read
GITHUB_REPOSITORY=owner/repo    # optional default; a task's GitHub remote URL wins
```

## Pull Requests

A card in **PR ready** can open its pull request on GitHub, or link one opened by hand. The PR's number, state (open/closed/merged) and other details are stored on the card and shown as a badge that opens the PR in a new tab.

- **Open PR** in the task view (also `GET`/`POST /api/board/:id/pull-request`, MCP `open_pull_request`): a dialog prefilled from the card's suggested pull request — the title and description the agent wrote when it handed the task over — with the repository's default branch as the base (or, for stacked work, the branch of a dependency's open PR), plus a draft toggle. Without a suggestion the title is the task title and the body the task summary. `Closes #<n>` is appended when the linked issue is in the same repository and the body does not close it yet. The PR is created with the card's branch as head; the branch must already be on GitHub (the board never pushes), and a PR that already exists for that branch is linked instead of failing.
- **Suggested pull request**: `hand_over_task` takes optional `prTitle` and `prBody` (markdown), stored on the card as `suggestedPrTitle`/`suggestedPrBody` with who suggested them and when. A later hand-over with either field replaces the suggestion, so it follows the head of the branch on rework. The task view shows it in a **Pull request** section with edit and preview, and `PATCH /api/board/:id` / `update_board_card` take `prTitle` and `prBody` (an empty string clears). The earlier `suggestedPrTitle` and `suggestedPrBody` names are also accepted.
- **Link PR** takes a `https://github.com/owner/repo/pull/123` URL for PRs opened by hand (also `POST /api/board/:id/pull-request/link`, MCP `link_pull_request`); an empty URL unlinks.
- History records when a PR was opened or linked and by whom. Keeping the stored PR state in sync afterwards is a follow-up.

Opening and reading pull requests uses the same `GITHUB_TOKEN` as issue sync (see above).

## API

- `GET /api/health`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `GET /api/projects` (`?archived=true`, `?includeArchived=true`)
- `POST /api/projects`
- `PATCH /api/projects/:id`
- `DELETE /api/projects/:id`
- `POST /api/projects/:id/archive`
- `POST /api/projects/:id/restore`
- `PATCH /api/projects/:id/settings`
- `PUT /api/projects/:id/workflow`
- `GET /api/projects/:id/export`
- `POST /api/projects/import`
- `GET /api/ideas`
- `POST /api/ideas`
- `POST /api/ideas/batch`
- `GET /api/ideas/:id`
- `PATCH /api/ideas/:id`
- `DELETE /api/ideas/:id`
- `POST /api/ideas/:id/ready`
- `POST /api/ideas/:id/dependencies`
- `PUT /api/ideas/:id/dependencies`
- `DELETE /api/ideas/:id/dependencies/:dependsOnId`
- `GET /api/work-order`
- `POST /api/ideas/:id/github/push`
- `POST /api/ideas/:id/github/pull`
- `GET /api/github`
- `GET /api/board`
- `POST /api/board/batch`
- `GET /api/board/:id`
- `PATCH /api/board/:id`
- `GET /api/board/archived`
- `POST /api/board/archive-done`
- `POST /api/board/:id/archive`
- `POST /api/board/:id/unarchive`
- `POST /api/board/:id/readiness`
- `POST /api/board/claim`
- `POST /api/board/:id/renew`
- `POST /api/board/:id/handover`
- `POST /api/board/:id/release`
- `GET /api/ideas/:id/history`
- `GET /api/workers`
- `POST /api/workers`
- `GET /api/workers/:id`
- `POST /api/workers/:id/heartbeat`
- `POST /api/workers/:id/sign-off`
- `POST /api/workers/:id/stop`
- `DELETE /api/workers/:id`
- `POST /api/workers/remove-offline`
- `POST /api/board/:id/cancel`
- `POST /api/board/:id/answer`
- `GET /api/board/:id/reviews`
- `POST /api/board/:id/review`
- `POST /api/board/:id/review/renew`
- `POST /api/board/:id/reviews/:reviewId/cancel`
- `POST /api/board/:id/rework`
- `GET /api/projects/:id/automation`
- `POST /api/projects/:id/automation/pause`
- `POST /api/projects/:id/automation/resume`
- `POST /api/ideas/:id/runs`
- `GET /api/ideas/:id/runs`
- `POST /api/ideas/:id/readiness`
- `GET /api/ideas/:id/readiness`
- `GET /api/readiness`
- `GET /api/activity`
- `GET /api/documents`
- `POST /api/documents`
- `PATCH /api/documents/:id`
- `GET /api/plan`
- `GET /api/plan/period`
- `GET /api/plan/tasks/:task`
- `PATCH /api/plan/settings`
- `POST /api/plan/tasks`
- `POST /api/plan/moves`
- `POST /api/plan/states`
- `GET /api/tokens`
- `POST /api/tokens`
- `PATCH /api/tokens/:id`
- `POST /api/tokens/:id/revoke`
- `GET /api/permission-areas`
- `GET /api/oauth/requests/:id`
- `POST /api/oauth/requests/:id/approve`
- `POST /api/oauth/requests/:id/deny`
- `GET /api/mcp-info`
- `GET /api/mcp-tools`

`GET /api/ideas`, `GET /api/board`, `GET /api/board/archived`, `GET /api/documents`, and `GET /api/work-order` accept `projectId` query params for project-scoped reads.

Browser access uses a session cookie: the admin's reaches everything, a [user](#users)'s the assigned projects. Project-scoped API clients use `Authorization: Bearer <token>`.

## Token Permissions

A token is mapped to projects and has a permission level in each of six areas. A token that covers several projects can have the same levels in all of them, or levels of its own in each. A level is `none`, `read` or `write`; `write` includes `read`.

| Area | `read` | `write` |
| --- | --- | --- |
| `tasks` | List and read tasks, their dependencies, readiness scores, history and the work order, and the [plan](#personal-plan) of the token's owner | Create, edit and delete tasks, set dependencies and readiness scores, mark a task ready, plan tasks |
| `board` | List and read board cards, including archived ones | Move, edit, archive and unarchive cards, start and finish tasks in the plan, answer a worker's question, request rework, approve a review |
| `documents` | List plans and notes | Create and edit them |
| `github` | The sync status and a card's suggested pull request | Push and pull issues, open and link pull requests |
| `automation` | Workers, run reports, reviews, and whether automation is paused | Register, stop and remove workers; claim, renew, hand over and release tasks; cancel a run; add run reports; submit and cancel reviews |
| `project` | (not offered) | Change project settings, pause and resume automation, archive, restore and delete the project |

Choose the levels when you create a token under **API Tokens** or approve an [OAuth sign-in](#oauth-sign-in). With two or more projects, **Set permissions for each project** gives every project its own table. **Edit access** on a token changes its projects and their permissions later.

Over the API, `POST /api/tokens`, `PATCH /api/tokens/:id` and `POST /api/oauth/requests/:id/approve` take `permissions`, one set for every project, and `projectPermissions`, a set for single projects by project id, which wins there:

```json
{
  "name": "Planner",
  "projectIds": ["<app>", "<api>"],
  "permissions": { "tasks": "read", "documents": "read" },
  "projectPermissions": { "<api>": { "tasks": "write", "documents": "write", "board": "read" } }
}
```

An area that is not named gets `none`. A project that neither field covers gets `write` in every area, and tokens created before permissions existed keep that full access. On `PATCH`, `projectIds` replaces the token's projects: a project that stays keeps its permissions unless new ones are given. A token lists its permissions per project, as `permissions` on each entry of `projects`. A worker run by `vp board work` needs `automation: write` and `tasks: read`.

Every request runs with the projects whose permissions cover it:

- A list such as `GET /api/ideas` leaves out the projects that do not allow it.
- Naming such a project, or a task or card in it, is answered with `403` and a message such as `This token has no write access to Tasks in project: <id>`.
- When no project allows the request at all, the answer is `403` with `This token has no write access to Tasks`.
- New work without a `projectId` lands in the first project the token may write to.

Over MCP, `tools/list` returns the tools at least one project allows, and a call is refused with the same messages. The `vibepod-board://state` resource shows the projects with `read` on tasks, board and documents. Listing the token's projects needs no permission.

`GET /api/permission-areas` returns the areas with their levels and the MCP tools each level unlocks. The policy itself, with every tool and route, is `backend/vibepod_board/permissions.py`. The admin session is not restricted, and admin-only routes stay admin-only.

## Users

The admin is the one account from `ADMIN_USERNAME` and `ADMIN_PASSWORD`. Under **Users** the admin creates further accounts and assigns each the projects it may work in.

- A user signs in on the same page as the admin and has full access in the assigned projects: tasks, the board, notes, GitHub sync, workers and automation.
- A user connects their own agents: under **API Tokens** they create tokens for their projects, and they can approve an [OAuth sign-in](#oauth-sign-in) for them. Such a token belongs to the user. It never reaches a project the user does not have: taking a project from a user takes it from their tokens too, deactivating the user stops their tokens until the user is activated again, and deleting the user deletes them. A password reset leaves tokens alone. The admin sees every token with the user it belongs to.
- Creating, importing, editing, archiving, exporting and deleting projects, and managing users, stay with the admin.
- The board generates a temporary password when a user is created and shows it once. After signing in with it, the user must set a password of their own (12 to 128 characters) before anything else works. A user can change the password again at any time under **Change Password**.
- **Reset Password** replaces a user's password with a new temporary one and signs them out. **Deactivate** signs them out and blocks sign-in until the user is activated again. **Delete** removes the account; tasks and comments the user wrote stay.
- The user list shows each user's last sign-in and whether they still have the temporary password.

A browser stays signed in until it signs out, or until it has not been used for 30 days; `LOGIN_DAYS` changes that. Restarting or updating the board signs nobody out. Changing `ADMIN_USERNAME` or `ADMIN_PASSWORD` ends the admin's sessions.

| Route | Who | Does |
|---|---|---|
| `POST /api/auth/login` | anybody | Signs in the admin or a user; answers `role` and `mustChangePassword` |
| `POST /api/auth/password` | user | `currentPassword`, `newPassword` |
| `GET /api/users` | admin | Users with `projectIds`, `active`, `mustChangePassword`, `lastLoginAt` |
| `POST /api/users` | admin | `username`, `projectIds`; answers the user and `temporaryPassword` |
| `PATCH /api/users/{id}` | admin | `projectIds` and/or `active` |
| `POST /api/users/{id}/reset-password` | admin | Answers a new `temporaryPassword` |
| `DELETE /api/users/{id}` | admin | Deletes the user |
| `GET`, `POST /api/tokens`, `PATCH /api/tokens/{id}`, `POST /api/tokens/{id}/revoke` | admin, user | The admin's cover every token; a user's only their own (`404` for others, `403` for a project they lack) |

## Project Import and Export

Admins can download a project's data with **Export** on its project card and
upload a project bundle with **Import Project** on the Projects screen. Bundles
include the project, tasks and dependencies, board cards, readiness history,
and documents. API tokens and global activity history are not copied, and neither is
automation state: claims, failed attempts, blocks and the task history stay on the board they
happened on, so imported cards start unclaimed and unblocked.

Imports match projects by their 1–3 letter project key. A new key creates a new
project. An existing key requires explicit confirmation and replaces that
project's current data in one transaction. Replacement retains the destination
project's internal ID, so its API-token assignments remain intact. Project
bundle uploads are limited to 10 MiB.

## MCP

Endpoint: `POST /mcp`

MCP requires:

```text
Authorization: Bearer <project-token>
```

A client sees and can call only the tools its token's [permissions](#token-permissions) cover.

Browse the tools with their parameters, schemas and the permission each one needs at `/mcp-docs` (as JSON: `GET /api/mcp-tools`).

### OAuth sign-in

An MCP client that supports OAuth needs only the URL, no token in its configuration. Tested with Pi 1.5:

```json
{ "mcpServers": { "board": { "url": "http://localhost:3000/mcp" } } }
```

On the first connection the client opens the board in your browser. Sign in as the admin or as a [user](#users), tick the projects the client may use (a user is offered their own), choose its [permissions](#token-permissions), for all projects at once or for each one, and approve. The client receives a token for exactly those projects and permissions. It is listed under **API Tokens** as `<client name> (OAuth)` and stays valid until you revoke it there; no refresh tokens are issued. Tokens pasted into a client's configuration keep working as before.

OAuth clients only send credentials to an authorization server over HTTPS or on a loopback address. `PUBLIC_URL` is the URL browsers and clients use for the board. It defaults to `http://localhost:<PORT>` and must be an `https://` URL, or `http://` on `localhost`, `127.0.0.1` or `[::1]`; the board refuses to start otherwise. A client that reaches the board under another name, such as `http://vibepod-board:3000` inside the VibePod network, cannot sign in this way and uses a pasted token.

Clients register themselves. A client may only send the browser back to the local machine, or to an address listed in `OAUTH_REDIRECT_URIS` (see [Claude on the web](#claude-on-the-web)). The decision goes through `GET /api/oauth/requests/:id` and `POST /api/oauth/requests/:id/approve` or `/deny`, which need the session of the admin or of a user; a token approved by a user belongs to that user.

#### Claude on the web

Claude's hosted apps (claude.ai, Desktop, mobile) connect from Anthropic's servers and send the browser back to `https://claude.ai/api/mcp/auth_callback`. The board has to be reachable from the internet over HTTPS, with `PUBLIC_URL` set to that address, and has to be told to accept the callback:

```bash
PUBLIC_URL=https://board.example.com
OAUTH_REDIRECT_URIS=https://claude.ai/api/mcp/auth_callback
```

`OAUTH_REDIRECT_URIS` takes a comma-separated list of complete `https://` addresses. Each is matched as a whole; anything else a client asks for is still refused. It is empty by default, because anyone who can reach the board can register a client: with an address listed, a sign-in can end there once the admin has signed in and approved it on the consent page, which shows the client's name and the address.

In Claude, add a custom connector with the board's MCP URL, `https://board.example.com/mcp`, and choose:

- **Authentication**: Sign in now
- **OAuth client**: Register automatically. The board has no pre-registered clients, so leave the client ID and secret empty
- **Request headers**: none

Without OAuth, a pasted token works as well: choose **No sign-in** and add the request header `Authorization` with the value `Bearer <token>`.

#### Pi

Run these in the project folder. `--local` writes `.pi/mcp.json` there, so the board is configured for this project only; the file holds no token.

```bash
pi mcp add vibepod-board --local --url http://localhost:3000/mcp --oauth-callback-port 8765
pi                           # choose "Trust" so Pi reads the project's MCP file, then quit
pi mcp login vibepod-board   # sign in, tick the projects, approve
pi mcp list                  # shows vibepod-board as connected
```

#### Pi in a VibePod container

Inside the container the board is `vibepod-board:3000`, a name OAuth sign-in does not accept. Two forwards make the board reachable as `localhost:3000` in the container and let your browser reach Pi's callback port. Add two files to the project (VibePod 0.21 or newer):

`.vibepod/overlay/pi/Dockerfile`

```dockerfile
RUN apt-get update && apt-get install -y --no-install-recommends socat \
    && rm -rf /var/lib/apt/lists/*
```

`.vibepod/config.yaml`

```yaml
version: 1
agents:
  pi:
    ports:
      - "127.0.0.1:8765:8766"
    init:
      - "socat TCP-LISTEN:3000,bind=127.0.0.1,fork,reuseaddr TCP:vibepod-board:3000 &"
      - "socat TCP-LISTEN:8766,fork,reuseaddr TCP:127.0.0.1:8765 &"
```

Then run the same commands through `vp` and open the sign-in address Pi prints in the browser on the host:

```bash
vp run pi -- mcp add vibepod-board --local --url http://localhost:3000/mcp --oauth-callback-port 8765
vp run pi                             # choose "Trust", then quit
vp run pi -- mcp login vibepod-board
```

Tools:

- `list_projects`
- `create_project`
- `archive_project`
- `restore_project`
- `delete_project`
- `list_ideas`
- `get_idea`
- `get_board_card`
- `create_idea`
- `update_idea`
- `update_ideas`
- `delete_idea`
- `mark_idea_ready`
- `add_idea_dependency`
- `remove_idea_dependency`
- `set_idea_dependencies`
- `list_work_order`
- `list_board`
- `move_board_card`
- `update_board_card`
- `update_board_cards`
- `archive_board_card`
- `unarchive_board_card`
- `list_archived_cards`
- `set_card_readiness`
- `set_idea_readiness`
- `claim_next_task`
- `renew_task_claim`
- `hand_over_task`
- `release_task`
- `list_task_history`
- `list_workers`
- `register_worker`
- `worker_heartbeat`
- `sign_off_worker`
- `stop_worker`
- `remove_worker`
- `remove_offline_workers`
- `cancel_task_run`
- `pause_automation`
- `resume_automation`
- `add_run_report`
- `list_run_reports`
- `answer_task_question`
- `request_task_rework`
- `submit_review`
- `renew_task_review`
- `list_task_reviews`
- `cancel_task_review`
- `update_project_settings`
- `list_idea_readiness`
- `list_readiness`
- `push_github_issue`
- `pull_github_issue`
- `upsert_github_issue`
- `create_document`
- `update_document`
- `list_documents`

Resource:

- `vibepod-board://state`

### References

Every identifier argument accepts, in this order:

1. the record's id;
2. a task key such as `VP-236`, or a project key such as `VP` (case-insensitive);
3. a bare task number such as `236`, when exactly one project is in scope.

A project also resolves by its exact title. `dependsOn` arguments resolve the
same way. A reference that matches nothing returns `404`; one that matches more
than one project returns `400` and names the candidates. A task or card outside
the caller's projects is reported as not found rather than forbidden, so scope
cannot be probed by comparing the two answers; naming a project outside them is
refused (`403`).

### Views

Reads and writes accept `view`, one of:

- `ref` — `id`, `key` and `updatedAt`;
- `compact` — identity, state and relationships, with dependencies named by key
  and `detailsLength` / `acceptanceCriteriaCount` in place of the free text;
- `full` — the whole record.

MCP lists default to `compact` and MCP writes echo `compact`; single reads
default to `full`. REST defaults to `full` everywhere, so the browser is
unaffected, and accepts `?view=compact` on `GET /api/ideas`, `GET /api/ideas/:id`,
`GET /api/board/:id`, `GET /api/documents` and the batch endpoints. Full records
also carry the task's `key`.

### Filters and paging

`list_ideas`, `list_board` and `list_documents` filter by project, by
`status` / `column` / `kind`, by `assignee` / `unassigned`, and by
`updatedSince` (exclusive ISO timestamp).
`list_ideas` (REST: `GET /api/ideas`) accepts `limit` and `cursor` and returns
`nextCursor` when more rows remain; paging is keyset over `(updatedAt, id)`. The
MCP tool caps at 200 records by default, REST is unlimited unless a limit is
given. `GET /api/readiness` (MCP: `list_readiness`) returns the latest score per
task for a project or for named `tasks`, or the full history with
`latestOnly=false`.

### Assignees

Tasks and board cards carry an `assignee`: free text naming whoever holds the
work, by convention an agent naming itself, such as
`Claude::Subagent101::Worktree12`. No format is enforced, and an empty string
releases the task.

- Write it with `POST /api/ideas`, `PATCH /api/ideas/:id`, `PATCH /api/board/:id`
  or the `create_idea`, `update_idea` and `update_board_card` MCP tools.
- The task owns the holder and its card mirrors it. A claim made on the card
  writes through to the task, so a later task edit cannot sync it away.
- Filter with `assignee` (exact match, repeat or comma-separate for several) and
  `unassigned`. Given together they widen rather than narrow: the result is work
  held by one of those holders *or* held by nobody, which is the question an
  agent looking for something to pick up asks.
- To claim without racing another agent, read the task and write `assignee`
  with the `expectedUpdatedAt` you read; a competing claim is then refused
  rather than overwritten.
- The web UI carries the holder as a badge on both the task list card and the
  board card, and an **Assignee** filter above the task list and on the board
  narrows either view to one holder or to unclaimed work. The filter offers only
  the holders present in the project, and one choice serves both views.

### Batch writes

`update_ideas` and `update_board_cards` (REST: `POST /api/ideas/batch`,
`POST /api/board/batch`) apply up to 50 writes in one transaction. A batch is
all-or-nothing: the first failing item rolls the whole batch back and names its
position and reference. One activity row is written per batch.

### Concurrency

Task and card writes accept `expectedUpdatedAt`. When set, the write is refused
if the record changed since that timestamp, and the error names the current one
so a caller can retry in one step (REST: `409`). Readiness writes deliberately
do not move `updatedAt`, because the staleness badge compares content time
against evaluation time; dependency writes do.

## Automated Runners

An automated runner, such as `vp board work` from vibepod-cli, takes planned work off the board
by *claiming* it. Claims are available over REST and MCP, limited to the caller's projects.

- **Claim** with `POST /api/board/claim` (`claim_next_task`), naming the project and the
  `assignee` that claims. The board picks the first task in the work order whose card is in
  **Planned** and that nobody holds, that is not blocked, and whose dependencies are done, and
  moves its card to **In Progress** in the same step. The claimed-by value is the task's
  assignee, so the card shows who took it, and `claimedAt` says since when. Narrow the choice
  with `labels` (the task must carry all of them, case-insensitive) or `minReadiness` (its
  latest readiness score must be at least this), pass over tasks named in `exclude`, or
  name one `task`. When nothing can be claimed the answer is
  `{"claimed": false, "reason": ...}`. Claims in one project are
  serialised, so two runners claiming at the same time never get the same task.
- **Lease.** A claim expires at `claimExpiresAt`, `leaseSeconds` after it was taken or last
  renewed (`POST /api/board/:id/renew`, `renew_task_claim`). An expired claim puts the task
  back in Planned and counts a failed attempt. Renewing does not change `updatedAt`.
- **Hand over** with `POST /api/board/:id/handover` (`hand_over_task`): the card moves to
  **Review** with its `branchName`, the claim ends and the failed attempts are cleared.
  `prTitle` and `prBody` suggest the pull request for the work (see Pull Requests).
  Agents should supply both: a short title and a few markdown lines explaining what
  changed and why, notable decisions, and how it was tested. Describe the resulting
  change rather than repeating the specification or listing the steps of the run.
- **Release** with `POST /api/board/:id/release` (`release_task`) and a `note`, by `outcome`:
  `failed` (the default) returns the task to Planned and counts an attempt; `blocked` blocks
  it with the note as its reason; `released` returns it without counting anything.
- **Blocked tasks.** The attempt that reaches the limit blocks the task instead of returning
  it. A blocked card stays in **Planned** with its reason shown on the card and is skipped by
  claims. Putting it in Planned again by hand — **Unblock** on the card, or any column write of
  `planned` — unblocks it and resets the attempt count.
- **Holders.** Renew, hand over and release name the `assignee` that holds the claim; anyone
  else is refused (`409`). Moving a claimed card by hand, or naming another assignee, ends the
  claim.
- **History.** Every claim, hand-over, failed attempt, block, expiry and unblock is recorded
  in the task history, shown in the task view and listed by `GET /api/ideas/:id/history`
  (`list_task_history`).

### Workers

A runner that works through a project connects to it as a *worker*, so the board shows who is
automating what:

- **Register** with `POST /api/workers` (`register_worker`), naming the project, the worker's
  `name`, its `agent`, its `machine` and optionally its `instance`, a short id of the running
  worker process such as its container id. The worker appears in the board at once. Its name
  is the holder of the claims it takes: claim with `assignee` set to it. Registering a name
  that is already connected to the project returns a conflict with the machine and start
  time. Stop it or use another name. An offline registration, or one explicitly replaced with
  `replace: true`, is replaced and removed, so a restarted worker picks its claims back up and
  the list does not fill with its old registrations.
- **Heartbeat** every `heartbeatSeconds` with `POST /api/workers/:id/heartbeat`
  (`worker_heartbeat`): `status` is `idle`, `working` (naming its `task` and `step`:
  `preparing_workspace`, `agent_running`, `verifying` or `handing_over`, and optionally the
  `runId` of the agent container or task running it, as `vp task logs` takes it) or `paused`
  with a `statusReason`, such as a reached usage limit. Every heartbeat renews the claims the
  worker holds, so a running worker never loses its task to claim expiry. The reply carries
  `instructions` for the worker. A worker that was removed gets 404.
- **Sign off** with `POST /api/workers/:id/sign-off` (`sign_off_worker`) when stopping: the
  worker is removed from the board, and claims it still holds go back to Planned without
  counting an attempt. The reply is its last state. A worker whose heartbeats stop is shown as
  offline after `WORKER_OFFLINE_SECONDS`.
- **Remove** an offline worker with `DELETE /api/workers/:id` (`remove_worker`), or every
  offline worker of a project with `POST /api/workers/remove-offline?projectId=...`
  (`remove_offline_workers`). Claims they still hold go back to Planned without counting an
  attempt. A worker that is still connected is refused (409): stop it first. Workers that were
  never removed, such as ones that crashed, are pruned a week after they were last seen.
  Removing a worker leaves its run reports and task history alone; they keep its name.
- `GET /api/workers?projectId=...` (`list_workers`) lists the workers seen in the last day with
  their status, `instance`, `startedAt`, task, step, `taskStartedAt` (how long they have been on
  the task), `runId` and `lastSeenAt`, limited to the caller's projects.

In the UI, a workers indicator in the project header opens the list, and a card being worked
on shows the worker, its current step and the elapsed time. The list tells workers under one
name apart by their instance (or the start of their worker id) and when they started, shows
the run id of a working worker, and offers **Remove** on offline workers and **Remove offline
workers** for the whole list. The indicator on the card goes away when the task moves on or
the worker goes offline.

### Questions and Rework

An automated run does not have to guess. When a task is unclear, the agent asks, and when a
review finds problems, the task goes back with feedback:

- **Needs input.** A runner releases the task with `outcome: "needs_input"` and the question as
  its `note`. The task is blocked, without counting a failed attempt, and the card shows
  **Needs input** with the question (`question` on the card). **Answer** on the card or in the
  task view, `POST /api/board/:id/answer` (`answer_task_question`), records the answer and puts
  the task back in Planned.
- **Rework.** **Request changes** on a card in Review, dragging it back to Planned, or
  `POST /api/board/:id/rework` with `feedback` (`request_task_rework`) sends the task back to
  Planned with the reviewer's feedback. The card keeps its branch, so the next run continues
  the work there.
- The question, the answer and the feedback stay in the task history (`question`, `answer` and
  `feedback` events), where the next run reads them and the task view shows them.

### Controls and Run Reports

People with access to a project steer its workers from the board. Workers receive these
instructions in their regular heartbeat reply (`instructions`), so they act on them within one
heartbeat, without another connection:

- **Pause and resume** automation of a project with **Pause automation** in the workers list,
  `POST /api/projects/:id/automation/pause` (optional `reason`) and `.../resume`
  (`pause_automation`, `resume_automation`). While paused, claims answer
  `{"claimed": false, "paused": true}` and every heartbeat reply carries
  `{"type": "pause", "reason": ...}`; runs in progress finish. `GET /api/projects/:id/automation`
  and the workers list of one project (`automation`) report the state.
- **Stop a worker** with **Stop** in the workers list, `POST /api/workers/:id/stop`
  (`stop_worker`): the reply carries `{"type": "stop"}`, and the worker gives its task back and
  signs off, which removes it. A worker that is already offline has its claims released and is
  removed at once.
- **Cancel a run** with **Cancel run** on a claimed card or in the task view,
  `POST /api/board/:id/cancel` (`cancel_task_run`): the task returns to Planned at once without
  counting a failed attempt, and the worker holding it is told
  `{"type": "cancel", "taskId": ..., "reason": ...}`. A worker also gets `cancel` when its task
  was taken from it any other way, such as a card moved by hand. Since the task is planned
  again, a worker passes it over in its next claims (`exclude`) so it does not restart the run
  it was just told to stop; pause automation first to keep every worker away from it.

Every automated run adds a report to its task with `POST /api/ideas/:id/runs`
(`add_run_report`): the `outcome` (`done`, `failed`, `timed_out`, `cancelled`, `usage_limit`
or `needs_input`), the agent's `summary`, the `commits` made, the `verifyCommand` with its
`verifyExitCode` and `verifyOutput`, the `durationSeconds` and the `failureReason`. Long verify
output keeps its first 2,000 and last 14,000 characters (`verifyOutputTruncated`). Reports are
never replaced: `GET /api/ideas/:id/runs` (`list_run_reports`) and the task view list them as the
task's history of attempts.

Server settings:

```bash
CLAIM_LEASE_SECONDS=900        # default lease when a claim or heartbeat names none
CLAIM_MAX_ATTEMPTS=3           # failed attempts before a task is blocked; a release may pass maxAttempts
CLAIM_SWEEP_SECONDS=15         # how often expired claims are swept; 0 turns the sweep off
WORKER_HEARTBEAT_SECONDS=15    # how often workers are asked to send a heartbeat
WORKER_OFFLINE_SECONDS=60      # silence after which a worker is shown as offline (at least 2× the heartbeat)
```

### Review Workers

A *review worker* is a regular worker started in review mode. It never writes code: it decides
whether the work on a task's branch needs rework or is ready for a PR. Several review workers,
such as a Claude and a Codex one, can review the same task at once.

- **Settings.** A project's `requiredApprovals` (1 to 5, default 1) is how many distinct
  reviewers must approve a task's head commit, and `maxReviewRounds` (1 to 10, default 3) how
  many rework verdicts in a row send it back before it is blocked for a human. Edit them in the
  project dialog, with `PATCH /api/projects/:id` (admin) or `PATCH /api/projects/:id/settings`
  (any caller with access to the project), or `update_project_settings`. They stay out of
  project exports.
- **Head commit.** `hand_over_task` takes the `headSha` the branch ends at. Reviews and
  approvals are bound to it: a hand-over on a new commit starts the approval count over.
- **Register** with `mode: "review"` (`register_worker`); the workers list shows each worker's
  `mode`. **Claim** with `mode: "review"` (`POST /api/board/claim`, `claim_next_task`): the
  board picks the first task in **Review** in the work order, skipping cards without a
  `branchName`, blocked cards, cards the reviewer already reviewed at their head commit, and
  cards whose approvals plus open reviews already reach `requiredApprovals`. The card stays in
  Review and keeps its holder fields; the result's `review` carries the review `id` and the
  `headSha` to judge. Implementation claims never take cards from Review.
- **Lease.** A review is leased like a claim: heartbeats renew it (also
  `POST /api/board/:id/review/renew`, `renew_task_review`). An expired review, one cancelled
  from the board (`POST /api/board/:id/reviews/:reviewId/cancel`, `cancel_task_review`, or
  `cancel_task_run` for every open review of the card), and the reviews of a worker that signs
  off end without a verdict and count no attempt. Moving a card by hand ends its open reviews.
- **Verdict** with `POST /api/board/:id/review` (`submit_review`), naming the `assignee` that
  holds the review, the `verdict` and the `headSha` it reviewed. A verdict for another commit
  is refused (`409`): the branch moved on. Only the holder of the review may submit it.
  - `approve` (optional `note`) records an approval; the one that reaches `requiredApprovals`
    moves the task to **PR ready**.
  - `rework` (`note` is the feedback) sends the task to Planned with the feedback, like
    **Request changes**, and ends the other open reviews: their verdicts are refused and their
    workers are told to `cancel`.
  - `needs_input` (`note` is the question) blocks the card in Review; answering unblocks it
    there, and the reviewer that asked may review it again. `failed` and `released` end the review without judging the task.
- **Loop guard.** The card counts rework verdicts in a row (`reviewRounds`). The one that
  reaches `maxReviewRounds` blocks the task in Review for a human instead of sending it back.
  An approval to PR ready or moving the card by hand resets the count.
- **Board UI.** Review cards show the current approval count and open reviewers, with a
  **Cancel** control for each review. **Approve** accepts an optional note and counts the
  signed-in person once for the current head, alongside worker approvals. People and
  workers count separately even when their display names match; API-token approvals
  use the token identity so renaming it does not add an approval. A person can approve
  a review blocked by the round limit, while a pending question still needs an answer. It uses
  `POST /api/board/:id/approve` with `note` and `expectedUpdatedAt`. **Request changes**
  records the person's review and feedback and sends the card back to Planned.
  The task view lists every review and marks verdicts for older commits as outdated.
- **Run reports.** Review runs appear alongside implementation runs with `kind`, `verdict`
  and `feedback`, plus the verify output. Reports from a registered review worker capture
  its submitted verdict automatically; callers may also provide these fields explicitly
  to the REST API or `add_run_report`.
- **State.** `GET /api/board` includes compact `reviewState` on cards in Review,
  containing the current approval count and open reviewers. Cards refresh with the board
  instead of polling full review histories individually. `GET /api/board/:id/reviews` (`list_task_reviews`) lists the task's reviews with
  their reviewer, `headSha`, verdict and feedback, and its approvals for the current head
  commit. The history records `review_started`, `approved`, `rework_requested` and
  `review_ended` events with the reviewer and the commit.

## Simple Projects

A project has one of two workflows, chosen when it is created or later in its dialog.

- **Agents** is the full flow: a task is refined, marked ready, planned, implemented by a worker, reviewed and turned into a pull request. The board has Ready, Planned, In progress, Review, PR ready and Done.
- **Simple** is for work people do themselves. The board has To do, Doing and Done. A new task is on the board at once, without refinement, and workers can't register or claim in the project.

Over REST and MCP the columns of a simple project are `ready`, `in_progress` and `done`; moving a card to another one is refused (`409`). Every task is on the board until it is dropped, which is the status `denied`.

`PUT /api/projects/:id/workflow` with `{"workflow": "simple"}`, or `update_project_settings` with `workflow`, switches a project. Going simple moves planned cards to To do and those in Review or PR ready to Doing, clears what automation left on them, and puts every open task on the board. It is refused while workers are connected or tasks are claimed or under review. Going back to agents moves nothing.

## Priority and Dates

A task can have a priority and two dates. All three are optional.

- **Priority** (`priority`): `A`, `B` or `C`.
- **Do by** (`dueAt`): when you want to have it done. The board shows how late it is once that has passed.
- **Closes** (`closesAt`): the real deadline, after which it is too late, when that is a different one. A call for papers can be planned for Wednesday and close on Friday.

They are set in the task dialog, with `POST`/`PATCH /api/ideas`, or with the `create_idea` and `update_idea` MCP tools. Dates are ISO timestamps with a UTC offset, and an empty string clears a field. The task list can be sorted by either. Board cards show the values of their task.

A card that reaches **Done** records when in `completedAt`, and forgets it when it leaves Done again. Work that was finished earlier can carry its own date: send `completedAt` with `PATCH /api/board/:id` or `update_board_card`. Cards that were done before the board recorded this have the time they were archived, or last changed.

## Personal Plan

The projects hold what there is to do. The personal plan says when you mean to do it, for tasks of all your projects in one place. It belongs to you: planning a task changes neither the task nor its card, and nobody else sees it. The admin and every user have their own.

| Place | What it is for |
| --- | --- |
| BIG 3 | What counts now. Up to three tasks, with the numbers 1 to 3 |
| BIG 5 | What comes next. Up to five tasks |
| This week, Next week | A week of its own. On Sunday, next week becomes this week by itself |
| Later | Everything else that is planned |

- A fourth task in BIG 3, or a sixth in BIG 5, is refused with the names of the others. Say which one goes back to this week and the new one takes its place.
- A finished task keeps its number for the rest of the day, so 3 stays 3 when 2 is done. Its place is free at once.
- What is still open when its week ends is **left over**, and shows since when.
- **Coming up** lists what is due or closes within seven days or is late, **Needs you** the approved tasks without a pull request and the questions of workers, and **quick** the tasks with the label `quick`. They come from all your projects, planned or not.
- **Steps** are the checkbox lines in a task's details, such as `- [ ] Write the intro`. The first open one is the next step.

In the browser the plan has four pages, which **My plan** in the top bar leads to. On a phone they are at the bottom of the screen.

- **Focus** (`/focus`) shows the BIG 3 and nothing else, each with its next step. What is in progress stands out. The board opens here while something is in BIG 3, otherwise on Today, and on the projects for somebody who does not plan.
- **Today** (`/today`) has the BIG 3, what needs you, what is coming up, what is left over, and the quick tasks.
- **Plan** (`/plan`) has every place side by side. Tap a task to move, start or finish it. Tasks that have waited in Later for a year are asked about: keep or drop.
- **Done** (`/done`) lists what you finished, by day and period.

Each task has a page of its own, such as `/focus/PC-80`, with its steps to tick off, its details and the notes linked to it. From one of the BIG 3, the numbers lead straight to the other two, and back returns to the page you came from. On a keyboard, `1`, `2`, `3` and `Esc` do the same. The line at the bottom adds a task to this week, or logs one that is done; `[A] Write the talk` gives it the priority A.

Choose a **personal project** for what belongs to no other, usually a [simple](#simple-projects) one. New tasks go there, its tasks are named by their bare number, and one that has no place yet waits in Later. Its numbers begin at 11, because 1, 2 and 3 always mean the BIG 3. It shows in no other plan, not even in the admin's.

Days and weeks follow your time zone. A period has 14 days and ends on a Saturday, and a week ends on the same weekday. `PATCH /api/plan/settings` changes this: `timeZone`, `periodDays` (7, 14, 21 or 28), `periodEnd` (the last day of any one period) and `project`.

| REST | MCP | Does |
| --- | --- | --- |
| `GET /api/plan` | `get_today` | The plan. The MCP tool is brief; `full` adds BIG 5, the weeks and Later |
| `GET /api/plan/period?offset=-1` | `get_period` | What was finished in a period, by day |
| `POST /api/plan/moves` | `plan_tasks` | Gives tasks their place, or takes them out with the slot `none` |
| `POST /api/plan/states` | `set_task_state` | Starts, pauses, finishes or reopens tasks |
| `POST /api/plan/tasks` | `add_tasks` | Adds tasks with a place, or ones that are done already |

The writes take several `items` and apply all of them or none, so "2 is done, 14 is in progress" is one call. Dates may leave out the time and the offset; they are then read in your time zone. A token works on the plan of its owner, as far as its projects reach. The plan is not part of a project export; replacing a project by an import keeps the places of its tasks.

### Moving from Trello

A Trello board can be imported into a [simple](#simple-projects) project, and the list a card is in gives its task a place in the plan. Choose your personal project and your time zone first. Then export the board in Trello (**Menu → Print, export, and share → Export as JSON**) and run:

```bash
docker compose exec -T board python -m vibepod_board.import_trello < frogs.json
```

This only shows what would become of each list. With `--write` it happens, all of it or nothing.

| Trello list | Place | Its cards become |
| --- | --- | --- |
| `… BIG 3 …`, `… BIG 5 …` | `big3`, `big5` | BIG 3 and BIG 5, from the top. What does not fit is for this week |
| `Doing` | `doing` | This week, in Doing |
| `This week`, `Next week` | `this_week`, `next_week` | The same |
| `Next` | `next` | Later if they have a date, because they come up by it, otherwise next week |
| `Later`, `Backlog` | `later` | Later |
| `Low hanging fruits` | `quick` | Later, with the label `quick` |
| `Done …` | `done` | Finished tasks |
| | `skip` | Nothing |

`--list "Nice to have=later"` gives any other list a place, or one of these another; `*` in the name stands for any text, as in `--list "* 2023=done"`. Cards in a list without a place stay out, and so do archived ones.

- `[A] Write the talk` becomes "Write the talk" with the priority A. Due date, labels, attachments and the age of the card stay, and checklists become steps. Comments and members are not imported.
- The **day a card was done** is when it was moved into its list. Trello exports only the last 1,000 actions of a board, so for older cards it is a guess: the last change of the card, but no later than the day the list is named after, as in `Done (12 Dec)` or `Dec 2026`. If you put cards named only after a day (`18.10.2026`) above the ones done on it, that day counts. Tasks done before the current period are archived at once.
- The task ends with a link to its card. A card whose link is on the board already is skipped, so the import can be repeated for new cards.
- A card that only reminds you of a task in another project need not become a second one: `--task https://trello.com/c/AbCdEf12=PC-80` gives that task the place of the card instead. Cards that name such a task are listed.
- `--project KEY` takes another project than your personal one, and `--user NAME` plans for that user instead of the admin.

An old board with hundreds of finished cards is best imported into a project of its own, which is then [archived](#archiving-projects). **Done** still shows what you finished, and the other lists stay short.

## Deleting Tasks

**Delete** in the task view or the Edit Task dialog removes a task for good after a confirmation (also `DELETE /api/ideas/:id` and the `delete_idea` MCP tool, both limited to the caller's projects). Its board card, dependency links and readiness history go with it, documents stop linking to it, and tasks that depended on it lose that dependency. A linked GitHub issue is not touched, and task numbers are never reused. To reject work but keep the record, set the task's status to **Denied** instead.

## Archiving Projects

Finished or abandoned projects can be archived with **Archive project** on the project card or in the Edit Project dialog (also `POST /api/projects/:id/archive`, admin, or the `archive_project` MCP tool). Archiving is refused (`409`) while workers of the project are connected or its tasks are claimed or under review; the message names them. It also pauses the project's automation, so no worker can claim work in it.

An archived project leaves the active views: the project list, project pickers, the sidebar project switcher, the default project of new work and of a token, and unscoped task, card and note lists. `GET /api/projects` and `list_projects` return active projects by default, `archived=true` only archived ones and `includeArchived=true` both, each with its task and card counts. Writes to an archived project (tasks, cards, notes, claims, run reports, worker registration and heartbeats, pausing or resuming its automation) are refused with `Project X is archived`; reads that name it still work.

**Archived projects** in the sidebar (`/archived-projects`) lists archived projects with their key, title, archived date and task and card counts. Opening one shows its tasks, board and notes read-only. From there a project can be:

- **Exported** as the usual project bundle (`GET /api/projects/:id/export`).
- **Restored** (`POST /api/projects/:id/restore`, `restore_project`): it returns to the project list with automation still paused until resumed.
- **Deleted permanently** (`DELETE /api/projects/:id`, admin, or `delete_project`), after typing the project key; the dialog offers to export first. This removes the project and everything in it: tasks, cards, notes, workers and token links. It cannot be undone. Active projects are refused (`409`); archive them first. `DELETE` takes an optional `confirmKey` query parameter, and `delete_project` requires `confirmKey`, which must repeat the project key.

Over MCP these tools act on the projects the token covers.

## Archiving Done Cards

Cards in the **Done** column can be archived so the column does not grow forever: **Archive** on a done card, **Archive all done** on the Done column header (after a confirmation), `POST /api/board/:id/archive`, `POST /api/board/archive-done` with `{"projectId": ...}`, or the `archive_board_card` MCP tool. Cards in other columns are rejected (`409`).

Archived cards leave the board (`GET /api/board`, `list_board`) and are listed in the project's **Archive** view (`/projects/:id/archive`), by `GET /api/board/archived`, and by the `list_archived_cards` MCP tool. The task keeps its record, dependencies, readiness history and GitHub link, and still counts as done for the tasks that depend on it. Task edits and GitHub pulls keep refreshing an archived card, but never bring it back; an archived card cannot be moved or edited, and its task cannot be taken off the board. **Unarchive** (`POST /api/board/:id/unarchive`, `unarchive_board_card`) returns it to Done.

Project exports are bundle version 5 and carry each card's `archivedAt`, linked pull request fields and suggested pull request fields; versions 1 through 4 still import.

## Task Dependencies

A task can depend on other tasks in the same project. Dependencies drive the execution order that agents and the UI consume.

- Set them with `POST /api/ideas`/`PATCH /api/ideas/:id` (`dependsOn` replaces the full set), with the dedicated `dependencies` endpoints, or with the `*_idea_dependency` MCP tools. Blockers may be named by key, such as `VP-236`.
- Every task carries `dependsOn` (its blockers), `blocks` (tasks waiting on it), and `blockedBy` (blockers that are not finished yet). Board cards mirror `dependsOn` and `blockedBy` from their task.
- A blocker counts as finished when its board card reached the `done` column, or when the task was denied — denied work never arrives and must not wedge the graph.
- Dependencies must stay inside one project, and cycles are rejected (`409`).
- `GET /api/work-order` and the `list_work_order` MCP tool return tasks in dependency-resolved order. Each item reports `position`, `wave` (0 = no dependencies), `blockedBy`, `isBlocked`, `isComplete`, and `isActionable`; anything listed in `cyclicTaskIds` could not be ordered.

Blocked work is flagged, never forced: moving a blocked card on the board is always allowed.

### Dependency Tree View

The task view has a **List / Tree** switch. Tree draws the dependency graph of the tasks currently visible: blockers sit left of the tasks waiting for them, one lane per dependency wave (wave 0 is unblocked work). Solid orange edges still block; dashed grey edges point out of a blocker that is done or denied. Clicking a node opens that task.

Arrows into and out of a task fan out over its side, so several dependencies on one task stay tellable apart. Click an arrow (or focus it and press Enter) to follow a single dependency: the two tasks it connects stay lit while everything else fades. Escape, a click anywhere else, or a second click on the same arrow brings the full graph back.

The graph follows the search, status, and label filters. A dependency on a task the filters removed is not drawn but counted on the node instead, so nothing silently disappears. Tasks in a dependency cycle cannot be ordered and are grouped in a trailing **Cycle** lane.

## Local Development

Requirements: Node 22, [uv](https://docs.astral.sh/uv/), and a PostgreSQL database.

```bash
npm install
(cd backend && uv sync)
```

Run the API (with reload) and the Vite UI in two terminals; Vite proxies `/api` and `/mcp` to the API on port 3000:

```bash
DATABASE_URL=postgres://vibepod:vibepod@localhost:5432/vibepod_board \
ADMIN_USERNAME=admin \
ADMIN_PASSWORD=admin \
npm run dev
npm run dev:ui
```

To serve a production build of the UI from the API instead, run `npm run build` first; the API serves `dist/client`.

Schema changes go through Alembic: edit the models in `backend/vibepod_board/tables.py`, then generate a revision with `uv run alembic revision --autogenerate -m "..."` from `backend/`.

## Verification

```bash
npm test
npm run typecheck
npm run build
npm run test:api          # pytest; needs initdb/pg_ctl on PATH (or PG_BIN), or TEST_DATABASE_URL
(cd backend && uv run ruff check . && uv run ruff format --check .)
docker build -t vibepod-board:dev .
```

The backend tests start a throwaway PostgreSQL cluster with `initdb`/`pg_ctl`. Point `PG_BIN` at a PostgreSQL `bin` directory when those tools are not on `PATH`, or set `TEST_DATABASE_URL` to use an existing database (its `public` schema is dropped between tests).
