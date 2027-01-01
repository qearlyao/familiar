import { isAllowedModel, parseModelRef, resolveProviderSetting } from "../models/index.js";
import { isRecord, readEnum } from "../util/guards.js";
import {
	BUILTIN_TOOLS,
	DISCORD_CHANNEL_TRIGGERS,
	DISCORD_DISPATCH_MODES,
	TOOL_REACHES,
	TTS_PROVIDERS,
	VOICE_KEEP_CHOICES,
	VOICE_LANGUAGES,
} from "./enums.js";
import { clearConfigOverride, loadConfigOverrides, setConfigOverride } from "./overrides.js";
import { readCronJobs } from "./sections.js";
import type { Config, ToolReach, TtsProvider, VoiceKeep, VoiceLanguage } from "./types.js";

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
	| "image_gen.enabled"
	| "image_gen.model"
	| "image_gen.fallback_model"
	| "media.understanding.audio.model"
	| "media.understanding.video.model"
	| "tools.reach"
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
	| "memory.ambient.weightIntensity";

export interface RegistryApplyContext {
	config: Config;
	scheduler: { rearmHeartbeat(): void };
	agent: { refreshTools(): Promise<void> };
}

export interface RegistryEntry {
	read(config: Config): unknown;
	validate(value: unknown, config: Config): unknown;
	write(config: Config, value: unknown): void;
	apply?(ctx: RegistryApplyContext): void | Promise<void>;
}

function requireBoolean(value: unknown, key: string): boolean {
	if (typeof value !== "boolean") throw new Error(`${key} must be a boolean`);
	return value;
}

function requireString(value: unknown, key: string, allowEmpty = false): string {
	if (typeof value !== "string") throw new Error(`${key} must be a string`);
	const trimmed = value.trim();
	if (!allowEmpty && !trimmed) throw new Error(`${key} must not be empty`);
	return trimmed;
}

function requireEnum<T extends string>(value: unknown, key: string, options: readonly T[]): T {
	const match = options.find((option) => option === value);
	if (match === undefined) throw new Error(`${key} must be one of: ${options.join(", ")}`);
	return match;
}

function requirePositiveInt(value: unknown, key: string): number {
	const n = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1) {
		throw new Error(`${key} must be a positive integer`);
	}
	return n;
}

function requireInt(value: unknown, key: string, min: number): number {
	const n = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(n) || !Number.isInteger(n) || n < min) {
		throw new Error(`${key} must be an integer >= ${min}`);
	}
	return n;
}

function requireNumberInRange(value: unknown, key: string, min: number, max: number): number {
	const n = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(n) || n < min || n > max) {
		throw new Error(`${key} must be a number between ${min} and ${max}`);
	}
	return n;
}

function requireNonNegativeInt(value: unknown, key: string): number {
	const n = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
		throw new Error(`${key} must be a non-negative integer`);
	}
	return n;
}

function requireNonNegativeNumber(value: unknown, key: string): number {
	const n = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(n) || n < 0) {
		throw new Error(`${key} must be a number >= 0`);
	}
	return n;
}

function understandingModelEntry(kind: "audio" | "video"): RegistryEntry {
	const key = `media.understanding.${kind}.model`;
	return {
		read: (config) => config.mediaUnderstanding[kind].model,
		validate: (value) => requireString(value, key),
		write: (config, value) => {
			config.mediaUnderstanding[kind].model = value as string;
		},
	};
}

