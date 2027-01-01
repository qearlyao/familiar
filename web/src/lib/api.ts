import type { Message } from "../types";
import type { WebMessage, WebStreamEvent } from "../../../src/web/types.js";
import type { VoiceCallLine } from "../../../src/conversation/chat-log.js";
import type { VoiceOption } from "../../../src/media/voice-list.js";
import type { ControlCommand } from "@/lib/slashCommands";

type WireMessage = WebMessage;

function wireToMessage(wire: WireMessage): Message {
  return {
    id: wire.id,
    role: wire.role,
    who: wire.who,
    steps: wire.steps ?? [],
    attachments: wire.attachments,
    usage: wire.usage,
    silent: wire.silent,
    call: wire.call,
    notice: wire.notice,
    reaction: wire.reaction,
    ts: wire.ts,
  };
}

export interface SessionInfo {
  key: string;
  label: string;
  service: "discord" | "qq" | "web";
  scope: "dm" | "channel" | "thread" | "web";
  channelId: string;
  channelName?: string;
  threadId?: string;
  isDefault?: boolean;
  last?: { text: string; ts: number };
  context?: { tokens: number; limit: number; breakdown?: import("./contextBreakdown").ContextBreakdown };
}

export type StreamEvent = WebStreamEvent;

export type StreamFrame = StreamEvent | { type: "pong"; ts: number };

export type ConnectionState = "connecting" | "open" | "closed" | "error";

export interface HistoryResponse {
  messages: Message[];
  hasMore: boolean;
  channelKey: string;
}

