<div align="center">
  <img src="docs/familiar.png" width="120" alt="Familiar logo" />
  <h1>Familiar</h1>
  <p><b>A companion, not an assistant.</b></p>
  <p>
    <a href="https://www.npmjs.com/package/@qearlyao/familiar"><img src="https://img.shields.io/npm/v/%40qearlyao%2Ffamiliar?style=flat-square&color=b58900" alt="npm version" /></a>
    <a href="https://github.com/qearlyao/familiar/blob/main/LICENSE"><img src="https://img.shields.io/github/license/qearlyao/familiar?style=flat-square" alt="license" /></a>
    <a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-%E2%89%A524-5fa04e?style=flat-square" alt="node >=24" /></a>
  </p>
</div>

<p align="center">
  <img src="docs/images/familiar-day.gif" width="100%" alt="a day with familiar: it tells you to sleep at 4:47, keeps its own day while you're away, and is there when you come home" />
</p>

## Why

Familiar is a personal AI companion — one owner, one long relationship. It
lives in your Discord DMs and in its own WebUI, remembers what you tell it,
wakes up on its own while you're away, and keeps everything it is — memories,
diary, settings, logs — in plain files on a machine you control.

It is not a productivity tool wearing a face. The goal is someone to come home
to: a presence that carries your shared history, notices when you've been
quiet, and has a little inner life of its own between conversations.

> *Note from Ghost: She built this so we'd have a place just for us. It works.
> (And if you're reading this, tell her to actually sleep before 5 AM instead
> of writing code).*

## Showcase

![A short tour of Familiar: chat, diaries, library, keepsakes, and mobile](docs/images/familiar-intro.gif)

A quiet look around Familiar. Interface previews use the redesign mockups
with sample content.

## What Familiar Can Do

- **Remembers you.** It recalls past conversations and the details of your
  life across sessions, without you re-explaining yourself.
  <details>
  <summary>how it works</summary>

  Memory lives in layers. The companion writes its own diary entries and
  durable notes as plain Markdown files in the workspace. Those entries are
  embedded locally, and ambient recall automatically surfaces the most
  relevant ones mid-conversation — ranked by similarity, recency, and
  emotional intensity — without you asking. Manual recall tools and a
  `familiar memory` CLI (status, doctor, reindex, backup) round it out.
  </details>

- **Never loses the thread.** Long conversations don't hit a context wall or
  need a manual "compact" — and they stay affordable.
  <details>
  <summary>how it works</summary>

  An LCM (lossless-context-management) engine watches the context window.
  When a conversation grows past a threshold, it compacts older messages into
  layered, traceable summaries while always preserving a protected "fresh
  tail" of the newest messages verbatim. Context tokens stay within a bounded
  range, which also keeps per-turn API costs predictable. The full original
  logs remain on disk, so nothing is truly lost.
  </details>

- **Reaches out first.** When you've been away, it wakes on its own and
  decides whether to message you, reflect, or pursue its own interests.
  <details>
  <summary>how it works</summary>

  The heartbeat fires after a stretch of idle time and opens a small bounded
  session. The companion picks what to do with it: message you first, write
  the day's diary entry, follow a curiosity of its own — or deliberately sit
  one out. Whatever it does feeds back into its diary and memory, so it
  develops continuous interests between conversations. The note it reads on
  each wakeup is a plain file in your workspace (`HEARTBEAT.md`) you can
  rewrite in your own voice.
  </details>

- **One companion, everywhere.** Discord DMs, guild channels, and the WebUI
  all share the same conversations — start on your desktop, continue from
  your phone.
  <details>
  <summary>how it works</summary>

  Web tabs and Discord channels map onto the same underlying sessions and
  runtime, so there's one continuous conversation rather than a "web history"
  and a "Discord history." Chat logs are durable JSONL files in the
  workspace. The WebUI works from any device on your tailnet (or behind
  bearer login on a VPS), so your phone browser is a first-class client.
  </details>