export const CONFIG_REGISTRY: Record<ConfigKey, RegistryEntry> = {
	"discord.enabled": {
		read: (config) => config.discord.enabled,
		validate: (value) => requireBoolean(value, "discord.enabled"),
		write: (config, value) => {
			config.discord.enabled = value as boolean;
		},
	},
	"discord.dm_mode": {
		read: (config) => config.discord.dmMode,
		validate: (value) => readEnum(value, "discord.dm_mode", DISCORD_DISPATCH_MODES),
		write: (config, value) => {
			config.discord.dmMode = value as Config["discord"]["dmMode"];
		},
	},
	"discord.channel_mode": {
		read: (config) => config.discord.channelMode,
		validate: (value) => readEnum(value, "discord.channel_mode", DISCORD_DISPATCH_MODES),
		write: (config, value) => {
			config.discord.channelMode = value as Config["discord"]["channelMode"];
		},
	},
	"discord.channel_trigger": {
		read: (config) => config.discord.channelTrigger,
		validate: (value) => readEnum(value, "discord.channel_trigger", DISCORD_CHANNEL_TRIGGERS),
		write: (config, value) => {
			config.discord.channelTrigger = value as Config["discord"]["channelTrigger"];
		},
	},
	"discord.collect_debounce_ms": {
		read: (config) => config.discord.collectDebounceMs,
		validate: (value) => requirePositiveInt(value, "discord.collect_debounce_ms"),
		write: (config, value) => {
			config.discord.collectDebounceMs = value as number;
		},
	},
	"qq.enabled": {
		read: (config) => config.qq.enabled,
		validate: (value) => requireBoolean(value, "qq.enabled"),
		write: (config, value) => {
			config.qq.enabled = value as boolean;
		},
	},
	"heartbeat.enabled": {
		read: (config) => config.heartbeat.enabled,
		validate: (value) => requireBoolean(value, "heartbeat.enabled"),
		write: (config, value) => {
			config.heartbeat.enabled = value as boolean;
		},
		apply: ({ scheduler }) => {
			scheduler.rearmHeartbeat();
		},
	},
	"heartbeat.idleThresholdMs": {
		read: (config) => config.heartbeat.idleThresholdMs,
		validate: (value) => requirePositiveInt(value, "heartbeat.idleThresholdMs"),
		write: (config, value) => {
			config.heartbeat.idleThresholdMs = value as number;
		},
		apply: ({ scheduler }) => {
			scheduler.rearmHeartbeat();
		},
	},
	"heartbeat.intervalMs": {
		read: (config) => config.heartbeat.intervalMs,
		validate: (value) => requirePositiveInt(value, "heartbeat.intervalMs"),
		write: (config, value) => {
			config.heartbeat.intervalMs = value as number;
		},
		apply: ({ scheduler }) => {
			scheduler.rearmHeartbeat();
		},
	},
	"web.voice_context_messages": {
		read: (config) => config.web.voiceContextMessages,
		validate: (value) => requireNonNegativeInt(value, "web.voice_context_messages"),
		write: (config, value) => {
			config.web.voiceContextMessages = value as number;
		},
	},
	"web.voice_language": {
		read: (config) => config.web.voiceLanguage,
		validate: (value) => requireEnum(value, "web.voice_language", VOICE_LANGUAGES),
		write: (config, value) => {
			config.web.voiceLanguage = value as VoiceLanguage;
		},
	},
	"web.voice_keep": {
		read: (config) => config.web.voiceKeep,
		validate: (value) => requireEnum(value, "web.voice_keep", VOICE_KEEP_CHOICES),
		write: (config, value) => {
			config.web.voiceKeep = value as VoiceKeep;
		},
	},
	"tts.provider": {
		read: (config) => config.tts.provider,
		validate: (value) => requireEnum(value, "tts.provider", TTS_PROVIDERS),
		write: (config, value) => {
			config.tts.provider = value as TtsProvider;
		},
	},
	"tts.voice_id": {
		read: (config) => config.tts.voiceId,
		validate: (value) => requireString(value, "tts.voice_id", true),
		write: (config, value) => {
			config.tts.voiceId = value as string;
		},
	},
	"tts.model_id": {
		read: (config) => config.tts.modelId,
		validate: (value) => requireString(value, "tts.model_id"),
		write: (config, value) => {
			config.tts.modelId = value as string;
		},
	},
	"tts.voice_call_model_id": {
		read: (config) => config.tts.voiceCallModelId,
		validate: (value) => requireString(value, "tts.voice_call_model_id"),
		write: (config, value) => {
			config.tts.voiceCallModelId = value as string;
		},
	},
	"tts.cartesia.voice_id": {
		read: (config) => config.tts.cartesia.voiceId,
		validate: (value) => requireString(value, "tts.cartesia.voice_id", true),
		write: (config, value) => {
			config.tts.cartesia.voiceId = value as string;
		},
	},
	"tts.cartesia.model_id": {
		read: (config) => config.tts.cartesia.modelId,
		validate: (value) => requireString(value, "tts.cartesia.model_id"),
		write: (config, value) => {
			config.tts.cartesia.modelId = value as string;
		},
	},
	"image_gen.enabled": {
		read: (config) => config.imageGen.enabled,
		validate: (value) => requireBoolean(value, "image_gen.enabled"),
		write: (config, value) => {
			config.imageGen.enabled = value as boolean;
		},
	},
	"image_gen.model": {
		read: (config) => config.imageGen.model,
		validate: (value) => {
			if (typeof value !== "string") throw new Error("image_gen.model must be a string");
			const ref = parseModelRef(value);
			if (!ref) throw new Error("image_gen.model: format must be provider/model-id");
			return ref.key;
		},
		write: (config, value) => {
			config.imageGen.model = value as string;
		},
	},
	"image_gen.fallback_model": {
		read: (config) => config.imageGen.fallbackModel ?? "",
		validate: (value) => {
			if (value == null || value === "") return "";
			if (typeof value !== "string") throw new Error("image_gen.fallback_model must be a string");
			const ref = parseModelRef(value);
			if (!ref) throw new Error("image_gen.fallback_model: format must be provider/model-id");
			return ref.key;
		},
		write: (config, value) => {
			if (value == null || value === "") {
				config.imageGen.fallbackModel = undefined;
				return;
			}
			config.imageGen.fallbackModel = value as string;
		},
	},
	"media.understanding.audio.model": understandingModelEntry("audio"),
	"media.understanding.video.model": understandingModelEntry("video"),
	"tools.reach": {
		read: (config) => config.tools.reach,
		// pinned is the default, so it is stored as absence
		validate: (value) => {
			if (!isRecord(value)) throw new Error("tools.reach must be an object of tool name to reach");
			const reach: Record<string, ToolReach> = {};
			for (const [name, state] of Object.entries(value)) {
				if (!(BUILTIN_TOOLS as readonly string[]).includes(name))
					throw new Error(`tools.reach: unknown tool ${name}`);
				const read = readEnum(state, `tools.reach.${name}`, TOOL_REACHES);
				if (read !== "pinned") reach[name] = read;
			}
			return reach;
		},
		write: (config, value) => {
			config.tools.reach = value as Record<string, ToolReach>;
		},
		apply: ({ agent }) => agent.refreshTools(),
	},
	"memory.lcm.enabled": {
		read: (config) => config.memory.lcm.enabled,
		validate: (value) => requireBoolean(value, "memory.lcm.enabled"),
		write: (config, value) => {
			config.memory.lcm.enabled = value as boolean;
		},
	},
	"memory.lcm.model": {
		read: (config) => config.memory.lcm.model,
		validate: (value, config) => {
			if (typeof value !== "string") throw new Error("memory.lcm.model must be a string");
			const ref = parseModelRef(value);
			if (!ref) throw new Error("memory.lcm.model: format must be provider/model-id");
			if (!isAllowedModel(config, ref)) throw new Error(`memory.lcm.model is not allowlisted: ${ref.key}`);
			return ref.key;
		},
		write: (config, value) => {
			const ref = parseModelRef(value as string)!;
			config.memory.lcm.model = ref.key;
			config.memory.lcm.provider = ref.provider;
			config.memory.lcm.modelId = ref.id;
			config.memory.lcm.baseUrl = resolveProviderSetting(config.models.baseUrls, ref.provider, ref.id);
			config.memory.lcm.apiKeyEnv = resolveProviderSetting(config.models.apiKeyEnvs, ref.provider, ref.id);
		},
	},
	"memory.lcm.contextThreshold": {
		read: (config) => config.memory.lcm.contextThreshold,
		validate: (value) => requireNumberInRange(value, "memory.lcm.contextThreshold", 0, 1),
		write: (config, value) => {
			config.memory.lcm.contextThreshold = value as number;
		},
	},
	"memory.lcm.freshTailCount": {
		read: (config) => config.memory.lcm.freshTailCount,
		validate: (value) => requirePositiveInt(value, "memory.lcm.freshTailCount"),
		write: (config, value) => {
			config.memory.lcm.freshTailCount = value as number;
		},
	},
	"memory.lcm.leafChunkTokens": {
		read: (config) => config.memory.lcm.leafChunkTokens,
		validate: (value) => requirePositiveInt(value, "memory.lcm.leafChunkTokens"),
		write: (config, value) => {
			config.memory.lcm.leafChunkTokens = value as number;
		},
	},
	"memory.lcm.leafTargetTokens": {
		read: (config) => config.memory.lcm.leafTargetTokens,
		validate: (value) => requirePositiveInt(value, "memory.lcm.leafTargetTokens"),
		write: (config, value) => {
			config.memory.lcm.leafTargetTokens = value as number;
		},
	},
	"memory.lcm.condensedTargetTokens": {
		read: (config) => config.memory.lcm.condensedTargetTokens,
		validate: (value) => requirePositiveInt(value, "memory.lcm.condensedTargetTokens"),
		write: (config, value) => {
			config.memory.lcm.condensedTargetTokens = value as number;
		},
	},
	"memory.lcm.condenseGroupSize": {
		read: (config) => config.memory.lcm.condenseGroupSize,
		validate: (value) => requirePositiveInt(value, "memory.lcm.condenseGroupSize"),
		write: (config, value) => {
			config.memory.lcm.condenseGroupSize = value as number;
		},
	},
	"memory.lcm.maxSummaryDepth": {
		read: (config) => config.memory.lcm.maxSummaryDepth,
		validate: (value) => requirePositiveInt(value, "memory.lcm.maxSummaryDepth"),
		write: (config, value) => {
			config.memory.lcm.maxSummaryDepth = value as number;
		},
	},
	"memory.lcm.newSessionRetainDepth": {
		read: (config) => config.memory.lcm.newSessionRetainDepth,
		validate: (value) => requireInt(value, "memory.lcm.newSessionRetainDepth", -1),
		write: (config, value) => {
			config.memory.lcm.newSessionRetainDepth = value as number;
		},
	},
	"memory.ambient.enabled": {
		read: (config) => config.memory.ambient.enabled,
		validate: (value) => requireBoolean(value, "memory.ambient.enabled"),
		write: (config, value) => {
			config.memory.ambient.enabled = value as boolean;
		},
	},
	"memory.ambient.topK": {
		read: (config) => config.memory.ambient.topK,
		validate: (value) => requirePositiveInt(value, "memory.ambient.topK"),
		write: (config, value) => {
			config.memory.ambient.topK = value as number;
		},
	},
	"memory.ambient.minQueryLength": {
		read: (config) => config.memory.ambient.minQueryLength,
		validate: (value) => requireNonNegativeInt(value, "memory.ambient.minQueryLength"),
		write: (config, value) => {
			config.memory.ambient.minQueryLength = value as number;
		},
	},
	"memory.ambient.throttleSeconds": {
		read: (config) => config.memory.ambient.throttleSeconds,
		validate: (value) => requireNonNegativeInt(value, "memory.ambient.throttleSeconds"),
		write: (config, value) => {
			config.memory.ambient.throttleSeconds = value as number;
		},
	},
	"memory.ambient.weightSimilarity": {
		read: (config) => config.memory.ambient.weightSimilarity,
		validate: (value) => requireNonNegativeNumber(value, "memory.ambient.weightSimilarity"),
		write: (config, value) => {
			config.memory.ambient.weightSimilarity = value as number;
		},
	},
	"memory.ambient.weightValence": {
		read: (config) => config.memory.ambient.weightValence,
		validate: (value) => requireNonNegativeNumber(value, "memory.ambient.weightValence"),
		write: (config, value) => {
			config.memory.ambient.weightValence = value as number;
		},
	},
	"memory.ambient.weightRecency": {
		read: (config) => config.memory.ambient.weightRecency,
		validate: (value) => requireNonNegativeNumber(value, "memory.ambient.weightRecency"),
		write: (config, value) => {
			config.memory.ambient.weightRecency = value as number;
		},
	},
	"memory.ambient.weightIntensity": {
		read: (config) => config.memory.ambient.weightIntensity,
		validate: (value) => requireNonNegativeNumber(value, "memory.ambient.weightIntensity"),
		write: (config, value) => {
			config.memory.ambient.weightIntensity = value as number;
		},
	},
};