async function getJson<T>(url: string, label: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${label}: ${res.status}`);
  return (await res.json()) as T;
}

export interface DiarySummary {
  date: string;
  sourceId: string;
  title: string;
  excerpt: string;
  mtimeMs: number;
  sizeBytes: number;
}

export interface DiaryEntry extends DiarySummary {
  content: string;
}

export const WEB_FILE_IDS = ["soul", "user", "memory", "heartbeat", "contact"] as const;
export type WebFileId = (typeof WEB_FILE_IDS)[number];

export interface WebFileSummary {
  id: WebFileId;
  name: string;
  title: string;
  description: string;
  mtimeMs: number | null;
  sizeBytes: number;
  exists: boolean;
}

export interface WebFileEntry extends WebFileSummary {
  content: string;
}

export interface GalleryItem {
  id: string;
  name: string;
  kind: "image" | "audio";
  mimeType?: string;
  size?: number;
  url: string;
  createdAt: number;
  note: string;
}

export async function fetchGallery(): Promise<GalleryItem[]> {
  const body = await getJson<{ items: GalleryItem[] }>("/api/web/gallery", "gallery");
  return body.items;
}

export interface WebSkillSummary {
  id: string;
  name: string;
  description: string;
  relativePath: string;
  mtimeMs: number;
  sizeBytes: number;
  enabled: boolean;
  diagnostics: string[];
}

export interface WebSkillEntry extends WebSkillSummary {
  content: string;
}

export async function fetchAuthMode(): Promise<{ mode: string; personaName: string }> {
  const body = await getJson<{ mode: string; personaName?: string }>("/api/web/auth/mode", "auth/mode");
  return { mode: body.mode, personaName: body.personaName ?? "Familiar" };
}

export interface WebAuthDevice {
  id: string;
  deviceName: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  lastIp?: string;
  userAgent?: string;
  current?: boolean;
}

export async function fetchAuthSession(): Promise<WebAuthDevice | undefined> {
  const res = await fetch("/api/web/auth/session");
  if (res.status === 401) return undefined;
  if (!res.ok) throw new Error(`auth/session: ${res.status}`);
  const body = (await res.json()) as { device: WebAuthDevice };
  return body.device;
}

export async function loginWithBearerToken(
  token: string,
  deviceName?: string,
): Promise<WebAuthDevice> {
  const body = await jsonRequest<{ device: WebAuthDevice }>(
    "/api/web/auth/login",
    "POST",
    { token, deviceName: deviceName?.trim() || undefined },
    "auth/login",
  );
  return body.device;
}

export async function fetchAuthDevices(): Promise<WebAuthDevice[]> {
  const body = await getJson<{ devices: WebAuthDevice[] }>("/api/web/auth/devices", "auth/devices");
  return body.devices;
}

export async function revokeAuthDevice(id: string): Promise<void> {
  await jsonRequest<{ ok: true }>("/api/web/auth/devices", "DELETE", { id }, "auth/devices");
}

export async function revokeOtherAuthDevices(): Promise<number> {
  const body = await jsonRequest<{ ok: true; revoked: number }>(
    "/api/web/auth/devices/revoke-others",
    "POST",
    {},
    "auth/devices/revoke-others",
  );
  return body.revoked;
}

export async function logoutAuthSession(): Promise<void> {
  await jsonRequest<{ ok: true }>("/api/web/auth/logout", "POST", {}, "auth/logout");
}

export async function fetchSessions(): Promise<SessionInfo[]> {
  const body = await getJson<{ sessions: SessionInfo[] }>("/api/web/sessions", "sessions");
  return body.sessions;
}

/** the latest `limit` messages, or with `before` the `limit` that came just ahead of that message */
export async function fetchHistory(channelKey?: string, limit = 50, before?: string): Promise<HistoryResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (channelKey) params.set("channelKey", channelKey);
  if (before) params.set("before", before);
  const body = await getJson<{ messages: WireMessage[]; hasMore: boolean; channelKey: string }>(
    `/api/web/history?${params.toString()}`,
    "history",
  );
  return {
    messages: body.messages.map(wireToMessage),
    hasMore: body.hasMore,
    channelKey: body.channelKey,
  };
}

export async function fetchDiaries(): Promise<DiarySummary[]> {
  const body = await getJson<{ diaries: DiarySummary[] }>("/api/web/diaries", "diaries");
  return body.diaries;
}

export async function fetchDiary(date: string): Promise<DiaryEntry> {
  const params = new URLSearchParams({ date });
  const body = await getJson<{ diary: DiaryEntry }>(`/api/web/diary?${params.toString()}`, "diary");
  return body.diary;
}

/** which blocks of each keepsake have already been read, by fingerprint; a file with no entry
    has never been looked at, so nothing in it counts as unread */
export type WebFileSeen = Partial<Record<WebFileId, string[]>>;

export async function fetchFiles(): Promise<{ files: WebFileEntry[]; seen: WebFileSeen }> {
  return getJson<{ files: WebFileEntry[]; seen: WebFileSeen }>("/api/web/files", "files");
}

export async function markFileSeen(id: WebFileId, blocks: string[]): Promise<WebFileSeen> {
  const body = await jsonRequest<{ seen: WebFileSeen }>("/api/web/keepsake-seen", "PUT", { id, blocks }, "seen");
  return body.seen;
}

export async function fetchFile(id: WebFileId): Promise<WebFileEntry> {
  const params = new URLSearchParams({ id });
  const body = await getJson<{ file: WebFileEntry }>(`/api/web/file?${params.toString()}`, "file");
  return body.file;
}

export async function saveFile(id: WebFileId, content: string): Promise<WebFileEntry> {
  const body = await jsonRequest<{ file: WebFileEntry }>("/api/web/file", "PUT", { id, content }, "file");
  return body.file;
}

export async function fetchSkills(): Promise<WebSkillSummary[]> {
  const body = await getJson<{ skills: WebSkillSummary[] }>("/api/web/skills", "skills");
  return body.skills;
}

export async function fetchSkill(id: string): Promise<WebSkillEntry> {
  const params = new URLSearchParams({ id });
  const body = await getJson<{ skill: WebSkillEntry }>(`/api/web/skill?${params.toString()}`, "skill");
  return body.skill;
}

export async function saveSkill(
  id: string,
  draft: { name: string; description: string; enabled: boolean; content: string },
): Promise<WebSkillEntry> {
  const body = await jsonRequest<{ skill: WebSkillEntry }>("/api/web/skill", "PUT", { id, ...draft }, "skill");
  return body.skill;
}

export async function importSkillFolder(
  folder: string,
  files: { path: string; content: string }[],
): Promise<WebSkillEntry> {
  const body = await jsonRequest<{ skill: WebSkillEntry }>(
    "/api/web/skills/import",
    "POST",
    { folder, files },
    "skills/import",
  );
  return body.skill;
}

export async function deleteSkill(id: string): Promise<void> {
  await jsonRequest<{ ok: boolean }>("/api/web/skill", "DELETE", { id }, "skill");
}

export async function setSkillEnabled(id: string, enabled: boolean): Promise<WebSkillEntry> {
  const body = await jsonRequest<{ skill: WebSkillEntry }>(
    "/api/web/skill/enabled",
    "PUT",
    { id, enabled },
    "skill/enabled",
  );
  return body.skill;
}

export async function sendMessage(
  text: string,
  clientId: string,
  channelKey?: string,
  attachments: File[] = [],
): Promise<{ id: string; ts: number; channelKey: string }> {
  const body = new FormData();
  body.set("text", text);
  body.set("clientId", clientId);
  if (channelKey) body.set("channelKey", channelKey);
  for (const attachment of attachments) body.append("attachments", attachment, attachment.name);
  const res = await fetch("/api/web/send", { method: "POST", body });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error ?? `send: ${res.status}`);
  }
  return (await res.json()) as { id: string; ts: number; channelKey: string };
}

export async function sendControlCommand(
  command: ControlCommand,
  args: string,
  channelKey?: string,
): Promise<{ message: string; channelKey: string }> {
  const res = await fetch("/api/web/control", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ command, args, channelKey }),
  });
  const body = await res.json().catch(() => undefined);
  const record = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : undefined;
  const message = typeof record?.message === "string" ? record.message : undefined;
  const channel = typeof record?.channelKey === "string" ? record.channelKey : undefined;
  const error = typeof record?.error === "string" ? record.error : message;
  if (!res.ok || record?.ok === false) {
    throw new Error(error ?? `control: ${res.status}`);
  }
  if (record?.ok !== true || message === undefined || channel === undefined) {
    throw new Error("control: invalid response");
  }
  return { message, channelKey: channel };
}

function socketUrl(path: string, params = ""): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/api/web/${path}${params}`;
}

