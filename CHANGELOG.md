# Changelog

## 1.8.3 - 2027-01-02

### Changed

- Drop the project's codename from the seeded `HEARTBEAT.md`. Existing workspaces keep their own copy.

### Fixed

- Update `ws`, the WebSocket library, to 8.23.4, past flaws that could let the other end of a connection crash Familiar or run it out of memory.

## 1.8.2 - 2027-01-02

### Added

- Let outside things wake the agent. `POST /api/wake` takes an id and a text from any source with a key under `[wake.sources]`, and starts a turn in the main chat, where the WebUI marks it with a bell. Each source has its own key, repeats are ignored, bursts become one wake, and a wake waits until the agent is done with you. Text from `external` sources is marked as outside talk, not orders.
- Choose the language you speak on voice calls, under "on a call" in the WebUI's voice settings or with `web.voice_language`. `auto`, the default, names no language and lets ElevenLabs work it out, as before; `en` tells it to expect English. A change applies from your next call.

### Changed

- Voice calls now hear you with ElevenLabs' Scribe v3 Live instead of Scribe v2 Realtime. It judges from your words whether you've finished, so a complete sentence is answered sooner, and a pause mid-thought gets 2 seconds instead of 1.2 before the agent takes its turn.
- `/new` keeps every summary by default: `memory.lcm.new_session_retain_depth` is now `0` instead of `2`. A config that sets it keeps its own value; set it above `max_summary_depth` for a blank start.
- `/new` no longer leaves copies of the deleted messages stored beside the summaries it keeps. Copies already stored are removed the first time this version starts.
- Update pi to 1.11.0. Claude Opus 5.6, Claude Sonnet 5.6 and Gemini Helium join the model catalog, and `gemini-flash-latest` and `gemini-flash-lite-latest` get their own thinking levels and prices.
- When the agent directly calls a tool only codemode scripts can reach, the error now shows how to call it from a script instead of saying the tool wasn't found.

### Fixed

- Open the session after `/new` with the summaries it keeps. They used to stay searchable but never reached the new session, whatever `new_session_retain_depth` said.
- Clear the WebUI's context ring as soon as you start a new chat, instead of showing the last session's numbers until the next reply.
- Start again after a power cut or crash that damages the end of a chat log. Familiar used to exit on the unreadable line at every start; it now logs and skips it, and writes the next record on a line of its own. An unreadable `scheduler/cron-state.json` no longer stops startup either: the scheduler starts from empty state, and the file is now flushed to disk before it replaces the old one.
- Lower the WebUI's room bar on phones toward the home indicator, so it and the composer no longer sit so high on the screen.

## 1.8.1 - 2026-12-19

### Added

- React to messages with an emoji in the WebUI chat. The agent gets a `react` tool and puts one emoji on any of your messages: each message in its prompt now ends its header with a short `#id` to name it by. You react to its replies by long-pressing one on a phone, where the strip also offers copy, or with the face that shows beside the reply on hover (next to its name in letters, centred beside its first bubble in texts). Six emojis are a tap away, and + takes any other from your keyboard or the system emoji panel. Tap your reaction to change it; picking the same one takes it back. Your reactions don't wake the agent. It hears them as a note at the start of its next turn, quoting the start of each reply. Discord and QQ chats don't get the tool.

### Changed

- Update pi to 1.10.0. Closing a stdio MCP server, when you turn it off or restart, now gives up after a few seconds instead of hanging when the server's launcher left a process behind, and codemode scripts find a tool even if they get its name's case or punctuation slightly wrong.

### Fixed

- Make the WebUI's copy buttons work when it's opened over plain http, such as at a LAN address, where browsers offer no Clipboard API.
- Stop a WebUI bubble from opening on an empty line when you send words under a meme.
- Remove the last reply's retry, edit and delete row as soon as you send, instead of leaving a gap until the next reply starts.

## 1.8.0 - 2026-12-18

### Added

- Show the WebUI conversation as texts: every paragraph becomes its own bubble, on both sides, like a phone's messages. Lists and code blocks stay whole, and photos, link cards, code, quotes and tables sit on the page without a bubble. Switch between letters (the page as before) and texts in quick settings or the new appearance tab in settings, where their bubbles come in paper, oat, sage, moss or clay. The choice is kept per device.
- In texts, a reply that arrives while you watch comes out one bubble at a time behind a typing mark, at a typing pace however fast the model writes. History still shows whole.

### Fixed

- Stop WebUI code blocks from showing a tinted band behind each line.

## 1.7.0 - 2026-12-17

### Changed

- Index conversation memory (raw LCM turns and summaries) for keyword search only, so recording a turn or a summary no longer sends an embedding request. Diaries and notes are still embedded for ambient and semantic recall. Older installs keep their conversation vectors until `familiar memory reindex --corpus lcm_record` and `--corpus lcm_summary` rebuild them.
- Read meme links from any image host. Each line in the memes skill is now `name — link` with a full URL (an em dash, en dash, or hyphen works), instead of a catbox suffix. Existing workspaces keep their seeded memes skill, so its lines need the `https://files.catbox.moe/` prefix added.
- Stop logging provider request payloads by default. Writing each one serialized the whole context again, which could run Node out of memory on small hosts. Set `enabled = true` under `[data.payloads]` to turn them back on for `npm run payload:pretty`. When on, base64 images are logged as a size and a short sha256, and records are written one at a time. Response status and headers are still always logged.
- Update pi to 1.9.0. Provider streams retry more transient failures (dropped connections, Anthropic `api_error` mid-stream, gateway errors), OpenRouter no longer ends a turn silently after reasoning-only output, and MCP stdio servers no longer leave helper processes behind.
- Generate OpenRouter images through pi's own `openrouter-images`, which now speaks OpenRouter's Image API like Familiar's did and also reports image cost and usage. An OpenRouter base URL set under `[models.base_urls]` needs its `/api/v1` path.
- Codemode scripts look tools up with `api()`: a namespace's tools, tools by name with their whole docs, or a search. `searchTools()` and `describeTool()` still work. The listing and search are pi-codemode's, so codemode and `tool_search` rank tools the same way, and MCP servers are summarized by one line of their instructions.
- Keep MCP tools whose parameter names providers reject (such as `$vectorSearch`) out of requests, where they would fail every call; codemode scripts still reach them.

### Fixed

