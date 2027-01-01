import type {
	CacheRetention,
	CronDeliveryMode,
	CronFrequency,
	DefaultPlatform,
	DiscordChannelTrigger,
	DiscordChunkMode,
	DiscordDispatchMode,
	DiscordReplyMode,
	ImageGenApi,
	McpExposure,
	MediaUnderstandingProvider,
	MemoryEmbeddingFormat,
	ThinkingLevel,
	ToolReach,
	TtsProvider,
	VoiceKeep,
	VoiceLanguage,
	WakeTrust,
	WebAuthMode,
} from "./types.js";

export const CACHE_RETENTIONS = ["none", "short", "long"] as const satisfies readonly CacheRetention[];
export const THINKING_LEVELS = [
	"off",
	"minimal",
	"low",
	"medium",
	"high",
	"xhigh",
	"max",
] as const satisfies readonly ThinkingLevel[];
export const DISCORD_REPLY_MODES = ["plain", "reply"] as const satisfies readonly DiscordReplyMode[];
export const DISCORD_CHUNK_MODES = ["simple", "paragraph", "newline"] as const satisfies readonly DiscordChunkMode[];
export const DISCORD_DISPATCH_MODES = ["steer", "queue", "collect"] as const satisfies readonly DiscordDispatchMode[];
export const DISCORD_CHANNEL_TRIGGERS = ["mention", "always"] as const satisfies readonly DiscordChannelTrigger[];
export const DEFAULT_PLATFORMS = ["discord", "qq", "web"] as const satisfies readonly DefaultPlatform[];
export const CRON_FREQUENCIES = [
	"once",
	"hourly",
	"daily",
	"weekly",
	"monthly",
] as const satisfies readonly CronFrequency[];
export const CRON_DELIVERY_MODES = ["queue", "follow_up"] as const satisfies readonly CronDeliveryMode[];
export const WEB_AUTH_MODES = ["tailscale-only", "bearer", "public-2fa"] as const satisfies readonly WebAuthMode[];
export const TTS_PROVIDERS = ["elevenlabs", "cartesia"] as const satisfies readonly TtsProvider[];
export const VOICE_LANGUAGES = ["auto", "en"] as const satisfies readonly VoiceLanguage[];
export const VOICE_KEEP_CHOICES = ["ask", "transcript", "summary", "discard"] as const satisfies readonly VoiceKeep[];
export const IMAGE_GEN_APIS = [
	"openrouter-images",
	"openai-images",
	"google-images",
] as const satisfies readonly ImageGenApi[];

/**
 * Wire style used when `image_gen.apis` does not name a provider. Providers
 * with a known native image endpoint default to it; everything else speaks
 * OpenRouter's Image API.
 */
export const DEFAULT_IMAGE_GEN_API: ImageGenApi = "openrouter-images";

export const DEFAULT_IMAGE_GEN_APIS: Record<string, ImageGenApi> = {
	openai: "openai-images",
	xai: "openai-images",
	google: "google-images",
};
export const MEDIA_UNDERSTANDING_PROVIDERS = [
	"groq",
	"google",
] as const satisfies readonly MediaUnderstandingProvider[];
export const MEMORY_EMBEDDING_FORMATS = [
	"gemini",
	"openai",
	"voyage",
] as const satisfies readonly MemoryEmbeddingFormat[];
export const MCP_EXPOSURES = [
	"codemode",
	"codemode-deferred",
	"deferred",
	"direct",
] as const satisfies readonly McpExposure[];
export const TOOL_REACHES = ["pinned", "loadable", "off"] as const satisfies readonly ToolReach[];
/** the tools they're born holding, in the order they're declared */
export const BUILTIN_TOOLS = [
	"bash",
	"read",
	"write",
	"edit",
	"cron",
	"tts",
	"image_gen",
	"send_file",
	"keep_moment",
	"react",
	"search_web",
	"fetch_web",
	"memory_recall",
	"memory_open",
	"codemode",
] as const;
export const WAKE_TRUSTS = ["external", "trusted"] as const satisfies readonly WakeTrust[];