export const CONFIG_KEYS = Object.keys(CONFIG_REGISTRY) as ConfigKey[];

export function isConfigKey(value: unknown): value is ConfigKey {
	return typeof value === "string" && value in CONFIG_REGISTRY;
}

const defaultSnapshot = new Map<ConfigKey, unknown>();

export function snapshotConfigDefaults(config: Config): void {
	defaultSnapshot.clear();
	for (const key of CONFIG_KEYS) {
		defaultSnapshot.set(key, CONFIG_REGISTRY[key].read(config));
	}
}

export function getConfigDefault(key: ConfigKey): unknown {
	return defaultSnapshot.get(key);
}

export function applyConfigOverridesToConfig(config: Config): void {
	snapshotConfigDefaults(config);
	const overrides = loadConfigOverrides();
	for (const [key, value] of Object.entries(overrides)) {
		try {
			// cron owns its own queued route rather than a registry key, but its override still loads here
			if (key === "cron") config.cron.jobs = readCronJobs(value, "cron", "camel");
			else if (isConfigKey(key)) {
				const entry = CONFIG_REGISTRY[key];
				entry.write(config, entry.validate(value, config));
			}
		} catch (error) {
			console.warn(`Skipping invalid config override ${key}:`, error);
		}
	}
}

async function mutateConfig(
	key: ConfigKey,
	nextValue: unknown,
	persist: () => Promise<void>,
	ctx: RegistryApplyContext,
): Promise<void> {
	const entry = CONFIG_REGISTRY[key];
	const previous = entry.read(ctx.config);
	entry.write(ctx.config, nextValue);
	try {
		await persist();
		await entry.apply?.(ctx);
	} catch (error) {
		entry.write(ctx.config, previous);
		throw error;
	}
}

export async function commitConfigChange(key: ConfigKey, value: unknown, ctx: RegistryApplyContext): Promise<void> {
	await mutateConfig(key, value, () => setConfigOverride(key, value), ctx);
}

export async function clearConfigChange(key: ConfigKey, ctx: RegistryApplyContext): Promise<void> {
	await mutateConfig(key, getConfigDefault(key), () => clearConfigOverride(key), ctx);
}