export function streamUrl(channelKey?: string): string {
  return socketUrl("stream", channelKey ? `?channelKey=${encodeURIComponent(channelKey)}` : "");
}

export const voiceUrl = (): string => socketUrl("voice");

export const browserUrl = (): string => socketUrl("browser");

export type VoiceLanguage = "auto" | "en";

export type VoiceKeep = "ask" | "transcript" | "summary" | "discard";

export interface VoiceConfig {
  enabled: boolean;
  keep: VoiceKeep;
}

export function fetchVoiceConfig(): Promise<VoiceConfig> {
  return getJson<VoiceConfig>("/api/web/voice/config", "voice config");
}

export type { VoiceOption };

/** the voices the active TTS provider's key can use; the server's error text comes through as the message */
export async function fetchVoices(): Promise<VoiceOption[]> {
  const res = await fetch("/api/web/voice/voices");
  const body = (await res.json().catch(() => ({}))) as { voices?: VoiceOption[]; error?: string };
  if (!res.ok || !Array.isArray(body.voices)) throw new Error(body.error ?? `voices: ${res.status}`);
  return body.voices;
}

/** a finished call, handed to the main chat as one entry; a discarded one leaves only its mark */
export async function keepVoiceCall(body: { choice: "transcript" | "summary" | "discard"; durationMs: number; lines: VoiceCallLine[] }): Promise<void> {
  await jsonRequest<{ ok: true }>("/api/web/voice/keep", "POST", body, "voice/keep");
}

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export type SettingSource = "config" | "override";

export interface AgentSettings {
  model: { value: string; source: SettingSource };
  thinking: { value: ThinkingLevel; source: SettingSource };
  supportedThinking: ThinkingLevel[];
  persona: { name: string };
}

export async function fetchAgentSettings(channelKey?: string): Promise<AgentSettings> {
  const params = new URLSearchParams();
  if (channelKey) params.set("channelKey", channelKey);
  return getJson<AgentSettings>(
    `/api/web/agent/settings${params.toString() ? `?${params.toString()}` : ""}`,
    "agent/settings",
  );
}

export interface AvailableModels {
  models: string[];
  added: string[];
}

export async function fetchAvailableModels(): Promise<AvailableModels> {
  const body = await getJson<AvailableModels>("/api/web/agent/models", "agent/models");
  return { models: body.models, added: body.added ?? [] };
}

// POST/DELETE with a JSON body; on failure surface the server's {error} string,
// falling back to "<label>: <status>". Returns the parsed body (undefined if empty).
async function jsonRequest<T>(
  url: string,
  method: "POST" | "PUT" | "DELETE",
  body: unknown,
  label: string,
): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error ?? `${label}: ${res.status}`);
  }
  return (await res.json().catch(() => undefined)) as T;
}