- Summarize memory with OpenRouter variants like `:floor` the way their base model takes them: they now share its context window, output limit, and reasoning levels, so LCM no longer asks them to turn off reasoning they can't turn off.
- Stop LCM summaries from being cut off at the output limit. Summary requests no longer cap output tokens, which reasoning models spent on thinking before the summary was done; the prompt still asks for the target length and the summary is still trimmed to it. A summary that does stop at the limit is retried later instead of being stored cut off.

## 1.6.3 - 2026-11-25

### Added

- Accept every OpenRouter provider-routing field under `[models.openrouter_routing]`, including `sort`, `only`, `ignore`, `quantizations`, `max_price`, and the throughput and latency preferences, checked against pi's routing schema. OpenAI-compatible OpenRouter models now hand their routing to pi; Claude models on OpenRouter's Anthropic endpoint still get it from Familiar.
- Accept `compat` on custom providers for every API pi has compat settings for, not only Anthropic Messages. Keys are pi's field names in snake_case and are checked against pi's schema for the provider's `api`; for example, `supports_developer_role = false` sends the system prompt with the `system` role to OpenAI-compatible servers that reject `developer`.

### Changed

- Require Node.js 24 or newer, and run CI and release builds on it.
- Hide the phone room bar while typing, so the composer sits on the keyboard, and stop autofocusing the composer on touch devices.
- Type-check the WebUI with TypeScript 7, keeping TypeScript 6 beside it for typescript-eslint, and move its lint tooling past the minimatch advisory.

## 1.6.2 - 2026-11-18

### Added

- Show the agent's browser live in web chat, under the turn that used it, while an [agent-browser](https://github.com/vercel-labs/agent-browser) session is open. Step in to click, scroll, and type in the page yourself, with an address bar and back, forward, and reload, for logins, payment forms, and CAPTCHAs; works with local Chrome and Browser Use.
- Copy the latest reply's words from its action row in web chat.

### Changed

- Show the latest reply's actions as icons only, hidden until the reply is hovered, or tapped on a phone; the reply's left rule grows to take them in.
- Upgrade pi to 1.5.2, and patch the vite, undici, zod, and fast-xml-parser advisories.

### Fixed

- Stop OpenRouter, NVIDIA NIM, and OpenCode requests from being attributed to pi.dev.

## 1.6.1 - 2026-11-13

### Added

- Keep stretches of a conversation as clippings on the library shelf. "keep" on the latest reply picks a span; clippings keep words and thoughts, drop tool calls, and copy media in so it outlives retention. The shelf gains a "kept from the talk" section, a moments filter, and search; an open clipping can be named, given a note, and brought back to the talk as a quoted chip.
- `keep_moment` tool, so the agent can keep a stretch of the talk as their own clipping by quoting where it starts (and optionally ends). Voice calls don't get it.
- Scroll back through older turns in web chat, up to 200, and jump back to the latest with a floating arrow that marks new arrivals.

### Changed

- Fold a tool-calls block by clicking anywhere inside it, ignoring clicks on buttons, step output, and text selections.
- Fit the four reply actions on one row on phones, and stack multi-paragraph blockquotes.
- Fold `send_file`'s shortened description onto one line.

### Fixed

- Keep the cron sheet's date and time fields inside it on iPhone, and stop the sheet from scrolling sideways.
- Follow a streaming reply in a thread that was empty until its first turn.

## 1.6.0 - 2026-10-20

### Added

- Keep MEMORY.md short, with details in topic notes under `memories/notes/`. Notes are indexed so `memory_recall` finds them, and ambient recall now searches them alongside diaries.

### Changed

- Raise inbound attachment limits to 100MB per file and 128MB per message.
- Drop an MCP tool's own server name from its prefixed name, so `github_create_issue` on a server named `github` becomes `mcp__github__create_issue`. The match treats `-` and `_` alike.
- Run the agent's bash without the keys loaded from the workspace `.env`, so commands like `env` can't print API keys into transcripts and payload logs. MCP servers still inherit them.

### Removed

- Remove the built-in `browser` tool, its `[browser]` config section, the installer's browser-helper options, and `familiar upgrade --with-opencli`. Browser control now comes from [agent-browser](https://github.com/vercel-labs/agent-browser) added as an MCP server; see the README's Browser section.

### Fixed

- Keep memory use bounded on busy chats: drop messages LCM summaries already cover, cap requests to the context budget even with LCM off, and stop reading every chat log and transcript into memory at startup.
- Keep `tool_search` from offering MCP tools that codemode scripts already reach while codemode is pinned.
- Stack the cron editor's date and time fields on phones, so the time no longer runs past the sheet edge.

## 1.5.2 - 2026-10-14

### Added

- Choose the audio and video understanding models from the web settings.

### Changed

- Upgrade pi to 1.2.0. MCP tool results in code mode now spell out their own type instead of relying on shared MCP types, and OpenRouter catalogs narrow to the models the key may use.
- Call OpenRouter's dedicated Image API for `image_gen`, so newer image models such as FLUX.3 are reachable.
- Fold derived attachment text in chat behind an expand toggle; voice transcripts stay open behind the transcribed pill.
- Show a first-frame poster and the clip length on video attachments.

### Removed

- Drop the chat-completions image route and the recovery of images from reply text that came with it. `openrouter-images` now means OpenRouter's Image API, and models it does not list no longer work through OpenRouter.

### Fixed

- Keep a newly created recurring cron job from firing on a slot that passed before it existed.

## 1.5.1 - 2026-10-06

### Changed

- Leave the `tts` tool out of voice call sessions, since a call already speaks every word the agent writes.
- Tell the agent in the `tts` result that a voice note can be the whole reply, so it can send one alone with the silent marker.

### Fixed

- Show TTS audio on a web turn that sent a voice note and then stayed silent, instead of dropping it as "stayed quiet".
- Keep bundled skills the agent deleted, such as the one-time `inkbox-setup`, from being restored by `familiar init` on upgrade.
- Keep the request path out of the web error log's format string, so a path containing `%s` or `%o` can't garble the log.

## 1.5.0 - 2026-10-04

### Added

- Pick the TTS voice in WebUI settings from a searchable list of the voices your ElevenLabs or Cartesia key can use, or paste an id by hand.
- Keep documents the agent sends with `send_file` on the library shelf under `data/library/kept`, one entry per source file, so a resent edit updates it. They don't expire with generated media, and each card shows a peek: a live thumbnail for pages, opening lines for markdown, text, csv and json.

### Changed

