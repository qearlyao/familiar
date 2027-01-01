import type { OpenRouterRouting } from "@earendil-works/pi-ai";
import type { ModelThinkingLevel } from "@earendil-works/pi-ai/compat";
import type { ProviderCompat } from "@earendil-works/pi-ai/providers/compat-schema";

export type CacheRetention = "none" | "short" | "long";
export type ThinkingLevel = ModelThinkingLevel;
export type DiscordReplyMode = "plain" | "reply";
export type DiscordChunkMode = "simple" | "paragraph" | "newline";
export type DiscordDispatchMode = "steer" | "queue" | "collect";
export type DiscordChannelTrigger = "mention" | "always";
export type CronFrequency = "once" | "hourly" | "daily" | "weekly" | "monthly";
export type CronDeliveryMode = "queue" | "follow_up";
export interface CronJobConfig {
	name: string;
	enabled: boolean;
	frequency: CronFrequency;
	deliveryMode: CronDeliveryMode;
	prompt: string;
	runAt?: string;
	time?: string;
	minute?: number;
	weekday?: number;
	day?: number;
}
/** external: other people's or agents' words, marked as such; trusted: the owner's own automation, taken at its word */
export type WakeTrust = "external" | "trusted";
export interface WakeSourceConfig {
	key: string;
	trust: WakeTrust;
	minIntervalMs: number;
}
export type WebAuthMode = "tailscale-only" | "bearer" | "public-2fa";
/** what you speak on a call: a code ElevenLabs takes, or auto to let it work the language out */
export type VoiceLanguage = "auto" | "en";
/** what a finished voice call leaves in the chat, or "ask" to decide each time */
export type VoiceKeep = "ask" | "transcript" | "summary" | "discard";
export type TtsProvider = "elevenlabs" | "cartesia";
export type ImageGenApi = "openrouter-images" | "openai-images" | "google-images";
export type ToolReach = "pinned" | "loadable" | "off";
export type McpExposure = "codemode" | "codemode-deferred" | "deferred" | "direct";
export type MediaUnderstandingProvider = "groq" | "google";
export type MemoryEmbeddingFormat = "gemini" | "openai" | "voyage";
export type DefaultPlatform = "discord" | "qq" | "web";

export type ConfiguredModelInput = "text" | "image";

export interface ConfiguredModelDefinition {
	id: string;
	name?: string;
	reasoning?: boolean;
	input?: ConfiguredModelInput[];
	contextWindow?: number;
	maxTokens?: number;
	compat?: ProviderCompat;
}

export interface ConfiguredProviderDefinition {
	api?: string;
	reasoning?: boolean;
	input?: ConfiguredModelInput[];
	contextWindow?: number;
	maxTokens?: number;
	compat?: ProviderCompat;
	models: ConfiguredModelDefinition[];
}

export interface TtsVoiceSettings {
	stability: number;
	similarityBoost: number;
	style: number;
	speed: number;
	useSpeakerBoost: boolean;
}

export interface McpServerConfig {
	command?: string;
	args?: string[];
	env?: Record<string, string>;
	url?: string;
	headers?: Record<string, string>;
	/**
	 * how its tools are reached: codemode (default) lists them in codemode within its budget,
	 * codemode-deferred leaves them for api(), deferred waits for tool_search, direct
	 * declares them in every request. scripts reach all of them either way.
	 */
	exposure: McpExposure;
	/** set aside without being taken away: nothing connects while it's off */
	enabled: boolean;
}