export async function fetchPushKey(): Promise<{ key: string }> {
  return getJson<{ key: string }>("/api/web/push/key", "push/key");
}

export async function savePushSubscription(subscription: unknown): Promise<void> {
  await jsonRequest("/api/web/push/subscriptions", "POST", subscription, "push/subscriptions");
}

export async function removePushSubscription(endpoint: string): Promise<void> {
  await jsonRequest("/api/web/push/subscriptions", "DELETE", { endpoint }, "push/subscriptions");
}

export async function addModel(model: string): Promise<AvailableModels> {
  const body = await jsonRequest<AvailableModels>("/api/web/agent/models", "POST", { model }, "agent/models");
  return { models: body.models, added: body.added ?? [] };
}

export async function removeModel(model: string): Promise<AvailableModels> {
  const body = await jsonRequest<AvailableModels>("/api/web/agent/models", "DELETE", { model }, "agent/models");
  return { models: body.models, added: body.added ?? [] };
}

export async function updateAgentSettings(
  channelKey: string,
  changes: { model?: string; thinking?: ThinkingLevel },
): Promise<AgentSettings> {
  return jsonRequest<AgentSettings>("/api/web/agent/settings", "POST", { channelKey, ...changes }, "agent/settings");
}

export async function startNewChat(channelKey: string): Promise<void> {
  await jsonRequest<void>("/api/web/agent/new", "POST", { channelKey }, "agent/new");
}

export type LatestAssistantControlAction = "retry" | "delete";
export type LatestAssistantAction = LatestAssistantControlAction | "edit";

export async function sendLatestAssistantAction(
  action: LatestAssistantControlAction,
  channelKey?: string,
): Promise<void> {
  const path = action === "retry" ? "/api/web/retry" : "/api/web/delete";
  await jsonRequest<void>(path, "POST", { channelKey }, action);
}

export async function editLatestAssistant(text: string, channelKey?: string): Promise<void> {
  await jsonRequest<void>("/api/web/edit", "POST", { channelKey, text }, "edit");
}

/** your reaction on one of its replies; an empty emoji takes it back */
export async function reactToMessage(messageId: string, emoji: string, channelKey?: string): Promise<void> {
  await jsonRequest<void>("/api/web/react", "POST", { channelKey, messageId, emoji }, "react");
}

export interface Meme {
  name: string;
  url: string;
}

export interface MemeFamily {
  name: string;
  memes: Meme[];
}

export async function fetchMemes(): Promise<MemeFamily[]> {
  const body = await getJson<{ families: MemeFamily[] }>("/api/web/memes", "memes");
  return body.families;
}

export interface BookPosition {
  chapter: number;
  offsetRatio: number;
  updatedAt: number;
}

export interface BookSummary {
  id: string;
  title: string;
  author?: string;
  language?: string;
  format: "epub" | "text";
  chapterCount: number;
  coverUrl?: string;
  createdAt: number;
  position?: BookPosition;
  percent?: number;
}

export interface BookChapterInfo {
  index: number;
  title: string;
  chars: number;
}

export interface BookDetail extends BookSummary {
  chapters: BookChapterInfo[];
  toc: BookChapterInfo[];
}

/** Characters per book page — mirrors BOOK_PAGE_CHARS on the server, so "p. 148" means the same thing everywhere. */
export const BOOK_PAGE_CHARS = 1500;

export interface BookChapter {
  index: number;
  title: string;
  html: string;
  chars: number;
  css?: string;
}

export type MarginScale = "word" | "paragraph" | "page";

export interface MarginAnchor {
  chapter: number;
  offset: number;
  scale: MarginScale;
  quote: string;
  prefix: string;
  suffix: string;
}

export interface MarginMessage {
  id: string;
  author: "you" | "companion";
  text: string;
  createdAt: number;
  reply?: "waiting" | "quiet" | "failed";
  error?: string;
}

export interface MarginaliaEntry extends MarginAnchor {
  id: string;
  page: number;
  note?: string;
  thread: MarginMessage[];
  createdAt: number;
  updatedAt: number;
}

export async function fetchBooks(): Promise<BookSummary[]> {
  const body = await getJson<{ books: BookSummary[] }>("/api/web/books", "books");
  return body.books;
}

export async function fetchBook(id: string): Promise<BookDetail> {
  const body = await getJson<{ book: BookDetail }>(`/api/web/book?id=${encodeURIComponent(id)}`, "book");
  return body.book;
}