- Align MCP and codemode with upstream pi 0.99. MCP servers take an `exposure` (`codemode` by default, `codemode-deferred`, `deferred`, or `direct`) in place of `deferred`, and their tools are named `mcp__<server>__<tool>`. The codemode description lists tool declarations grouped by server within a 3000-token budget, and scripts get `searchTools()` (BM25), `// @options` for output budget and timeout, and MCP results as the whole `CallToolResult`. `load_tools` is replaced by `tool_search`, which ranks with the same BM25 search.
- Upgrade pi to 1.0.2. Codemode scripts that print past 16 Mi characters or 100000 outputs now fail instead of exhausting host memory, and reading a missing member of `tools` throws instead of returning `undefined`.

### Fixed

- Answer malformed URLs, bad Host headers and failed handlers with 400/500 instead of crashing the daemon.
- Exit when a CLI command fails, so the service manager sees startup failures instead of a half-alive process.

### Breaking

- Replace `deferred` with `exposure` on `[mcp.servers.*]` in `config.toml`; the old key is rejected at startup. `deferred` flips saved from the WebUI in `mcp-servers.json` are ignored, so servers fall back to `codemode` until set again.

## 1.4.0 - 2026-09-30

### Added

- Add a built-in `codemode` tool: the agent writes JavaScript in a QuickJS sandbox that calls any enabled tool, deferred MCP tools included, and only its printed output and return value reach context. It defaults to pinned and is configurable like other built-ins.
- Add a one-time `inkbox-setup` skill and an Inkbox inbox check in `HEARTBEAT.md`, skipped when Inkbox isn't set up.

### Changed

- Move MCP onto the upstream `pi-mcp` client. Embedded resources in tool results are now kept instead of dropped.
- Upgrade pi to 0.99.1.
- Default TTS to `eleven_v4` and `eleven_v4_turbo` for calls, sending only stability and similarity voice settings to v4 models.
- Log loaded persona file names and the skill roster at startup and on `/reload` instead of the full system prompt.

### Fixed

- Record each conversation turn in LCM once, from the agent's messages, instead of twice with mismatched keys. A turn's closing reply is saved before a reset.
- Compact the oldest contiguous raw run in LCM, so older messages are no longer stranded between summaries or summarized in tiny passes.
- Drop MCP tool removals whose declaration was condensed away, fixing Anthropic `tool_reference_unresolved` errors in long sessions.
- Keep `image_gen` reference order when mixing attachment IDs and paths.

### Breaking

- Remove `memory.lcm.prompt_aware_eviction_enabled`. Delete it from `config.toml`, since unknown `memory.lcm` keys are rejected.
- Remove `persona.inner`. `INNER.md` is no longer loaded into the prompt.
- Remove the `familiar memory backfill` command.

## 1.3.0 - 2026-09-24

### Added

- Add a built-in `send_file` tool so the agent can send any file it made (HTML, SVG, PDF, slides, documents) as an attachment on its reply in the WebUI and Discord. QQ still delivers only images and audio.
- Show sent files as cards in WebUI chat. HTML pages and PDFs open in a full-screen viewer, and other files download under their own names.

### Changed

- Refine LCM summarization across leaf and condensed levels, with a separate `memory.lcm.condensed_target_tokens` setting for merged summaries.

### Fixed

- Stop stale Web push subscriptions from accumulating when a device changes endpoints.
- Let the Web push toggle recover when iOS leaves subscription requests pending, and explain when plain HTTP prevents notifications.

## 1.2.2 - 2026-09-24

### Changed

- Identify recalled diary entries as the agent's own diaries in ambient memory context.

### Fixed

- Let the configured LCM summary model fall outside `models.allow` while still validating its provider settings.
- Log unexpected Web API errors on the server and return a generic error to clients; keep validation errors specific.

## 1.2.1 - 2026-09-23

### Changed

- Identify cron jobs by name in configuration, the built-in `cron` tool, and the WebUI. Cron fires now appear as labeled events in WebUI chat.
- Disable one-time cron jobs after they fire and remove deleted jobs from the run history shown in settings.

### Fixed

- Keep identical results from parallel tool calls distinct in conversation memory, so neither result is lost.

### Breaking

- Rename `id` to `name` in existing `[[cron.jobs]]` entries and saved cron overrides. For the `cron` tool, put `name` inside `job` when creating a job and beside `action` when updating or deleting one.
- Cron run-state slot keys have changed. An enabled recurring job may fire once more after upgrading.

## 1.2.0 - 2026-09-23

### Added

- Manage cron jobs from the built-in `cron` tool and the WebUI, including create, update, delete, enable/disable, one-time, hourly, daily, weekly, and monthly schedules.
- Report delayed cron fires as missed and keep runtime changes synchronized without a restart.
- Let MCP servers rest from the WebUI while retaining their configuration for quick reactivation.
- Rebuild the Makings room and restore its phone carousel, with new ink textures and bounded audio waveforms.

### Changed

- Refresh model catalogs and Claude OAuth request headers.
- Redesign the cron jobs settings panel with sentence-style schedules, inline status, and responsive dialogs.
- Remove the global `cron.enabled` switch; each job now controls whether it runs, and cron polling continues so jobs added at runtime are picked up.

### Breaking

- Remove `cron.enabled` from configuration. Remove it from existing `config.toml` files; individual `cron.jobs[].enabled` values now control scheduling.

## 1.1.2 - 2026-09-22

### Added

- Let heartbeat and scheduled turns receive kept voice calls that have not yet reached the main conversation. Record delivery so later typed messages do not repeat those call notes, including after a restart.

### Changed

- Send heartbeat and cron prompts as user turns again, while keeping call and ambient diary notes as system messages where supported.

### Fixed

- Prevent Anthropic request errors from misplaced system notes by combining consecutive notes and using user text when no preceding user turn is available.
- Keep Anthropic prompt-cache breakpoints on stable content when ambient recall is combined with other notes or followed by an effort directive.
- Preserve notes passed to follow-up messages instead of dropping them.

## 1.1.1 - 2026-09-21

### Added

- Configure built-in tools from WebUI settings as pinned, loadable through `load_tools`, or off, with a temporary pause that lasts until restart.
- Keep the screen awake during voice calls and voice-message recording on supported browsers, reacquiring the wake lock when the page becomes visible again.

### Changed

- Upgrade the pi dependency set to `0.86.0` and adopt its transcript-based system prompts and tool declarations.
- Send heartbeat, scheduled-task, kept-call, and ambient diary context as separate system notes where supported. Keep ambient recall ephemeral and separate from typed messages.
- Redesign WebUI settings with flat panels and ruled rows across model, tools, MCP, memory, voice, channels, and device controls.

### Fixed

