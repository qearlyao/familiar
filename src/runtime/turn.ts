import type { AgentEvent } from "@earendil-works/pi-agent-core";

import type { FamiliarAgentReply } from "../agent/factory.js";
import type { Config } from "../config/index.js";
import { messageId } from "../conversation/ids.js";
import {
	type AgentEventSummary,
	createAgentEventRecorder,
	modelErrorFromAgentEvent,
	storedAgentEventFromAgentEvent,
	updateAgentEventSummary,
} from "./agent-events.js";
import type { ConversationRuntime } from "./conversation-runtime.js";
import { isHeartbeatDue } from "./scheduler.js";
import { parseOutboundReply } from "./silent-marker.js";

/** what a scheduled turn's message builder returns when, on reaching the front of the queue, it no longer has a reason to fire */
export const TURN_SKIPPED = Symbol("turn-skipped");

export function isCanceledJob(error: unknown): boolean {
	if (!(error instanceof Error)) return false;
	return error.name === "CanceledJobError" || error.name === "AbortError" || /aborted|abort/i.test(error.message);
}

export function canceledJobError(): Error {
	const error = new Error("Job was canceled before completion.");
	error.name = "CanceledJobError";
	return error;
}

export function heartbeatStillDue(
	config: Config,
	now: number,
	lastUserInteractionAt: number,
	lastHeartbeatAt: string | undefined,
): boolean {
	return isHeartbeatDue({
		now,
		lastUserInteractionAt,
		lastHeartbeatAt,
		idleThresholdMs: config.heartbeat.idleThresholdMs,
		intervalMs: config.heartbeat.intervalMs,
	});
}

export async function runAgentTurn<R extends FamiliarAgentReply>(
	jobKey: string,
	runtime: ConversationRuntime,
	prompt: (onEvent: (event: AgentEvent) => Promise<void>) => Promise<R | typeof TURN_SKIPPED>,
): Promise<{
	reply: R;
	parsedReply: ReturnType<typeof parseOutboundReply>;
	modelError: string | undefined;
	summary: AgentEventSummary;
	assistantMessageId: string;
} | null> {
	const assistantMessageId = messageId();
	const summary: AgentEventSummary = { thinking: "" };
	let modelError: string | undefined;
	const recorder = createAgentEventRecorder((storedEvent) =>
		runtime.noteAgentEvent(jobKey, assistantMessageId, storedEvent, { notify: false }),
	);
	let reply: R | typeof TURN_SKIPPED;
	try {
		reply = await prompt(async (event) => {
			modelError ??= modelErrorFromAgentEvent(event);
			updateAgentEventSummary(summary, event);
			const storedEvent = storedAgentEventFromAgentEvent(event);
			if (storedEvent) {
				runtime.publishAgentEvent(jobKey, assistantMessageId, storedEvent);
				await recorder.record(storedEvent);
			}
		});
	} finally {
		await recorder.flush();
	}
	if (reply === TURN_SKIPPED) return null;
	return {
		reply,
		parsedReply: parseOutboundReply(reply.text),
		modelError,
		summary,
		assistantMessageId,
	};
}