export interface Config {
	workspacePath: string;
	defaultPlatform?: DefaultPlatform;
	discord: {
		enabled: boolean;
		token?: string;
		ownerId?: string;
		allowedChannels: string[];
		replyMode: DiscordReplyMode;
		chunkMode: DiscordChunkMode;
		dmMode: DiscordDispatchMode;
		channelMode: DiscordDispatchMode;
		channelTrigger: DiscordChannelTrigger;
		collectDebounceMs: number;
		allowBotMessages: boolean;
	};
	qq: {
		enabled: boolean;
		wsUrl?: string;
		token?: string;
		ownerId?: string;
		allowedGroups: string[];
	};
	web: {
		port: number;
		authMode: WebAuthMode;
		/** how many recent main-chat messages open a voice call */
		voiceContextMessages: number;
		voiceLanguage: VoiceLanguage;
		voiceKeep: VoiceKeep;
		bearerToken?: string;
		totpSecret?: string;
		bindAddress: string;
	};
	agent: {
		model: string;
		cacheRetention: CacheRetention;
		thinkingLevel: ThinkingLevel;
	};
	heartbeat: {
		enabled: boolean;
		idleThresholdMs: number;
		intervalMs: number;
	};
	mcp: {
		servers: Record<string, McpServerConfig>;
	};
	cron: {
		pollMs: number;
		jobs: CronJobConfig[];
	};
	wake: {
		/** who may ring POST /api/wake, by name */
		sources: Record<string, WakeSourceConfig>;
	};
	models: {
		allow: string[];
		baseUrls: Record<string, string>;
		apiKeyEnvs: Record<string, string>;
		openRouterRouting: Record<string, OpenRouterRouting>;
		providers: Record<string, ConfiguredProviderDefinition>;
	};
	tts: {
		provider: TtsProvider;
		apiKeyEnv: string;
		voiceId: string;
		modelId: string;
		voiceCallModelId: string;
		outputFormat: string;
		maxInputChars: number;
		voiceSettings: TtsVoiceSettings;
		cartesia: {
			apiKeyEnv: string;
			voiceId: string;
			modelId: string;
		};
	};
	tools: {
		/** built-in tools not named here are pinned */
		reach: Record<string, ToolReach>;
	};
	imageGen: {
		enabled: boolean;
		model: string;
		fallbackModel?: string;
		apis: Record<string, ImageGenApi>;
		timeoutMs: number;
	};
	mediaUnderstanding: {
		audio: {
			provider: string;
			model: string;
			baseUrl: string;
			apiKeyEnv: string;
		};
		video: {
			provider: MediaUnderstandingProvider;
			model: string;
			baseUrl?: string;
			apiKeyEnv: string;
		};
	};
	persona: {
		soul: string;
		user: string;
		contact: string;
		memory: string;
	};
	media: {
		generatedRetentionDays: number;
	};
	data: {
		chat: {
			retentionDays: number;
		};
		transcripts: {
			retentionDays: number;
		};
		payloads: {
			/** full request bodies; off by default since each one re-serializes the whole context */
			enabled: boolean;
			retentionDays: number;
		};
	};
	workspace: {
		dataDir: string;
	};
	memory: {
		rootDir: string;
		indexDir: string;
		lcmDir: string;
		diariesDir: string;
		notesDir: string;
		archiveDir: string;
		embedding: {
			format: MemoryEmbeddingFormat;
			provider: string;
			model: string;
			baseUrl: string;
			apiKeyEnv: string;
			dimensions: number;
			batchSize: number;
		};
		ambient: {
			enabled: boolean;
			topK: number;
			minQueryLength: number;
			throttleSeconds: number;
			weightSimilarity: number;
			weightValence: number;
			weightRecency: number;
			weightIntensity: number;
		};
		lcm: {
			enabled: boolean;
			model: string;
			provider: string;
			modelId: string;
			baseUrl?: string;
			apiKeyEnv?: string;
			contextThreshold: number;
			freshTailCount: number;
			freshTailMaxTokens?: number;
			leafChunkTokens: number;
			leafTargetTokens: number;
			condensedTargetTokens: number;
			condenseGroupSize: number;
			maxSummaryDepth: number;
			newSessionRetainDepth: number;
			maxRounds: number;
			cacheTtlMs: number;
			cacheTouchSlackMs: number;
			criticalOverflowTokens: number;
			timeoutMs: number;
			prompt?: string;
			promptPath?: string;
			systemPrompt?: string;
			systemPromptPath?: string;
		};
	};
}