- Refine the audio play glyph and reduce the size of the agent voice-message pill.
- Correct the README login example to use OpenRouter.

## 1.1.0 - 2026-09-19

### Added

- Connect native MCP servers over stdio or Streamable HTTP through `[mcp.servers]`, with configurable commands, environment variables, URLs, and headers.
- Load MCP tools on demand with `load_tools` by exact name or search query. Tools are deferred by default; set `deferred = false` to include a server's tools in every request. Loaded tools are restored from conversation history and removed from request context once their load markers and calls are compacted away.
- Manage MCP servers from a new WebUI settings tab: see each server's status, available tools, and tools loaded in the current chat; change deferred loading; reconnect servers; and add or remove WebUI-managed servers without a restart. WebUI additions and loading preferences live in `data/settings/mcp-servers.json`, with `${NAME}` references resolved from the environment at connect time. Servers defined in `config.toml` remain managed there.

### Changed

- Simplify heartbeat prompts by removing the redundant `idle_minutes` attribute while retaining the readable idle duration.
- Unify the WebUI palette and display fonts, including dialogs rendered outside the main rooms, and remove unused theme styles and font downloads.

### Fixed

- Render silent WebUI turns consistently after tool use, keeping tool activity visible above the quiet notice and hiding actions for marker-only text.
- Reject simultaneous skill imports targeting the same folder instead of allowing their files to overwrite each other.

### Maintenance

- Remove unused UI components and consolidate shared clocks, audio handling, diary loading, reader note updates, and error displays across chat and the other rooms.
- Reuse a shared JSON settings store for config overrides, added models, and MCP servers, and share the write queue used for reader notes.

## 1.0.3 - 2026-09-17

### Changed

- Give chat heartbeat notices, conversation resets, and errors distinct visual treatments, and stream heartbeat notices into the chat as they occur.
- Redesign the devices settings page with responsive device cards and phone-friendly sign-out controls.
- Refresh the maskable app icon for improved display.

### Fixed

- Match the mobile page background to the open media viewer, including the iOS status-bar area.
- Keep the reader notes drawer header below the iPhone Dynamic Island and other top safe areas.

## 1.0.2 - 2026-09-16

### Fixed

- Keep reader controls hidden on mouse movement and pause automatic hiding while reading controls or the margin are open.
- Adapt chat shelves to tablet orientation, using a compact column in landscape and a floating drawer on narrower tablets.
- Keep settings pill controls inside their cards on mobile.
- Match the mobile page background to the visible voice or makings room, including the iOS status-bar area.
- Show the meme picker button background only on hover.

## 1.0.1 - 2026-09-16

### Fixed

- Tell voice calls not to reach for the `tts` tool; spoken replies are already synthesized from plain text.

## 1.0.0 - 2026-09-16

### Added

- Add reader margin threads for discussing words, paragraphs, and pages with the companion, plus a filterable notes drawer and note export.
- Run voice calls in their own sessions, opening with the latest 10 main-chat messages by default. Keep a transcript or summary in the chat, or discard the call; completed calls appear as distinct chat entries.
- Add a contact card for editing your nickname, context usage breakdowns, unread keepsake markers, and direct voice-message sending from the recording bar.

### Changed

- Redesign the WebUI across chat, diaries, skills, keepsakes, makings, settings, library, reader, and voice calls, with refreshed branding and desktop and mobile layouts.
- Replace README screenshots with an interface tour and correct CI caching to use the published npm shrinkwrap.

### Fixed

- Wait for memory retention to finish before acknowledging conversation resets, surface failures, and log reset results.
- Correct Safari composer positioning, touch hover behavior, sticker layouts, text contrast, and full-screen iOS PWA backgrounds.
- Update the WebUI lockfile past the Browserslist security advisory.

### Breaking

- Remove `web.voice_call_mode` and the push-to-talk call mode. Remove that setting from existing configuration; use `web.voice_context_messages` to set opening context and `web.voice_keep` (`ask`, `transcript`, `summary`, or `discard`) to choose what a finished call retains.
- Replace the reader annotation format with margin threads. Existing `data/books/<book-id>/marginalia.json` files are incompatible and are not migrated. Before upgrading, stop Familiar and move those files to a backup location outside the books directory; the reader starts with empty annotations. Use your configured data directory if it differs from `data`.

## 0.10.3 - 2026-09-04

### Added

- Configure OpenRouter provider ordering and fallback behavior for built-in and custom models across Anthropic Messages and OpenAI-compatible requests, with provider/model overrides.
- Add WebUI support for custom model IDs from built-in providers.

### Fixed

- Keep WebUI context details open during pointer interactions and refresh token usage after completed replies.

### Changed

- Bump the pi dependency set to `0.85.0` and require Node.js `22.19.0` or newer.

## 0.10.2 - 2026-08-31

### Fixed

- Persist `/new` conversation resets across restarts while keeping `/stop` as a history-preserving interruption.
- Show WebUI context usage for single-session workspaces and expose token details from the context indicator.

## 0.10.1 - 2026-08-29

### Changed

- Allow voice calls to use a separate ElevenLabs realtime TTS model configured independently from attachment TTS.

## 0.10.0 - 2026-08-28

### Added

- Add real-time WebUI voice calls with continuous and push-to-talk input modes, using ElevenLabs speech-to-text and text-to-speech.
- Add interactive `familiar login` and `familiar logout` commands with workspace-stored provider credentials.

### Changed

- Route agent and memory requests through the shared model runtime and bump the pi dependency set to `0.84.3`.

### Fixed

- Recover browser push subscriptions after endpoint rotation or foreground restoration.
- Keep WebUI settings from overflowing horizontally.

## 0.9.6 - 2026-08-24

### Added

- Render QQ JSON share cards as readable title, description, and URL text for the agent.

### Fixed

- Keep model errors visible in the WebUI without sending them as replies to Discord, QQ, or scheduled destinations.
- Separate quoted QQ message text from the user's reply with clear spacing.

## 0.9.5 - 2026-08-23

### Fixed

- Route QQ voice records through `get_record`, prefer returned base64 audio, and use a stable MP3 attachment name.
- Remove the animated sheen from active WebUI event titles.

## 0.9.4 - 2026-08-23

### Added

- Transcribe inbound QQ voice messages and send generated audio replies back as QQ voice messages.
- Surface quoted QQ reply text to the agent while keeping quoted attachments out of the prompt.

### Fixed

- Accept QQ record audio returned as a local file path and reject unsupported non-HTTP record URLs clearly.
- Keep WebUI event-stream status and active-step indicators coherent while replies are running or complete.