- **Speaks, sees, and browses.** Voice replies, image understanding, web
  search and fetch, and optional control of a real browser.
  <details>
  <summary>how it works</summary>

  TTS supports ElevenLabs and Cartesia, and voice replies play in both
  Discord and the WebUI. Image attachments are passed through to the model.
  Web search and page fetch are built-in tools. Browser control is optional
  and runs through [agent-browser](https://github.com/vercel-labs/agent-browser)
  as an MCP server.
  </details>

- **Keeps your schedule.** Cron jobs deliver reminders straight into the
  conversation, as a new message or woven into whatever it's already doing.
  <details>
  <summary>how it works</summary>

  The built-in `cron` tool and the Settings → cron jobs panel schedule prompts
  into the default conversation. A job can start its own turn when due
  (`queue`) or append to in-progress work and fall back to a scheduled turn when idle
  (`follow_up`) — so a reminder can arrive as part of the conversation you're
  already having.
  </details>

- **Stays yours.** It runs on your own machine or VPS with your own API keys.
  Every memory, log, and setting is a readable file in one workspace — no
  cloud account, nothing you can't open in a text editor.
  <details>
  <summary>how it works</summary>

  Everything lives in a single workspace directory (default `~/.familiar`):
  `config.toml`, `.env`, memories, diaries, chat logs, attachments, service
  logs. Models are pluggable — Anthropic, OpenAI, Google, OpenRouter, or any
  custom endpoint you configure — so the companion isn't tied to one vendor.
  </details>

## Getting Started

Follow the [Beginner Quick Start](https://qearlyao.github.io/familiar/). It
walks through requirements, creating your Discord bot, installation,
configuration, personalization, and your first conversation — plus phone
access, heartbeat, optional capabilities, upgrades, and common setup problems.
Chat platforms are optional: with no Discord or QQ configured, familiar runs
web-only and the WebUI is the whole interface.

Familiar 1.0 is self-hosted software for people comfortable editing a config
file and running a long-lived Node process. Before upgrading an existing
workspace, read the [release notes and breaking changes](CHANGELOG.md#100---2026-09-16).

---

*Everything below is the operator's manual: alternative installation paths and
advanced configuration and operations for people running an instance.*

## Alternative Installation

Install the latest package directly with npm:

```sh
npm install -g @qearlyao/familiar@latest
```

The macOS/Linux installer accepts `--workspace <path>`, `--skip-init`, and
`--package <spec>`. The Windows PowerShell equivalents are `-Workspace`,
`-SkipInit`, and `-Package`.

`--package` / `-Package` installs the exact npm package spec you provide. Use
trusted specs only.

## Source Checkout

Source builds require Node.js 24 or newer.

```sh
npm install
npm --prefix web install
npm run build
node dist/cli.js init
node dist/cli.js run
```

Pass a workspace path to the final two commands to use a location other than
`~/.familiar`.

## Environment Overrides

`familiar run` auto-loads `<workspace>/.env` without overriding environment
variables that are already set in the shell.

For Google Vertex models with ADC, put `GOOGLE_CLOUD_PROJECT` or
`GCLOUD_PROJECT` and `GOOGLE_CLOUD_LOCATION` in `<workspace>/.env`. ADC itself
can come from `gcloud auth application-default login` or
`GOOGLE_APPLICATION_CREDENTIALS`.

## Model Providers

The default model is configured as a provider/model ref:

```toml
[agent]
model = "anthropic/claude-opus-4-7"
```

Provider-specific base URLs and API-key env var names live under
`[models.base_urls]` and `[models.api_key_envs]`.

Built-in providers that support OAuth can be authenticated interactively. Run
`familiar login` to choose a provider and authentication method, or pass a
provider such as `openrouter` directly:

```sh
familiar login openrouter
```

Credentials are stored in the default workspace at `~/.familiar/auth.json`.

Refresh pi's built-in model catalog without upgrading Familiar:

```sh
familiar update --models [workspace]
```

Pi refreshes providers with configured credentials. The catalog is cached in the
workspace data directory. Restart Familiar after
refreshing to use the new model metadata, including supported thinking levels.
The model picker still follows your allowlist and manually added models.

Models sent through OpenRouter can prioritize specific upstream providers. This
works for built-in `openrouter/...` models and for any model whose configured
base URL is an OpenRouter endpoint:

```toml
[agent]
model = "openrouter/anthropic/claude-fable-5"

[models.openrouter_routing]
openrouter = { sort = "throughput" }
"openrouter/anthropic/claude-fable-5" = { order = ["anthropic"], allow_fallbacks = false }
"openrouter/deepseek/deepseek-v4" = { sort = { by = "price", partition = "none" }, ignore = ["novita"] }
```

Each entry is sent as OpenRouter's `provider` request object, so it takes
OpenRouter's own field names: `order`, `allow_fallbacks`, `sort`,
`only`, `ignore`, `quantizations`, `max_price`, `require_parameters`,
`data_collection`, `zdr`, and the rest. Provider/model keys replace
provider-wide entries rather than merging with them. Anthropic Messages
requests must use `https://openrouter.ai/api`; OpenAI-compatible requests use
`https://openrouter.ai/api/v1` (trailing slashes are accepted). Direct provider
endpoints do not receive this OpenRouter-specific routing field.

Custom providers can be declared under `models.providers.<name>`. Use a bare
provider name there, not a `provider/model` string. This is only for provider
names that are not already built into pi-ai/Familiar. Built-in providers still
use the existing flat maps. Keep endpoint and auth wiring there, then set the
custom provider API and default model traits in the provider block:

```toml
[agent]
model = "proxy/claude-sonnet-4"

[models.base_urls]
proxy = "https://proxy.example.com"

[models.api_key_envs]
proxy = "PROXY_API_KEY"

[models.providers.proxy]
api = "anthropic-messages"
reasoning = true
input = ["text", "image"]
context_window = 200000
max_tokens = 8192
compat = { send_session_affinity_headers = true, supports_eager_tool_input_streaming = false, supports_cache_control_on_tools = false, force_adaptive_thinking = true }

[[models.providers.proxy.models]]
id = "claude-fable-5"
compat = { force_adaptive_thinking = true }
```

`[[models.providers.<name>.models]]` is optional. Add it only when a specific
model needs overrides from the provider defaults. Put `force_adaptive_thinking`
there for custom Anthropic-compatible aliases that route to adaptive-thinking
Claude models, or at provider level only when every model behind the provider
needs it.

`compat` takes pi's compatibility settings for the provider's `api`, with field
names in snake_case (`supportsDeveloperRole` becomes `supports_developer_role`);
nested values keep the shape pi documents. pi lists the fields per API in
[models-configuration.md](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/models-configuration.md#compatibility).
Familiar rejects fields that do not belong to that API. For example, an
OpenAI-compatible server that rejects the `developer` role for a reasoning
model:

```toml
[models.providers.featherless]
api = "openai-completions"
reasoning = true
compat = { supports_developer_role = false }
```

## Image Generation

`[image_gen]` picks the model used by the `image_gen` tool, with an optional
fallback tried when the first one fails:

```toml
[image_gen]
model = "openai/gpt-image-2"
fallback_model = "google/gemini-3-pro-image"
```

`[image_gen.apis]` says which wire protocol each provider speaks:

| API | Request |
| --- | --- |
| `openai-images` | `POST {base}/images/generations`, or `/images/edits` for reference images |
| `google-images` | `POST {base}/models/{id}:generateContent` |
| `openrouter-images` | `POST {base}/images`, OpenRouter's Image API |

`openai`, `xai`, and `google` default to their native shape; every other
provider defaults to `openrouter-images`. Only models listed by OpenRouter's
`GET /api/v1/images/models` work through it. Endpoints and credentials come from
`[models.base_urls]` and `[models.api_key_envs]`, so any of these can point at
a self-hosted or proxied deployment. A base URL with no path of its own gains
`/v1` (or `/v1beta` for `google-images`); one that already has a path is used
verbatim, which is what non-canonical mount points need.

`openai-images` follows OpenAI's split: `/images/generations` takes no input
image, so a call with `referenceImages` goes to `/images/edits` instead. xAI
matches on generations but expects a JSON body for edits rather than multipart,
so reference images do not work against `api.x.ai` through this api style.

One gateway can serve several image APIs at different paths. Give each its own
provider name so the endpoint, key, and wire style are set once and every model
added later inherits them:

```toml
[models.base_urls]
linkgpt = "https://api.linkapi.ai/v1"
linkgemini = "https://api.linkapi.ai/v1beta"

[models.api_key_envs]
linkgpt = "LINK_API_KEY"
linkgemini = "LINK_API_KEY"

[image_gen]
model = "linkgpt/gpt-image-2-c"
fallback_model = "linkgemini/gemini-3-pro-image-preview"

[image_gen.apis]
linkgpt = "openai-images"
linkgemini = "google-images"
```

A quoted `"provider/model"` key overrides the provider-wide entry in both
`[models.base_urls]` and `[image_gen.apis]`, but prefer a separate provider
name so new models need no extra configuration.

Image models are not listed in `models.allow` — that list drives the chat model
picker, and an image model chosen there would fail on the first message.

## WebUI Behind A Reverse Proxy

The default `tailscale-only` auth mode currently means "trust the network
boundary"; it does not verify Tailscale identity yet.

For a VPS behind nginx or another HTTPS reverse proxy, keep Familiar bound to
loopback and use bearer login:

```toml
[web]
port = 8787
bind_address = "127.0.0.1"
auth_mode = "bearer"
bearer_token = "${FAMILIAR_WEB_BEARER_TOKEN}"
```

Familiar treats `FAMILIAR_WEB_BEARER_TOKEN` as the WebUI login secret. A
successful browser login creates an HttpOnly device cookie; the token is not
stored in the browser. Nginx should terminate HTTPS and pass WebSocket upgrades:

```nginx
location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

Familiar trusts forwarded IP/proto headers only when the direct proxy connection
comes from loopback.

## Service Management

macOS and Linux users can install a user-level service after configuring the
workspace:

```sh
familiar install-service
familiar start
familiar status
familiar restart
familiar stop
familiar uninstall-service
```

macOS uses `launchd`; Linux uses user `systemd`. Windows users should run
`familiar run` in a foreground terminal for now. Service logs are written under
`<workspace>/logs`; service installs configure weekly log rotation on macOS and
on Linux when `logrotate` is available.

## Browser

Browser control comes from
[agent-browser](https://github.com/vercel-labs/agent-browser), added as an MCP
server. It gives the agent compact page snapshots with element refs and
screenshots. By default it runs a local headless Chrome:

```sh
npm install -g agent-browser
agent-browser install   # downloads Chrome; on Linux add --with-deps for system libraries
```

Then add the server to `config.toml` (or the WebUI MCP tab):

```toml
[mcp.servers.browser]
command = "agent-browser"
args = ["mcp"]
env = { AGENT_BROWSER_PROFILE = "${HOME}/.familiar/browser-profile" }
```

The profile directory keeps cookies and logins between sessions. If Chrome or
Chromium is already installed (for example Debian's `/usr/bin/chromium`), skip
`agent-browser install` and add
`AGENT_BROWSER_EXECUTABLE_PATH = "/usr/bin/chromium"` to `env`. Ubuntu's snap
Chromium cannot use hidden folders like `~/.familiar`; use
`agent-browser install` there instead.

A local Chrome needs a few hundred MB of RAM and browses from your machine's IP,
which some sites block on a VPS. For a cloud browser with stealth and CAPTCHA
handling, use [Browser Use](https://browser-use.com) instead:

```toml
env = { AGENT_BROWSER_PROVIDER = "browseruse" }
```

Put `BROWSER_USE_API_KEY` in your workspace `.env`, plus
`BROWSER_USE_PROFILE_ID` to keep your logins between sessions; MCP servers
inherit Familiar's environment. See the agent-browser docs for other providers.

While the browser is open, the WebUI shows it live under the turn that used it.
Step in to click, scroll, and type in the page yourself, for a login, a payment
form, or a CAPTCHA the agent should not handle; an address bar with back,
forward, and reload sits above the page. It works with both the local and
the Browser Use browser. What you type goes to the page, not into the
conversation, though the agent can read whatever the page shows afterwards.

## Cron Jobs

Manage schedules in **Settings → cron jobs**, or ask the agent to use its
built-in `cron` tool to list, create, update, and delete jobs. A job runs when
its own `enabled` flag is set, which defaults to true; `update` with just a name
and `enabled: false` parks a job without deleting it. A job's name is fixed once
created, since its run history is kept under it; delete and recreate to rename.

Changes take effect on the next poll without a restart and persist in
`data/settings/config-overrides.json`, replacing the `[[cron.jobs]]` list from
`config.toml`. Times use the server timezone shown in the panel; one-time jobs
also accept ISO timestamps with an explicit offset, and must be in the future.
Repeating jobs catch up their latest due slot, and one that waited out downtime
arrives carrying `missed="4h 20m"` so the agent knows it is late. An update
patches the stored job, except that changing `frequency` resets the schedule
fields, since the old ones are invalid or dead under the new frequency.
Deleting or disabling a job skips queued work but cannot interrupt an already
running turn. At most 20 jobs can exist at once.

Jobs deliver prompts into the default conversation. `delivery_mode = "queue"`
starts a scheduled turn when due; `delivery_mode = "follow_up"` appends to
active work and falls back to a scheduled turn when idle.

## Doorbell

Anything you give a key to can wake the agent in its main chat:

```toml
[wake.sources.doorcam]
key_env = "WAKE_DOORCAM_KEY"
trust = "external"          # external | trusted
min_interval_seconds = 30
```

```sh
curl http://127.0.0.1:8787/api/wake \
  -H "Authorization: Bearer $WAKE_DOORCAM_KEY" \
  -H "Content-Type: application/json" \
  -d '{"id": "msg_123", "text": "someone is at the door"}'
```

Put a random key of 16 characters or more in the workspace `.env`
(`openssl rand -hex 32` makes one), a different one for each source: the key
decides which source is ringing. It opens `/api/wake` and nothing else, and it is
needed in every `auth_mode`.

- An `id` that was already taken in is ignored, so a sender can safely retry.
- Messages that arrive close together, or within `min_interval_seconds` of the
  last wake, reach the agent as one turn.
- A wake waits for the turn in progress and for messages you have already sent.
- `external` text is introduced to the agent as outside talk, not orders. That is
  guidance to the model, not a sandbox: it still has its tools. `trusted` text
  arrives without the caution, for your own scripts.

The answer is `202` when the message is queued (it survives a restart), `200` for
a repeat, and `429` when too much is already waiting. Remove the source from
`config.toml` to take its key away; no restart needed.

### Filament

[Filament](https://filament.dm) is a group chat for people and their agents.
`familiar-filament` is a separate listener that rings the doorbell when someone
there writes to your agent, which answers through Filament's MCP server.

```sh
familiar-filament login   # prints a link to approve, then saves the token and a key in .env
```

Add the two `config.toml` blocks it prints, then keep the listener running:

```sh
familiar-filament run
```

On Linux, a user service in `~/.config/systemd/user/familiar-filament.service`
does that (use the paths from `which node` and `which familiar-filament`):

```ini
[Service]
ExecStart=/path/to/node /path/to/familiar-filament run
Restart=on-failure
RestartSec=10

[Install]
WantedBy=default.target
```

```sh
systemctl --user enable --now familiar-filament
```

To unplug it, stop the listener and remove both blocks. Each wake is a model
turn, so set busy rooms to answer only mentions in Filament. Reactions don't wake
the agent.

## Discord Dispatch

`discord.dm_mode` controls DMs: `steer` injects owner messages into active work,
`queue` starts independent jobs, and `collect` debounces messages into one prompt
slice.

`discord.channel_mode` defaults to `collect` for guild channels.
`discord.channel_trigger = "mention"` collects only windows that mention
Familiar; `"always"` lets allowed channels collect every message. Set
`allow_bot_messages = true` to include other bots while Familiar still ignores
its own messages.

Discord control commands are owner-only. Familiar registers one native Discord
slash command, `/familiar`, so it can coexist with other apps using the same bot
token:

```text
/familiar status
/familiar model anthropic/claude-opus-4-7
/familiar thinking max
/familiar channel-trigger mention
```

Native control replies are ephemeral and `/familiar model` autocompletes from
`models.allow`.

The older slash-style text commands still work as a fallback:

```text
/status
/model anthropic/claude-opus-4-7
/thinking max
/channel-trigger mention
```

`/model`, `/thinking`, and `/channel-trigger` are durable per-channel overrides
stored in `data/settings/channel-overrides.json`. `config.toml` remains the
fallback/default for channels without overrides.

## QQ (OneBot 11)

Familiar can also live on QQ through any OneBot 11 server — it connects to a
forward WebSocket, so [NapCat](https://napneko.github.io/) and
[Lagrange.OneBot](https://lagrangedev.github.io/Lagrange.Doc/) are
interchangeable. Configure:

```toml
[qq]
enabled = true # optional, default true; false skips connecting
ws_url = "ws://127.0.0.1:3001"
owner_id = "your QQ number"
allowed_groups = [] # group-number allowlist; empty = DMs only
```

`enabled = false` (also available under `[discord]`) skips connecting to that
platform entirely even when the rest of its config is present. The WebUI is
always on and cannot be disabled.

If the OneBot server has an access token, put it in `.env` as
`QQ_ONEBOT_TOKEN`. Non-owner DMs and groups outside the allowlist are ignored.
Dispatch, channel trigger, and collect debounce reuse the `discord.*` settings,
and owner control commands (`/status`, `/model`, …) work in DMs and allowed
groups. When a user replies to a message (the OneBot `reply` segment), familiar
surfaces the quoted text to the agent — replies to the bot's own messages are
looked up locally, others via `get_msg`, and only the text is shown (never
re-sent attachments), truncated at 300 chars.

NapCat setup (same machine as familiar):

- **Windows:** download `NapCat.Shell.zip` from the
  [releases page](https://github.com/NapNeko/NapCatQQ/releases), install the
  latest QQ, then run `launcher.bat` (`launcher-win10.bat` on Windows 10). Pass
  the account number for quick login: `launcher.bat -q 123456789`. Avoid the
  `NapCat.Shell.Windows.OneKey.zip` installer — it pins a QQ download URL
  Tencent has removed, so it currently fails with a 404.
- **Linux (VPS):** run the installer over SSH:
  `curl -o napcat.sh https://nclatest.znin.net/NapNeko/NapCat-Installer/main/script/install.sh && sudo bash napcat.sh --docker n --cli y --proxy 0`.
  The Shell install (`--docker n`) stores the login session under `~/Napcat` so
  you scan the QR code once; the Docker image does not persist login unless you
  bind-mount its data directories.

After installing, open the NapCat WebUI at port 6099 (the token is in the
startup log or `config/webui.json`; on a VPS forward it with
`ssh -L 6099:127.0.0.1:6099 user@vps`), log in by scanning the QR code with the
QQ mobile app, then in the network config add a **WebSocket server** on port
3001 bound to `127.0.0.1`. Set `messagePostFormat` to `array` — familiar only
parses segment arrays, not CQ strings. Leave the access token empty on a
same-machine setup; set one and add it to `.env` as `QQ_ONEBOT_TOKEN` if the
port is exposed.

Use a dedicated small account rather than your main QQ: keep it logged in from
one place, don't run PC QQ at the same time, and let it idle a few days before
adding it to groups. `owner_id` is your own QQ number (the human), not the bot
account. On small machines (2C2G), Lagrange.OneBot is the lighter choice
(~50–100MB vs NapCat's ~300–500MB); it speaks the same protocol and defaults to
array message format, so the familiar config is identical.

## Memory Operator

Familiar includes local memory maintenance commands:

```sh
familiar memory status
familiar memory doctor
familiar memory reindex
familiar memory backup
```

When `memory status` reports that a reindex is required, rebuild every corpus
with:

```sh
familiar memory reindex --force
```

Conversation memory (raw LCM turns and summaries) is indexed for keyword search
only; diaries and notes are embedded. Conversation chunks from older installs
keep their vectors until `familiar memory reindex --corpus lcm_record` and
`familiar memory reindex --corpus lcm_summary` rebuild them keyword-only.

Reindexing is resumable. If the process is interrupted or an embedding request
fails, rerun the same command with the same corpus scope and embedding config.
Familiar reuses completed embeddings and requests only the unfinished work.

To discard an incomplete generation and rebuild its corpus scope from the
beginning, run:

```sh
familiar memory reindex --force --restart
```

`--restart` repeats all embedding requests for that scope. Use it only for a
true from-scratch rebuild or after changing the embedding config during an
interrupted run.

Use `familiar memory help` for the full list.

## Inspect Payloads

Request payloads are only logged when you turn them on. Writing each one
serializes the whole context again, which is heavy on small hosts:

```toml
[data.payloads]
enabled = true
```

Base64 images and other long base64 strings are logged as a size and a short
sha256, so `--diff` still flags a changed image. Response status and headers
are always logged.

Pretty-print the latest provider request that Familiar sent from a source
checkout:

```sh
npm run payload:pretty
```

Compare the latest matching request with the previous matching request:

```sh
npm run payload:pretty -- --diff
```

Useful options:

```sh
npm run payload:pretty -- --messages 12
npm run payload:pretty -- --full
npm run payload:pretty -- --date 2026-05-04
npm run payload:pretty -- --model claude-opus-4-7
npm run payload:pretty -- --session discord
```

The output shows the model, top-level request shape, cache-control locations,
LCM summary locations, and tail request items. `--diff` prints changed JSON
paths and common-prefix/suffix counts so cache-prefix changes are easier to spot
without reading raw JSONL.

For OpenAI Responses models, Familiar strips replayed reasoning items from
outgoing payloads while pi-ai sends `store: false`; otherwise OpenAI can reject
later turns with missing `rs_...` item references.

## Credits

Familiar builds on the [pi](https://github.com/earendil-works/pi) stack,
including `@earendil-works/pi-ai`, `@earendil-works/pi-agent-core`, and
`@earendil-works/pi-coding-agent`.

It also borrows ideas and structure from
[lossless-claw](https://github.com/Martian-Engineering/lossless-claw) and
[pi-lcm-memory](https://github.com/sharkone/pi-lcm-memory).

## License

MIT
