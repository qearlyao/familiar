import type { AgentEvent, AgentMessage } from "@earendil-works/pi-agent-core";

import type { FamiliarAgent, FamiliarAgentReply, FamiliarPromptOptions } from "../agent/factory.js";
import type { StoredAttachment } from "../conversation/chat-log.js";
import { promptImagesFromAttachments } from "../media/inbound-attachments.js";
import type { ConversationRuntime } from "./conversation-runtime.js";
import { canceledJobError, TURN_SKIPPED } from "./turn.js";

/** runs when the turn reaches the front of the queue, so it sees the conversation as it is by then */
export type ScheduledMessageBuilder = () =>
	| AgentMessage
	| typeof TURN_SKIPPED
	| Promise<AgentMessage | typeof TURN_SKIPPED>;

export type AgentWorkQueue = ReturnType<typeof createAgentWorkQueue>;

export function createAgentWorkQueue(deps: { familiarAgent: FamiliarAgent }) {
	let activeAgentOwner: string | undefined;
	let agentWorkQueue = Promise.resolve();

	const enqueueAgentWork = <T>(work: () => Promise<T>): Promise<T> => {
		const run = agentWorkQueue.then(work);
		agentWorkQueue = run.then(
			() => undefined,
			() => undefined,
		);
		return run;
	};

	const promptForRuntime = async (
		runtime: ConversationRuntime,
		jobId: string,
		prompt: string,
		attachments: StoredAttachment[] = [],
		onEvent?: (event: AgentEvent) => void | Promise<void>,
		onTurnEnd?: () => void | Promise<void>,
	): Promise<FamiliarAgentReply> => {
		return enqueueAgentWork(async () => {
			if (!runtime.hasActiveJob(jobId)) throw canceledJobError();
			activeAgentOwner = runtime.channelKey;
			try {
				const promptImages = await promptImagesFromAttachments(attachments);
				const input = [prompt, promptImages.promptSuffix].filter(Boolean).join("\n");
				const ambientQuery = runtime.ambientQueryForActiveJob(jobId);
				const reactions = runtime.pendingReactionNotes();
				const notes = [...runtime.notesForActiveJob(jobId), ...(reactions?.texts ?? [])];
				const reply = await deps.familiarAgent.prompt(runtime.channelKey, input, promptImages.images, onEvent, {
					...(ambientQuery !== undefined ? { ambientQuery } : {}),
					...(notes.length ? { notes } : {}),
					referenceAttachments: attachments,
					onTurnEnd,
				});
				if (!runtime.hasActiveJob(jobId)) throw canceledJobError();
				if (reactions) await runtime.noteReactionsDelivered(reactions.throughRecordId);
				return reply;
			} finally {
				if (activeAgentOwner === runtime.channelKey) activeAgentOwner = undefined;
			}
		});
	};

	const promptScheduledMessage = async (
		runtime: ConversationRuntime,
		buildMessage: ScheduledMessageBuilder,
		onEvent?: (event: AgentEvent) => void | Promise<void>,
		options?: FamiliarPromptOptions,
	): Promise<FamiliarAgentReply | typeof TURN_SKIPPED> => {
		return enqueueAgentWork(async () => {
			const message = await buildMessage();
			if (message === TURN_SKIPPED) return message;
			// a scheduled turn has no slice of its own, so a call kept since the last turn rides along with it
			const pending = runtime.pendingCallNotes();
			const reactions = runtime.pendingReactionNotes();
			const notes = [...(pending?.texts ?? []), ...(reactions?.texts ?? [])];
			activeAgentOwner = runtime.channelKey;
			try {
				const reply = await deps.familiarAgent.promptMessage(runtime.channelKey, message, onEvent, {
					...options,
					notes,
				});
				if (pending) await runtime.noteCallsDelivered(pending.throughRecordId);
				if (reactions) await runtime.noteReactionsDelivered(reactions.throughRecordId);
				return reply;
			} finally {
				if (activeAgentOwner === runtime.channelKey) activeAgentOwner = undefined;
			}
		});
	};

	return {
		promptForRuntime,
		promptScheduledMessage,
		get activeOwner(): string | undefined {
			return activeAgentOwner;
		},
	};
}