## 0.9.3 - 2026-08-22

### Added

- Add WebUI controls for Discord and QQ reply modes, channel triggers, and collect debounce timing.

## 0.9.2 - 2026-08-22

### Added

- Add WebUI toggles for enabling or disabling Discord and QQ connections, with changes applied after restart.

### Fixed

- Restore steer-mode interruptions for the shared owner conversation across WebUI, Discord, and QQ.
- Use each subscriber's HTTPS origin as the Web Push VAPID subject so Apple push endpoints accept notifications.

## 0.9.1 - 2026-08-21

### Changed

- Share a single owner conversation across every platform. Discord DMs, QQ private messages, and the WebUI now resolve to one session, so the companion keeps one continuous thread with its owner across devices. Group channels stay per-platform.
- Keep Main Chat first in the session list and always the default, instead of shifting with `default_platform`.

### Breaking

- The owner conversation moved to a shared session, so **existing Main Chat history no longer appears in Familiar**. Previous per-platform DM logs stay on disk under `data/chat/` and can still be read, but the companion starts the shared session empty. Before upgrading, ask your companion to write down anything from recent conversations it wants to keep — diaries and memories are stored separately and carry over untouched, but the unwritten context of the current conversation does not.

## 0.9.0 - 2026-08-21

### Added

- Add an optional QQ platform through OneBot 11, compatible with NapCat and Lagrange, including private messages, group messages, mentions, and image attachments.
- Add Web Push notifications for completed WebUI replies, with persistent per-device subscriptions and a settings toggle.
- Generate images through a provider's native image endpoint: `openai-images` (`/images/generations` and `/images/edits`, also used by xAI and OpenAI-compatible gateways) and `google-images` (`models/{id}:generateContent`), alongside the existing OpenRouter shape.

### Changed

- Replace the single `image_gen.api` setting with an `[image_gen.apis]` table keyed by provider or `provider/model`, so the primary and fallback image models can use different endpoints. Endpoints and credentials keep coming from `models.base_urls` and `models.api_key_envs`, and a base URL that already has a path is used as written.
- Make platforms independent so Familiar can run WebUI-only or combine WebUI, Discord, and QQ sessions while sharing memory and conversation state.
- Add explicit `enabled` switches for Discord and QQ, plus `default_platform` for heartbeat and scheduled delivery.
- Accept audio transcription from any OpenAI-compatible endpoint through configurable provider, model, base URL, and API key settings.
- Make OpenCLI upgrades opt-in with `familiar upgrade --with-opencli`, and report the installed version transition plus restart hint after upgrades.
- Bump the pi dependency set to `0.84.2`, bringing upstream request retries, provider compatibility fixes, OpenAI Responses namespace preservation, and a native Mistral HTTP transport.

### Fixed

- Clean expired inbound media and derived attachments across the entire attachments directory.

## 0.8.2 - 2026-08-12

### Added

- Add an `mcporter` skill with setup and command examples for calling configured MCP servers from the CLI.

### Changed

- Bump the pi dependency set to `0.84.1`, adding Qwen Token Plan Individual and Baseten provider support plus upstream authentication, streaming, and tool-validation fixes.

### Fixed

- Recover stale per-channel chat leases after crashes or restarts while preserving exclusive ownership by a running Familiar process.
- Detect the active pointer type for WebUI send-key behavior so touchscreen laptops used with a mouse keep desktop Enter handling.
- Update Discord and WebUI dependencies past `undici` and `nanoid` security advisories.

### Breaking

- Remove the one-time memory migrations shipped in 0.8.0. If upgrading from a version below 0.8.0, install and start 0.8.0 or 0.8.1 first, run `familiar memory reindex --force`, and only then upgrade to 0.8.2.

## 0.8.1 - 2026-07-26

### Fixed

- Keep reader page attachments aligned to the actually visible text so long opening paragraphs no longer lose text at the top of the captured page.
- Apply live changes to `memory.lcm.new_session_retain_depth` on the next `/new` session rotation without requiring a restart.
- Reject EPUB stylesheets containing HTML comment openers and update PostCSS past its source-map path traversal advisory.

## 0.8.0 - 2026-07-26

### Added

- Add a shared EPUB library and paginated WebUI reader with durable reading state, annotations, and book-scoped conversations.
- Let reader margin messages attach the visible page or selected passage with chapter and offset citations.

### Changed

- Preserve sanitized publisher styles, separate EPUB navigation contents from the reading spine, and adapt supported ornaments to reader themes.
- Make memory reindexing resumable across interruptions, with transient embedding retries, concurrent-run protection, and `--restart` for deliberate clean rebuilds.
- Bump the pi dependency set to `0.82.1`, bringing refreshed model and provider metadata plus upstream retry, caching, and OpenAI Codex WebSocket fixes.

### Fixed

- Rebuild uploaded EPUB markup through strict allowlists so executable content cannot survive ingestion.
- Close and repair stale active memory segments so completed backfills do not block explicit pruning.

### Breaking

- The memory index schema has changed and upgraded indexes are marked for a full rebuild. **Run `familiar memory reindex --force` as soon as possible after upgrading to `0.8.0`, before relying on memory recall.** Reindexing is resumable; rerun the same command after an interruption, or use `--restart` only to discard partial progress and rebuild from scratch.
- Remove legacy manual agent endpoint fields and deprecated config aliases. Migrate `agent.api`, `agent.model_id`, `agent.base_url`, and `agent.api_key_env` to `agent.model` plus `models.providers`, `models.base_urls`, and `models.api_key_envs`; rename `agent.cacheRetention` to `agent.cache_retention` and `memory.embedding.api` to `memory.embedding.format`.

## 0.7.1 - 2026-07-21

### Added

- Add Cartesia as a second TTS provider, with live WebUI controls for provider, voice, and model settings.

### Changed

- Refresh the README as a product introduction with WebUI, mobile, and Discord screenshots while keeping setup and operator guidance easy to reach.
- Bump the pi dependency set to `0.80.10`, adding Kimi K3 and Grok 4.5 model support and improving Kimi thinking and deferred-tool compatibility.

### Fixed

- Serialize concurrent chat-history writes so large records cannot interleave and corrupt JSONL logs, especially on Windows.

## 0.7.0 - 2026-07-16

### Added

- Add a beginner and advanced setup guide covering first-time setup, mobile WebUI access, heartbeat, upgrades, and optional media and browser integrations.
- Add provider- and model-scoped OpenRouter routing preferences for Anthropic Messages requests, including normal agent turns and LCM summaries.
- Tell the companion where its configured diary directory is located.

