import type { FamiliarAgent } from "../agent/factory.js";
import type { ChatLogRecord } from "../conversation/chat-log.js";
import { toUnixMs } from "../conversation/ids.js";
import type { ContextBreakdown } from "../memory/lcm/types.js";
import { supportedThinkingLevels } from "../models/index.js";
import type { ChatSession } from "../runtime/agent-core.js";
import { isRecord } from "../util/guards.js";

export function commandArgs(command: string, args: unknown): string {
	if (typeof args === "string") return args.trim();
	if (!isRecord(args)) return "";
	if (command === "model") return typeof args.model === "string" ? args.model : "";
	if (command === "thinking") return typeof args.level === "string" ? args.level : "";
	if (command === "channel-trigger") return typeof args.trigger === "string" ? args.trigger : "";
	return "";
}

export function agentSettingsPayload(
	familiarAgent: FamiliarAgent,
	channelKey: string,
	personaName: string,
): Record<string, unknown> {
	const { model } = familiarAgent.resolveChannelModel(channelKey);
	return {
		model: familiarAgent.getModel(channelKey),
		thinking: familiarAgent.getThinkingLevel(channelKey),
		supportedThinking: supportedThinkingLevels(model),
		persona: { name: personaName },
	};
}

/** what the last reply reported using; nothing yet if /new came after it */
export function lastContextTokens(records: readonly ChatLogRecord[]): number | undefined {
	for (let i = records.length - 1; i >= 0; i--) {
		const record = records[i];
		if (record.type === "runtime" && record.event === "reset") return undefined;
		if (record.type !== "agent_event" || record.event.type !== "message_end") continue;
		const usage = record.event.usage;
		if (usage) return usage.input + usage.cacheRead + usage.cacheWrite + usage.output;
	}
	return undefined;
}

/** The last thing actually said in a thread, so the picker can show a voice rather than a title. */
export function lastSaid(records: readonly ChatLogRecord[]): { text: string; ts: number } | undefined {
	for (let i = records.length - 1; i >= 0; i--) {
		const record = records[i];
		const said = record.type === "inbound" || (record.type === "outbound" && !record.silent);
		if (said && record.text.trim()) return { text: record.text.trim(), ts: toUnixMs(record.ts) };
	}
	return undefined;
}

export function sessionDto(
	session: ChatSession,
	context?: { tokens: number; limit: number; breakdown?: ContextBreakdown },
	last?: { text: string; ts: number },
): Record<string, unknown> {
	return {
		last,
		key: session.key,
		label: session.label,
		service: session.channel.service,
		scope: session.channel.scope,
		channelId: session.channel.channelId,
		channelName: session.channel.channelName,
		threadId: session.channel.threadId,
		isDefault: session.isDefault,
		context,
	};
}