export async function fetchBookChapter(id: string, index: number): Promise<BookChapter> {
  return getJson<BookChapter>(`/api/web/book/chapter?id=${encodeURIComponent(id)}&index=${index}`, "book/chapter");
}

export async function uploadBook(file: File): Promise<BookSummary> {
  const body = new FormData();
  body.append("attachments", file, file.name);
  const res = await fetch("/api/web/books", { method: "POST", body });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error ?? `books: ${res.status}`);
  }
  const parsed = (await res.json()) as { book: BookSummary };
  return parsed.book;
}

/** a document the companion sent, kept on the library shelf */
export interface KeptFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  source: string;
  createdAt: number;
  updatedAt: number;
  /** the opening of a text-like file */
  excerpt?: string;
  url: string;
}

export async function fetchKeptFiles(): Promise<KeptFile[]> {
  const body = await getJson<{ files: KeptFile[] }>("/api/web/library/kept", "library/kept");
  return body.files;
}

export async function deleteKeptFile(id: string): Promise<void> {
  await jsonRequest<{ ok: true }>("/api/web/library/kept", "DELETE", { id }, "library/kept");
}

/** a stretch of the conversation kept on the library shelf, drawn the way the chat drew it */
export interface Clipping {
  id: string;
  createdAt: number;
  title?: string;
  note?: string;
  /** set when they kept it themselves, and the line under it is theirs */
  keptBy?: "them";
  messages: Message[];
}

type WireClipping = Omit<Clipping, "messages"> & { messages: WireMessage[] };

const CLIPPINGS = "/api/web/library/clippings";

function wireToClipping(wire: WireClipping): Clipping {
  return { ...wire, messages: wire.messages.map(wireToMessage) };
}

export async function fetchClippings(): Promise<Clipping[]> {
  const body = await getJson<{ clippings: WireClipping[] }>(CLIPPINGS, "library/clippings");
  return body.clippings.map(wireToClipping);
}

/** keeps everything between two messages of a conversation, ends included */
export async function keepClipping(span: { channelKey?: string; from: string; to: string; note?: string }): Promise<Clipping> {
  const body = await jsonRequest<{ clipping: WireClipping }>(CLIPPINGS, "POST", span, "library/clippings");
  return wireToClipping(body.clipping);
}

/** renames it or rewrites your line; an empty string clears that one */
export async function editClipping(id: string, edit: { title?: string; note?: string }): Promise<void> {
  await jsonRequest<{ clipping: WireClipping }>(CLIPPINGS, "PUT", { id, ...edit }, "library/clippings");
}

export async function deleteClipping(id: string): Promise<void> {
  await jsonRequest<{ ok: true }>(CLIPPINGS, "DELETE", { id }, "library/clippings");
}

export async function deleteBook(id: string): Promise<void> {
  await jsonRequest<{ ok: true }>("/api/web/book", "DELETE", { id }, "book");
}

export async function saveBookPosition(
  id: string,
  chapter: number,
  offsetRatio: number,
): Promise<number | undefined> {
  const body = await jsonRequest<{ ok: true; percent?: number }>(
    "/api/web/book/position",
    "PUT",
    { id, chapter, offsetRatio },
    "book/position",
  );
  return body.percent;
}

export async function fetchMarginalia(id: string): Promise<MarginaliaEntry[]> {
  const body = await getJson<{ entries: MarginaliaEntry[] }>(
    `/api/web/book/marginalia?id=${encodeURIComponent(id)}`,
    "book/marginalia",
  );
  return body.entries;
}

export async function createMarginalia(
  id: string,
  draft: MarginAnchor,
): Promise<MarginaliaEntry> {
  const body = await jsonRequest<{ entry: MarginaliaEntry }>(
    "/api/web/book/marginalia",
    "POST",
    { id, ...draft },
    "book/marginalia",
  );
  return body.entry;
}

export async function updateMarginalia(id: string, entryId: string, note: string): Promise<MarginaliaEntry> {
  const body = await jsonRequest<{ entry: MarginaliaEntry }>(
    "/api/web/book/marginalia",
    "PUT",
    { id, entryId, note },
    "book/marginalia",
  );
  return body.entry;
}

/** Hands a passage to her (anchor) or answers in an existing thread (entryId + text). */
export async function discussInMargin(
  id: string,
  input: { anchor: MarginAnchor } | { entryId: string; text: string },
): Promise<{ entry: MarginaliaEntry }> {
  return jsonRequest<{ entry: MarginaliaEntry }>(
    "/api/web/book/discuss",
    "POST",
    { id, ...input },
    "book/discuss",
  );
}