### Changed

- Show only the thinking levels supported by the active model across Discord and the WebUI, including `max` where available.
- Keep heartbeat disabled in new workspace configuration until `HEARTBEAT.md` is reviewed, with clearer starter persona templates.
- Bump the pi dependency set to `0.80.7`, bringing current model and provider metadata plus upstream runtime fixes.

### Fixed

- Apply ambient diary recall setting changes on the next message without requiring a restart.
- Enforce ambient recall `min_query_length` against raw inbound text instead of author and timestamp prompt wrappers.
- Resolve uncataloged `xai/*` fallback models through xAI's standard API endpoint.

## 0.6.3 - 2026-07-09

### Added

- Add `time_range` metadata to injected `<from_earlier>` memory summary blocks so the model sees the local-time span each summary covers.

### Changed

- Keep the WebUI installable as a PWA while removing Web Push notifications and their settings.
- Use platform-specific composer Enter behavior: mobile Enter inserts a newline, while desktop Enter sends and Shift+Enter inserts a newline.
- Update the WebUI site favicon.

## 0.6.2 - 2026-07-06

### Added

- Add installable WebUI PWA support with a manifest, service worker, and full-bleed app icons.
- Add Web Push notifications for completed assistant replies when no authenticated WebUI tab is active on the channel, with per-device controls in settings.

### Fixed

- Keep WebUI session cookies sliding with authenticated activity instead of expiring by the original login time.
- Ignore Enter key submits while IME composition is active in WebUI inputs.

## 0.6.1 - 2026-07-03

### Fixed

- Keep marker-only silent text from splitting adjacent WebUI thinking and tool streams while a reply is still streaming.

## 0.6.0 - 2026-07-03

### Added

- Add context usage rings to the WebUI session picker so sessions show recent token use against the active model window.
- Let expanded WebUI thinking and tool event streams collapse directly from the open body.

### Changed

- Bump the pi dependency set to `0.80.3`, bringing refreshed model metadata and upstream runtime fixes.
- Treat `[[FAMILIAR_SILENT]]` anywhere in an assistant reply as silence, keeping the private reflection out of Discord while rendering it muted in the WebUI.

### Fixed

- Route DM-backed WebUI sends through the same steer path used by Discord DMs when the active turn is still running.
- Remove the light-mode audio attachment bloom hotspot.

## 0.5.7 - 2026-06-24

### Added

- Add explicit Anthropic-compatible provider metadata for custom providers that need upstream session-affinity and tool-field compatibility behavior.

### Changed

- Bump the pi dependency set to `0.80.2` and move legacy pi-ai imports to the temporary compatibility entrypoint required by the 0.80 series.

## 0.5.6 - 2026-06-23

### Added

- Add WebUI voice recording from the composer, including recording controls and browser audio upload handling.
- Add WebUI editing for the latest assistant reply, with persisted history and replay support.

### Changed

- Bump the pi dependency set to `0.79.10`, bringing upstream AI reasoning preservation and coding-agent fixes.

### Fixed

- Keep retry, edit, and delete actions targeting the full failed assistant turn instead of an error tail.
- Allow manually added WebUI models to use configured custom providers.
- Align audio attachment transcripts in WebUI messages.

## 0.5.5 - 2026-06-22

### Fixed

- Forward Familiar's stable owner id to Anthropic requests as `metadata.user_id` so provider-specific cache and abuse-tracking hints are preserved.

## 0.5.4 - 2026-06-21

### Added

- Add custom model provider configuration, with per-model provider overrides plus endpoint and API key wiring for non-default providers.

### Changed

- Bump the pi dependency set to `0.79.9`, picking up the current upstream provider metadata and runtime updates.

### Fixed

- Keep the latest assistant retry and delete actions disabled while a send or recovery is in flight, with fallback recovery so stale streams do not leave the UI stuck.
- Prevent diary list text clipping in the WebUI.

## 0.5.3 - 2026-06-14

### Added

- Stream Gemini video uploads through the Files API instead of reading whole video files into memory.
- Add a video-only Gemini base URL override for deployments where the shared Google model endpoint cannot handle Files API uploads.

### Fixed

- Align WebUI video attachment summaries with the rest of the message content.

## 0.5.2 - 2026-06-14

### Added

- Add browser-harness target configuration for local browsers, configured CDP endpoints, and Browser Use cloud provisioning.
- Add WebUI composer slash-command completion and route recognized attachmentless slash commands through the control endpoint.

### Changed

- Bump the pi dependency set to `0.79.3`, bringing upstream provider metadata fixes including safer OpenAI/Codex context-window limits.

### Fixed

- Keep manual retry targets chained to their original conversation branch.

## 0.5.1 - 2026-06-13

### Changed

- Update the bundled example config to use `anthropic/claude-fable-5` as the default Claude model reference.
- Bump the pi dependency set to `0.79.1`, bringing newer provider metadata, Claude Fable 5 support, and upstream SDK/runtime fixes.

### Fixed

- Recover stale WebUI realtime streams after long idle periods or proxy/browser connection timeouts.
- Give WebUI chat and workspace pages more room on wide low-DPI displays without changing the existing Retina laptop layout.
- Restore the custom gallery audio progress bar while keeping accessible range input behavior.

## 0.5.0 - 2026-06-09

### Added

- Add a WebUI Skills room for browsing and editing workspace skills, previewing Markdown, toggling whether each skill is listed for Familiar, and surfacing skill diagnostics.
- Add a WebUI Makings gallery for generated images and audio, with grouped media tiles, lightbox viewing, audio playback, and per-item notes.
- Group image attachments in WebUI chat messages so multi-image outputs read as a single visual set.

### Changed

- Share the Markdown editor shell between Keepsakes and Skills for a more consistent edit/preview workflow.
- Move gallery audio playback into the lightbox so the Makings grid stays compact.

### Fixed

- Keep right-aligned WebUI media messages on a simpler CSS-driven layout that avoids fragile measurement behavior.
- Keep gallery note edits local until saved and validate note writes against real generated media items.

## 0.4.5 - 2026-06-06

### Added

- Add a WebUI keepsakes room for editing `SOUL.md`, `USER.md`, `MEMORY.md`, `HEARTBEAT.md`, and `CONTACT.md` from the browser, with per-note draft retention, edit/preview modes, and companion-aware save feedback.
- Add weekly service log rotation for installed Familiar services.

### Changed

