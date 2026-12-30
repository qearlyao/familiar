import type { FamiliarAgentReply } from "../agent/factory.js";
import { thinkingDurationMs } from "./agent-events.js";
import type { AgentWorkQueue, ScheduledMessageBuilder } from "./agent-work-queue.js";
import type { ConversationRuntime } from "./conversation-runtime.js";
import { runAgentTurn } from "./turn.js";

export interface SchedulerDeliverySink {
	deliver(options: { reply: FamiliarAgentReply; parsedReply: { text: string; silent: boolean } }): Promise<string[]>;
}

export interface ScheduledTurnDeps {
	agentWork: Pick<AgentWorkQueue, "promptScheduledMessage" | "activeOwner">;
	delivery: SchedulerDeliverySink;
}

/** A turn nobody typed (a heartbeat, a cron job, a wake): it waits behind the work already queued, then
    its reply is delivered and logged like any other. False when `buildMessage` decided not to fire. */
export async function runScheduledTurn(
	{ agentWork, delivery }: ScheduledTurnDeps,
	jobKey: string,
	runtime: ConversationRuntime,
	buildMessage: ScheduledMessageBuilder,
): Promise<boolean> {
	const turn = await runAgentTurn(jobKey, runtime, (onEvent) =>
		agentWork.promptScheduledMessage(runtime, buildMessage, onEvent, { skipAmbient: true }),
	);
	if (!turn) return false;
	const { reply, parsedReply, modelError, summary, assistantMessageId } = turn;
	if (modelError)
		console.warn("Scheduled turn's model error withheld from chat platform; visible in WebUI", modelError);
	const messageIds = modelError ? [] : await delivery.deliver({ reply, parsedReply });
	await runtime.noteOutbound({
		text: parsedReply.text,
		messageIds,
		webMessageId: assistantMessageId,
		attachments: reply.attachments,
		thinking: summary.thinking,
		thinkingMs: thinkingDurationMs(summary),
		silent: parsedReply.silent,
		jobId: jobKey,
	});
	return true;
}