export async function deleteMarginalia(id: string, entryId: string): Promise<void> {
  await jsonRequest<{ ok: true }>("/api/web/book/marginalia", "DELETE", { id, entryId }, "book/marginalia");
}

export type ConfigKey =
  | "discord.enabled"
  | "discord.dm_mode"
  | "discord.channel_mode"
  | "discord.channel_trigger"
  | "discord.collect_debounce_ms"
  | "qq.enabled"
  | "heartbeat.enabled"
  | "heartbeat.idleThresholdMs"
  | "heartbeat.intervalMs"
  | "web.voice_context_messages"
  | "web.voice_language"
  | "web.voice_keep"
  | "tts.provider"
  | "tts.voice_id"
  | "tts.model_id"
  | "tts.voice_call_model_id"
  | "tts.cartesia.voice_id"
  | "tts.cartesia.model_id"
  | "memory.lcm.enabled"
  | "memory.lcm.model"
  | "memory.lcm.contextThreshold"
  | "memory.lcm.freshTailCount"
  | "memory.lcm.leafChunkTokens"
  | "memory.lcm.leafTargetTokens"
  | "memory.lcm.condensedTargetTokens"
  | "memory.lcm.condenseGroupSize"
  | "memory.lcm.maxSummaryDepth"
  | "memory.lcm.newSessionRetainDepth"
  | "memory.ambient.enabled"
  | "memory.ambient.topK"
  | "memory.ambient.minQueryLength"
  | "memory.ambient.throttleSeconds"
  | "memory.ambient.weightSimilarity"
  | "memory.ambient.weightValence"
  | "memory.ambient.weightRecency"
  | "memory.ambient.weightIntensity"
  | "image_gen.enabled"
  | "image_gen.model"
  | "image_gen.fallback_model"
  | "media.understanding.audio.model"
  | "media.understanding.video.model";

export interface ConfigValue<T = unknown> {
  value: T;
  source: SettingSource;
}

export type TtsProvider = "elevenlabs" | "cartesia";

export type DispatchMode = "steer" | "queue" | "collect";
export type ChannelTrigger = "mention" | "always";

export interface ConfigPayload {
  values: {
    "discord.enabled": ConfigValue<boolean>;
    "discord.dm_mode": ConfigValue<DispatchMode>;
    "discord.channel_mode": ConfigValue<DispatchMode>;
    "discord.channel_trigger": ConfigValue<ChannelTrigger>;
    "discord.collect_debounce_ms": ConfigValue<number>;
    "qq.enabled": ConfigValue<boolean>;
    "heartbeat.enabled": ConfigValue<boolean>;
    "heartbeat.idleThresholdMs": ConfigValue<number>;
    "heartbeat.intervalMs": ConfigValue<number>;
    "web.voice_context_messages": ConfigValue<number>;
    "web.voice_language": ConfigValue<VoiceLanguage>;
    "web.voice_keep": ConfigValue<VoiceKeep>;
    "tts.provider": ConfigValue<TtsProvider>;
    "tts.voice_id": ConfigValue<string>;
    "tts.model_id": ConfigValue<string>;
    "tts.voice_call_model_id": ConfigValue<string>;
    "tts.cartesia.voice_id": ConfigValue<string>;
    "tts.cartesia.model_id": ConfigValue<string>;
    "memory.lcm.enabled": ConfigValue<boolean>;
    "memory.lcm.model": ConfigValue<string>;
    "memory.lcm.contextThreshold": ConfigValue<number>;
    "memory.lcm.freshTailCount": ConfigValue<number>;
    "memory.lcm.leafChunkTokens": ConfigValue<number>;
    "memory.lcm.leafTargetTokens": ConfigValue<number>;
    "memory.lcm.condensedTargetTokens": ConfigValue<number>;
    "memory.lcm.condenseGroupSize": ConfigValue<number>;
    "memory.lcm.maxSummaryDepth": ConfigValue<number>;
    "memory.lcm.newSessionRetainDepth": ConfigValue<number>;
    "memory.ambient.enabled": ConfigValue<boolean>;
    "memory.ambient.topK": ConfigValue<number>;
    "memory.ambient.minQueryLength": ConfigValue<number>;
    "memory.ambient.throttleSeconds": ConfigValue<number>;
    "memory.ambient.weightSimilarity": ConfigValue<number>;
    "memory.ambient.weightValence": ConfigValue<number>;
    "memory.ambient.weightRecency": ConfigValue<number>;
    "memory.ambient.weightIntensity": ConfigValue<number>;
    "image_gen.enabled": ConfigValue<boolean>;
    "image_gen.model": ConfigValue<string>;
    "image_gen.fallback_model": ConfigValue<string>;
    "media.understanding.audio.model": ConfigValue<string>;
    "media.understanding.video.model": ConfigValue<string>;
  };
}