- Align the Diaries and Keepsakes room headers around the same warm, compact visual treatment.
- Share the WebUI Markdown renderer across chat, diaries, and keepsakes so prose, links, code, lists, tables, and media render more consistently.

### Fixed

- Prevent oversized chat media preview triggers from breaking the composer layout.
- Prevent long WebUI chat content from causing horizontal overflow.

## 0.4.2 - 2026-06-06

### Fixed

- Keep WebUI history loading after moving a workspace between machines when older attachments still point at stale local paths.
- Preserve compact right-aligned WebUI user message width when Markdown rendering adds inline wrappers.

## 0.4.1 - 2026-06-05

### Added

- Add short `familiar start`, `familiar stop`, and `familiar restart` service commands for installed macOS and Linux user services.
- Preserve ordered sticker drafts in the WebUI composer so image/sticker snippets stay in place while editing mixed text and media messages.

### Fixed

- Hug right-aligned WebUI user message bubbles to their longest rendered line for cleaner wrapping.

## 0.4.0 - 2026-06-05

### Added

- Add bearer-token WebUI login with HttpOnly device-session cookies, persistent device history, logout, device revocation, and sign-out-others controls.
- Add a WebUI room switcher with Chat and Diaries rooms while keeping the chat session mounted across page changes.
- Add a WebUI diaries reader for `memories/diaries/YYYY-MM-DD.md`, with dated excerpts, Markdown prose, refresh/empty/loading states, and a mobile master-detail layout.
- Render WebUI chat replies as Markdown, including lists, code, links, tables, images, and existing `meme: ... (url)` media links.

### Changed

- Document loopback reverse-proxy bearer deployments for the WebUI and trust forwarded IP/proto headers only from loopback proxy connections.
- Raise inbound attachment limits to 32MB per file and 96MB total, accept QuickTime/MOV videos, and route video understanding through Gemini Files API for large uploads.
- Keep attachment summaries and media-understanding failure notes attached to attachment metadata instead of mixing them into user-authored WebUI text.
- Polish WebUI settings and navigation, including clearer settings sections, compact thinking controls, inline page navigation, and a responsive diary reader.
- Ask heartbeat-written diary entries to include meaningful Markdown titles so the WebUI diaries list shows readable day names.

### Fixed

- Restore Discord delivery for generated attachments by using direct multipart uploads with a longer per-upload timeout.
- Surface WebUI send failures in the composer and restore the unsent draft when a send attempt fails.
- Release the WebUI composer after Discord or heartbeat turns finish, even when no separate idle status frame arrives.
- Use cross-platform spawning for browser helpers so Windows `.cmd` paths and special characters in arguments work reliably.

## 0.3.0 - 2026-06-02

### Added

- Run the WebUI without a live Discord connection, including Discord-outage boot paths and no-cached-identity startup.
- Add live WebUI model-error notices in the message timeline.
- Add WebUI retry and delete actions for the latest assistant reply.
- Preview chat images inline in the WebUI composer.
- Add `familiar --version` and `familiar --help`.
- Persist the Discord owner identity cache after DM resolution.

### Changed

- Bump the pi dependency set to `0.78.0`.
- Update the default Claude Opus example model to `claude-opus-4-8`.
- Improve WebUI history loading with paginated transcript reads.
- Make WebUI config commits atomic across config and override writes.
- Keep Discord attachment delivery tied to direct REST delivery, awaited sends, and persisted message IDs.
- Cache static WebUI paths, attachment roots, trigger lookups, and hot-path prompt/transcript reads more efficiently.
- Consolidate WebUI config inputs, request state, event streams, and error handling.

### Fixed

- Install OpenCLI during `familiar upgrade` when browser helper setup is requested.
- Serve built WebUI assets correctly from the backend.
- Return `400` or `413` for malformed WebUI request bodies instead of `500`.
- Hard-abort WebUI stop requests instead of leaving turns running.
- Hide retry controls until a message has an interaction.
- Wrap long URLs and right-anchor user messages in the WebUI.
- Prevent WebUI dialog focus outlines after close and quiet detector animation warnings.
- Stop LCM async queues from becoming poisoned after a failed link.
- Release memory subscriptions while holding the chat-log lock.
- Split Discord messages without breaking surrogate pairs and make reply-fallback logging accurate.
- Bump WebUI `qs` past the security advisory.

### Maintenance

- Decompose the large Discord, Web, web-tool, config, agent, and LCM store modules into focused owners while preserving compatibility exports.
- Extract shared agent-core, runtime-manager, scheduler-runner, agent-work-queue, transcript-log, owner-identity, and Web stream/event plumbing.
- Share test helpers for environment setup, media fixtures, memory fakes, transcript replay, Web HTTP handling, runtime-manager cleanup, and Discord chunking.
- Reduce duplicate backend hot-path code across browser tools, web tools, memory index storage, scheduler prompts, and agent payload normalization.

## 0.2.5 - 2026-05-28

### Changed

- Accept `~/` paths in `image_gen` reference images.
- Recover hosted image outputs returned as Markdown image links, with remote image fetches capped at 12MB.
- Harden OpenCLI site command discovery when JSON metadata is missing or malformed.

### Fixed

- Fix atomic JSON writes on Windows by fsyncing the parent directory only when the platform supports it.

### Maintenance

- Add an opt-in image generation fetch trace preloader for debugging OpenRouter-style image responses.
- Expand focused coverage for image generation recovery, OpenCLI site command discovery, and atomic JSON writes.

## 0.2.4 - 2026-05-27

### Added

- Add a step-based WebUI timeline that preserves interleaved thinking, tool calls, and text during live streaming and history reloads.
- Support pasted and dropped file attachments in the WebUI composer.
- Include stored attachment paths and bounded plain-text previews in prompt context so non-media attachments are visible to the agent without dumping full files.
- Accept valid UTF-8 text attachments, including non-ASCII Discord `message.txt` uploads.

### Changed

- Rename Familiar's open-web tools to `search_web` and `fetch_web` to avoid provider tool-name collisions.
- Keep browser tool success output focused on page content while preserving command diagnostics in failure/details paths.
- Refresh workspace defaults after `familiar upgrade [workspace]` without overwriting existing config, Markdown, or skills.
- Keep LCM restart replay summary-only and preserve raw transcript history as the canonical restart record.
- Refine heartbeat guidance to make silent turns less strict and more conversational.

### Fixed

- Preserve heartbeat-triggered silent turns in WebUI history and render silent markers inline with the timeline.
- Hide local text attachment previews from visible WebUI message text while retaining attachment cards and prompt context.
- Fix WebUI/backend edge cases around malformed cookies, stale WebSocket channel lookups, page-cache TTL/LRU behavior, and in-flight message cleanup.
- Improve memory hot-path performance during retrieval, compaction, indexing, backfill, and retention.
- Stabilize browser, hot-reload, memory, WebUI history, and attachment tests with self-cleaning temporary workspaces.

### Maintenance

- Consolidate shared filesystem, guard, time, image MIME, model, config, and memory helper logic.
- Reduce duplicated model/config handling and shared utility code across backend modules.

## 0.2.3 - 2026-05-24

### Changed

- Pin the pi dependency set to `0.75.5` and publish `npm-shrinkwrap.json` so global upgrades use the tested dependency graph.
- Send Discord generated audio attachments through direct REST multipart delivery while keeping the text reply path unblocked.
- Render silent WebUI replies as real silent turns instead of showing the marker text.

### Fixed

- Fix Windows Discord TTS delivery with pi `0.75.5`; generated audio now reaches Discord without leaving the agent stuck typing.
- Preserve recovery from jobs that wrote an outbound record before a crash but did not append `job_completed`.
- Add byte-range support for served WebUI attachments so generated audio metadata requests work reliably.

## 0.2.2 - 2026-05-22

### Fixed

- Pre-read Discord attachments to Buffer to fix the Windows TTS hang.
- Fix Windows OpenCLI cmd shim spawning for spaced `.cmd` paths.

## 0.2.1 - 2026-05-22

### Changed

- Count provider replay signatures in LCM leaf-compaction pressure while keeping signature metadata out of summary prompts.
- Improve payload diff inspection for current `<from_earlier>` LCM summaries.
- Refresh the WebUI favicon.

### Fixed

- Fix browser helper spawning on Windows, including `.cmd` OpenCLI paths.
- Fix WebUI meme rendering when meme labels contain parentheses.
- Fix README credits and add upstream memory/LCM references.

## 0.2.0 - 2026-05-21

### Added

- Add runtime config registry and WebUI controls for heartbeat, memory, image generation, model management, and per-channel overrides, mostly across `3d1246a`, `295db84`, `ae36e65`, and `3db2ea0`.
- Add contact-note support plus the new memes skill and related WebUI polish, spanning `158b331`, `3ed19ff`, `d7a5680`, and `d662269`.

### Changed

- Expand browser site command handling and model override plumbing, with site-command exposure and OpenCLI trace hints landing in `d01841f` and `538b006`.
- Refine WebUI layout and streaming behavior for the latest config and media surfaces, including `01ca43e`, `9900f7c`, `73017d2`, `eda2691`, `fe889b6`, and `50b3549`.
- Tidy release-adjacent config and dependency churn, including `3eb67f6`, `2274591`, and `bfb0010`.

### Fixed

- Include `CONTACT.md` in the published package so fresh installs can initialize workspaces without missing-file errors.
- Reapply Web UI config overrides after reload, so settings changes survive a base config refresh.
- Resolve the meme catalog from the workspace path instead of `process.cwd()`, so the meme picker works outside the repo root.
- Remove the published `browser.sites.*` config shape and reject it as a breaking change instead of carrying legacy compatibility forward.

### Breaking

- Remove the legacy `browser.sites.*` config shape entirely; browser site allowlisting now uses the current top-level browser settings only.

## 0.1.2 - 2026-05-18

### Changed

- Refresh missing workspace defaults during installer runs, so existing workspaces can receive newly bundled skills without overwriting local files.
- Make optional browser-helper setup friendlier by prompting to install missing `uv` or Python 3.11+ dependencies, with non-interactive install flags for scripted setup.
- Document supported installer options for macOS/Linux and Windows PowerShell.

## 0.1.1 - 2026-05-18

### Added

- Add macOS/Linux and Windows installer scripts that check Node/npm, install `@qearlyao/familiar@latest`, and initialize the default workspace.
- Add optional installer browser-helper setup for OpenCLI and browser-harness. The browser-harness path checks for `git`, `uv`, and Python 3.11+ before cloning and installing from upstream.
- Add automatic hot reload for workspace config, `.env`, persona files, and skills.
- Add `/reload` and `/restart` control handling for Discord and WebUI sessions.
- Add macOS user `launchd` and Linux user `systemd` service management through `familiar install-service`, `familiar uninstall-service`, and `familiar status`.
- Add `familiar upgrade` for updating the global npm package.
- Seed the bundled `image-gen` skill during `familiar init`.

### Changed

- `familiar init` now fills missing default files and directories without overwriting existing workspace files.
- Node.js 22 remains supported, while Node.js 24 is documented as the recommended and primary tested runtime.
- Browser screenshots are documented as workspace-scoped generated attachments.

### Fixed

- Avoid exiting too quickly after `/restart`, giving Discord and WebUI acknowledgements time to send.
- Prevent new sessions from being created against stale config while a reload is in progress.
- Reduce unnecessary skill-directory watcher refreshes during ordinary file saves.
- Harden installer packaging and help output, including a warning for custom npm package specs.

## 0.1.0 - 2026-05-17

First public release of Familiar.

### Added

- Discord-first single-owner companion daemon with per-channel runtime state, append-only logs, control commands, and model/thinking overrides.
- Local WebUI with shared Discord sessions, live text/thinking/tool streaming, session picker, settings controls, attachments, and generated media playback.
- Workspace initialization through `familiar init`, with `config.toml`, `.env`, persona files, data directories, and memory directories.
- Native open-web tools: `web_search` and `web_fetch`, with provider routing, page cache, URL safety guards, and untrusted-content wrapping.
- Media intake for Discord/Web attachments, including image prompt assembly, audio transcription, video understanding, and bounded image derivatives.
- TTS and image generation tools with generated-media storage, retention, and Discord/Web delivery.
- Skills v0 through workspace `skills/` discovery and lazy instruction loading.
- Memory foundation with shared SQLite FTS/vector index, LCM context compaction, `memory_recall`, `memory_open`, diary indexing, ambient diary recall, doctor/reindex/backfill/prune/backup operator commands, and restart-safe LCM state.
- Heartbeat and cron scheduling through in-band prompts with durable scheduler state and logs.
- Optional real-browser backend plumbing through OpenCLI and browser-harness, behind a disabled-by-default `browser` tool.

### Notes

- The package publishes as `@qearlyao/familiar`; install with `npm install -g @qearlyao/familiar@latest`.
- Browser helpers are optional; the installer can set up OpenCLI and browser-harness with `--with-browser`.