export type ConfigValues = ConfigPayload["values"];

export async function fetchConfig(): Promise<ConfigPayload> {
  return getJson<ConfigPayload>("/api/web/config", "config");
}

export async function setConfig(key: ConfigKey, value: unknown): Promise<ConfigPayload> {
  return jsonRequest<ConfigPayload>("/api/web/config", "POST", { key, value }, "config");
}

export async function clearConfig(key: ConfigKey): Promise<ConfigPayload> {
  return jsonRequest<ConfigPayload>("/api/web/config", "DELETE", { key }, "config");
}

export type ToolReach = "pinned" | "loadable" | "off";

export interface BuiltinTool {
  name: string;
  reach: ToolReach;
  /** resting until the next restart */
  paused: boolean;
}

export async function fetchTools(): Promise<BuiltinTool[]> {
  return (await getJson<{ tools: BuiltinTool[] }>("/api/web/tools", "tools")).tools;
}

export async function updateTool(change: { name: string; reach?: ToolReach; paused?: boolean }): Promise<BuiltinTool[]> {
  return (await jsonRequest<{ tools: BuiltinTool[] }>("/api/web/tools", "POST", change, "tools")).tools;
}

export interface McpTool {
  name: string;
  description: string;
  /** fetched in and held by this channel's conversation */
  loaded: boolean;
}

export type McpExposure = import("../../../src/config/types.js").McpExposure;

export interface McpServer {
  name: string;
  source: "config" | "web";
  transport: "stdio" | "http";
  where: string;
  headers: number;
  exposure: McpExposure;
  /** off keeps it listed here but closed and toolless */
  enabled: boolean;
  status: "connected" | "failed";
  error?: string;
  tools: McpTool[];
}

export interface NewMcpServer {
  name: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

const mcpUrl = (path: string, channelKey?: string) =>
  `/api/web/mcp${path}${channelKey ? `?channelKey=${encodeURIComponent(channelKey)}` : ""}`;

export async function fetchMcpServers(channelKey?: string): Promise<McpServer[]> {
  return (await getJson<{ servers: McpServer[] }>(mcpUrl("", channelKey), "mcp")).servers;
}

async function mcpRequest(path: string, method: "POST" | "DELETE", body: unknown, channelKey?: string): Promise<McpServer[]> {
  return (await jsonRequest<{ servers: McpServer[] }>(mcpUrl(path, channelKey), method, body, "mcp")).servers;
}

export const addMcpServer = (server: NewMcpServer, channelKey?: string) => mcpRequest("", "POST", server, channelKey);
export const removeMcpServer = (name: string, channelKey?: string) => mcpRequest("", "DELETE", { name }, channelKey);
export const setMcpExposure = (name: string, exposure: McpExposure, channelKey?: string) => mcpRequest("/exposure", "POST", { name, exposure }, channelKey);
export const setMcpEnabled = (name: string, enabled: boolean, channelKey?: string) => mcpRequest("/enabled", "POST", { name, enabled }, channelKey);
export const reconnectMcpServer = (name: string, channelKey?: string) => mcpRequest("/reconnect", "POST", { name }, channelKey);

export type CronJob = import("../../../src/config/types.js").CronJobConfig;
export type CronPayload = Awaited<ReturnType<typeof import("../../../src/config/cron.js").cronPayload>>;
export type CronChange =
  | { action: "create"; job: CronJob }
  | { action: "update"; name: string; job: Partial<CronJob> }
  | { action: "delete"; name: string };

export function fetchCron(): Promise<CronPayload> {
  return getJson<CronPayload>("/api/web/cron", "cron");
}

export function updateCron(change: CronChange): Promise<CronPayload> {
  return jsonRequest<CronPayload>("/api/web/cron", "POST", change, "cron");
}
