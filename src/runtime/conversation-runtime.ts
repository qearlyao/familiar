import { randomUUID } from "node:crypto";
import type { DiscordChannelTrigger } from "../config/index.js";
import {
	buildRecordBase,
	type ChatChannelRef,
	type ChatLog,
	type ChatLogRecord,
	hiddenWebMessageIds,
	type InboundChatRecord,
	type JobTrigger,
	type OutboundChatRecord,
	type StoredAgentEvent,
	type StoredAttachment,
} from "../conversation/chat-log.js";
import { type ControlCommand, parseControlCommandText } from "../conversation/control-commands.js";
import { ReactionRefused, reactionEmoji, reactionNoteLine } from "../conversation/reactions.js";
import { promptAttachmentNotes } from "../media/inbound-attachments.js";
import { formatLocalTimestamp } from "../util/time.js";
import { parseAgentReply } from "./silent-marker.js";

export interface InboundMessageInput {
	messageId: string;
	authorId: string;
	authorName?: string;
	text: string;
	isBot?: boolean;
	mentionedBot?: boolean;
	attachments?: InboundChatRecord["attachments"];
	call?: InboundChatRecord["call"];
	remoteTimestamp?: string;
	checkpoint?: {
		cursor?: string;
		messageId?: string;
	};
}

export interface InboundDispatchOptions {
	mode?: "queue" | "collect";
	channelTrigger?: DiscordChannelTrigger;
}

export interface CollectDispatchOptions {
	channelTrigger?: DiscordChannelTrigger;
}

export interface ParsedControlCommand {
	command: ControlCommand;
	args: string;
}

export interface QueuedJob {
	jobId: string;
	trigger: JobTrigger;
	triggerRecordId: number;
	queuedRecordId: number;
}

export interface DispatchableJob {
	job: QueuedJob;
	prompt: string;
	attachments: StoredAttachment[];
	triggerMessageId?: string;
}

interface LatestAssistantTurn {
	record?: OutboundChatRecord;
	messageId: string;
	jobId?: string;
	attachments: StoredAttachment[];
}

export interface ConversationStatus {
	channelKey: string;
	logDir: string;
	queueLength: number;
	hasActiveJob: boolean;
	recordCount: number;
	lastRecordId: number;
	armed: boolean;
}

export type RuntimeRecordListener = (record: ChatLogRecord) => void | Promise<void>;
export type RuntimeAgentEventListener = (event: {
	jobId: string;
	messageId: string;
	event: StoredAgentEvent;
	ts: number;
}) => void | Promise<void>;

function formatAuthor(authorName: string | undefined, authorId: string): string {
	return authorName ? `${authorName} (uid:${authorId})` : `uid:${authorId}`;
}

function formatPromptRecord(record: InboundChatRecord): string {
	const text = record.text.trim() || "(no text)";
	const author = record.authorName?.trim()
		? `${record.authorName.trim()} uid:${record.authorId}`
		: `uid:${record.authorId}`;
	const attachmentText = record.attachments.length ? `\n${promptAttachmentNotes(record.attachments)}` : "";
	// the #id is what the react tool takes; it is the record's place in this chat's log
	return `[${author} @ ${formatLocalTimestamp(record.ts)} #${record.recordId}] ${text}${attachmentText}`;
}

function getTriggerRecord(records: ChatLogRecord[], job: QueuedJob): InboundChatRecord | undefined {
	const record = records.find((candidate) => candidate.recordId === job.triggerRecordId);
	return record?.type === "inbound" ? record : undefined;
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export class ConversationRuntime {
	readonly channel: ChatChannelRef;
	readonly channelKey: string;
	// A one-to-one conversation with the owner. The shared owner DM carries scope "web",
	// while a platform-specific DM carries "dm"; both behave the same way.
	readonly isDirect: boolean;
	private readonly log: ChatLog;
	readonly ownerId: string;
	private readonly botUserId?: string;
	private records: ChatLogRecord[] = [];
	private nextRecordId = 1;
	private armedAfterRecordId: number | undefined;
	private lastUserInteractionAt = 0;
	private pendingJobs: QueuedJob[] = [];
	private activeJob: QueuedJob | undefined;
	private lastQueuedTriggerRecordId = 0;
	private lastCompletedTriggerRecordId = 0;
	private lastNotedCallRecordId = 0;
	private lastNotedReactionRecordId = 0;
	private queuedTriggerByJobId = new Map<string, number>();
	private listeners = new Set<RuntimeRecordListener>();
	private agentEventListeners = new Set<RuntimeAgentEventListener>();

	private constructor(options: {
		channelKey: string;
		log: ChatLog;
		ownerId: string;
		botUserId?: string;
	}) {
		this.channel = options.log.channel;
		this.channelKey = options.channelKey;
		this.isDirect = this.channel.scope === "dm" || this.channel.scope === "web";
		this.log = options.log;
		this.ownerId = options.ownerId;
		this.botUserId = options.botUserId;
	}

	static async connect(options: {
		channelKey: string;
		log: ChatLog;
		ownerId: string;
		botUserId?: string;
	}): Promise<ConversationRuntime> {
		const runtime = new ConversationRuntime(options);
		await runtime.initialize();
		return runtime;
	}

	private async initialize(): Promise<void> {
		await this.log.acquire(`familiar-${process.pid}-${this.channelKey}`);
		try {
			this.records = await this.log.read();
			this.nextRecordId = this.records.reduce((max, record) => Math.max(max, record.recordId), 0) + 1;
			this.lastUserInteractionAt = this.findLastUserInteractionAt();
			this.rebuildPendingJobs();
		} catch (error) {
			await this.log.release().catch(() => undefined);
			throw error;
		}
	}

	private findLastUserInteractionAt(): number {
		for (let index = this.records.length - 1; index >= 0; index--) {
			const record = this.records[index];
			if (!record || record.type !== "inbound" || !this.isOwnerMessage(record)) continue;
			const parsed = Date.parse(record.ts);
			if (Number.isFinite(parsed)) return parsed;
		}
		return Date.now();
	}

	private rebuildPendingJobs(): void {
		this.lastQueuedTriggerRecordId = 0;
		this.lastCompletedTriggerRecordId = 0;
		this.lastNotedCallRecordId = 0;
		this.lastNotedReactionRecordId = 0;
		this.queuedTriggerByJobId.clear();
		const terminalJobIds = new Set<string>();
		const queuedJobs: QueuedJob[] = [];
		for (const record of this.records) {
			this.indexRecordForTriggers(record);
			if (record.type === "job_completed" || record.type === "job_failed") terminalJobIds.add(record.jobId);
			if (record.type === "outbound" && record.jobId) terminalJobIds.add(record.jobId);
			if (record.type === "job_queued") {
				queuedJobs.push({
					jobId: record.jobId,
					trigger: record.trigger,
					triggerRecordId: record.triggerRecordId,
					queuedRecordId: record.recordId,
				});
			}
		}
		this.pendingJobs = queuedJobs.filter((job) => !terminalJobIds.has(job.jobId));
	}

	private indexRecordForTriggers(record: ChatLogRecord): void {
		if (record.type === "job_queued") {
			this.queuedTriggerByJobId.set(record.jobId, record.triggerRecordId);
			this.lastQueuedTriggerRecordId = Math.max(this.lastQueuedTriggerRecordId, record.triggerRecordId);
		}
		if (record.type === "assistant_retry") {
			this.queuedTriggerByJobId.set(record.jobId, record.triggerRecordId);
		}
		if (record.type === "call_noted") {
			this.lastNotedCallRecordId = Math.max(this.lastNotedCallRecordId, record.throughRecordId);
		}
		if (record.type === "reaction_noted") {
			this.lastNotedReactionRecordId = Math.max(this.lastNotedReactionRecordId, record.throughRecordId);
		}
		if (record.type === "job_completed") {
			this.lastCompletedTriggerRecordId = Math.max(this.lastCompletedTriggerRecordId, record.triggerRecordId);
		}
		if (record.type === "outbound" && record.jobId) {
			const triggerRecordId = this.queuedTriggerByJobId.get(record.jobId);
			if (triggerRecordId !== undefined) {
				this.lastCompletedTriggerRecordId = Math.max(this.lastCompletedTriggerRecordId, triggerRecordId);
			}
		}
	}

	async disconnect(): Promise<void> {
		await this.log.release();
	}

	getLastUserInteractionAt(): number {
		return this.lastUserInteractionAt;
	}

	async armAfterCurrentTail(): Promise<void> {
		this.armedAfterRecordId = this.records.at(-1)?.recordId ?? 0;
		await this.appendRecord({
			type: "runtime",
			...buildRecordBase(this.channel, this.nextRecordId),
			event: "armed",
			detail: `armed after record ${this.armedAfterRecordId}`,
		});
	}

	/** the web chat draws heartbeat and cron as pills; a cron's detail is its job name */
	async noteRuntimeEvent(event: "heartbeat" | "heartbeat_failed" | "cron", detail: string): Promise<void> {
		await this.appendRecord({
			type: "runtime",
			...buildRecordBase(this.channel, this.nextRecordId),
			event,
			detail,
		});
	}

	private async appendRecord(
		record: ChatLogRecord,
		options: { notify?: boolean; waitForListeners?: boolean } = {},
	): Promise<void> {
		this.records.push(record);
		this.indexRecordForTriggers(record);
		this.nextRecordId = Math.max(this.nextRecordId, record.recordId + 1);
		if (record.type === "inbound" && this.isOwnerMessage(record)) {
			const parsed = Date.parse(record.ts);
			this.lastUserInteractionAt = Number.isFinite(parsed) ? parsed : Date.now();
		}
		await this.log.append(record);
		if (options.notify === false) return;
		const pending: Promise<void>[] = [];
		for (const listener of this.listeners) {
			const result = Promise.resolve(listener(record));
			if (options.waitForListeners) pending.push(result);
			else void result.catch((error) => console.error(`runtime listener failed for ${this.channelKey}`, error));
		}
		if (options.waitForListeners) await Promise.all(pending);
	}

	subscribe(listener: RuntimeRecordListener): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	subscribeAgentEvents(listener: RuntimeAgentEventListener): () => void {
		this.agentEventListeners.add(listener);
		return () => {
			this.agentEventListeners.delete(listener);
		};
	}

	publishAgentEvent(jobId: string, messageId: string, event: StoredAgentEvent): void {
		const payload = { jobId, messageId, event, ts: Date.now() };
		for (const listener of this.agentEventListeners) {
			void Promise.resolve(listener(payload)).catch((error) =>
				console.error(`runtime agent event listener failed for ${this.channelKey}`, error),
			);
		}
	}

	private isOwnerMessage(input: Pick<InboundMessageInput, "authorId" | "isBot">): boolean {
		if (input.isBot) return false;
		return input.authorId === this.ownerId;
	}

	private canRecordTrigger(record: InboundChatRecord, options: InboundDispatchOptions = {}): JobTrigger | undefined {
		if (this.armedAfterRecordId === undefined) return undefined;
		if (record.recordId <= this.armedAfterRecordId) return undefined;
		if (record.recordId <= this.lastQueuedTriggerRecordId) return undefined;
		if (this.isDirect) {
			if (!this.isOwnerMessage(record)) return undefined;
			return options.mode === "collect" ? undefined : "dm";
		}
		if (options.mode === "collect") return undefined;
		if (options.channelTrigger === "always") return "message";
		return record.mentionedBot ? "mention" : undefined;
	}

	hasActiveJob(jobId?: string): boolean {
		if (!this.activeJob) return false;
		return jobId ? this.activeJob.jobId === jobId : true;
	}

	parseControlCommand(
		input: Pick<InboundMessageInput, "authorId" | "isBot" | "mentionedBot" | "text">,
	): ParsedControlCommand | undefined {
		if (!this.isOwnerMessage(input)) return undefined;
		let text = input.text;
		if (this.botUserId) text = text.replace(new RegExp(`<@!?${escapeRegExp(this.botUserId)}>`, "g"), " ");
		const normalized = text.replace(/\s+/g, " ").trim();
		const slashCommand = normalized.startsWith("/");
		const explicitBotCommand = input.mentionedBot === true;
		if (!slashCommand && !explicitBotCommand) return undefined;
		return parseControlCommandText(normalized, { allowBare: explicitBotCommand });
	}

	async noteControlCommand(input: InboundMessageInput, control: ParsedControlCommand): Promise<void> {
		await this.appendRecord({
			type: "control",
			...buildRecordBase(this.channel, this.nextRecordId),
			command: control.command,
			args: control.args || undefined,
			messageId: input.messageId,
			authorId: input.authorId,
			authorName: input.authorName,
			text: input.text.trim(),
		});
		if (input.checkpoint) await this.noteCheckpoint(input.checkpoint);
	}

	async ingestInbound(
		input: InboundMessageInput,
		options: InboundDispatchOptions = {},
	): Promise<{ record: InboundChatRecord; jobQueued: boolean }> {
		const record: InboundChatRecord = {
			type: "inbound",
			...buildRecordBase(this.channel, this.nextRecordId),
			ts: input.remoteTimestamp || new Date().toISOString(),
			messageId: input.messageId,
			authorId: input.authorId,
			authorName: input.authorName,
			text: input.text.trim(),
			isBot: input.isBot ?? false,
			mentionedBot: input.mentionedBot ?? false,
			attachments: input.attachments ?? [],
			call: input.call,
		};
		await this.appendRecord(record);
		if (input.checkpoint) await this.noteCheckpoint(input.checkpoint);
		const trigger = this.canRecordTrigger(record, options);
		if (!trigger) return { record, jobQueued: false };
		await this.queueTrigger(record, trigger);
		return { record, jobQueued: true };
	}

	async queueLatestTrigger(options: CollectDispatchOptions = {}): Promise<QueuedJob | undefined> {
		const record = this.getLatestQueueableInbound(options);
		if (!record) return undefined;
		const trigger = this.isDirect ? "dm" : options.channelTrigger === "always" ? "message" : "mention";
		return this.queueTrigger(record, trigger);
	}

	buildSteerPromptForRecord(record: InboundChatRecord): string {
		return formatPromptRecord(record);
	}

	private getLatestQueueableInbound(options: CollectDispatchOptions): InboundChatRecord | undefined {
		const lastQueuedTriggerRecordId = this.lastQueuedTriggerRecordId;
		let latest: InboundChatRecord | undefined;
		let sawMention = false;
		for (let index = this.records.length - 1; index >= 0; index--) {
			const record = this.records[index];
			if (record?.type !== "inbound") continue;
			if (this.armedAfterRecordId === undefined) return undefined;
			if (record.recordId <= this.armedAfterRecordId || record.recordId <= lastQueuedTriggerRecordId) break;
			if (this.isDirect) {
				if (!this.isOwnerMessage(record)) continue;
				return record;
			}
			latest ??= record;
			if (record.mentionedBot) sawMention = true;
		}
		if (options.channelTrigger === "always") return latest;
		return sawMention ? latest : undefined;
	}

	private async queueTrigger(record: InboundChatRecord, trigger: JobTrigger): Promise<QueuedJob> {
		const queuedRecord = {
			type: "job_queued",
			...buildRecordBase(this.channel, this.nextRecordId),
			jobId: randomUUID(),
			trigger,
			triggerRecordId: record.recordId,
		} as const;
		await this.appendRecord(queuedRecord);
		const job = {
			jobId: queuedRecord.jobId,
			trigger: queuedRecord.trigger,
			triggerRecordId: queuedRecord.triggerRecordId,
			queuedRecordId: queuedRecord.recordId,
		};
		this.pendingJobs.push(job);
		return job;
	}

	beginNextJob(): DispatchableJob | undefined {
		if (this.activeJob || this.pendingJobs.length === 0) return undefined;
		const job = this.pendingJobs.shift();
		if (!job) return undefined;
		this.activeJob = job;
		const triggerRecord = getTriggerRecord(this.records, job);
		const slice = this.triggerInboundSlice(job);
		return {
			job,
			// a kept call is not something typed; it reaches the agent through notesForActiveJob
			prompt: slice
				.filter((record) => !record.call)
				.map(formatPromptRecord)
				.join("\n")
				.trim(),
			attachments: slice.flatMap((record) => record.attachments),
			triggerMessageId: triggerRecord?.messageId,
		};
	}

	/** kept voice calls in the active job's slice, for the agent to hear ahead of what was typed */
	notesForActiveJob(jobId: string): string[] {
		if (this.activeJob?.jobId !== jobId) return [];
		return this.unheardKeptCalls(this.activeJob.triggerRecordId).map((record) => record.text);
	}

	/** kept calls nobody has read out yet, for a scheduled turn that has no slice of its own */
	pendingCallNotes(): { texts: string[]; throughRecordId: number } | undefined {
		const pending = this.unheardKeptCalls();
		const last = pending.at(-1);
		if (!last) return undefined;
		return { texts: pending.map((record) => record.text), throughRecordId: last.recordId };
	}

	// a kept call is unheard until the turn that carried it finishes, or until a scheduled turn
	// says it read it out; both marks move forward only, so the search stops at the older of them.
	private unheardKeptCalls(upTo = Number.POSITIVE_INFINITY): InboundChatRecord[] {
		const boundary = Math.max(this.lastCompletedTriggerRecordId, this.lastNotedCallRecordId);
		const unheard: InboundChatRecord[] = [];
		for (let index = this.records.length - 1; index >= 0; index--) {
			const record = this.records[index];
			if (!record || record.recordId <= boundary) break;
			if (record.type === "inbound" && record.call && record.recordId <= upTo) unheard.unshift(record);
		}
		return unheard;
	}

	/** mark kept calls as heard, so the next typed message does not carry them a second time */
	async noteCallsDelivered(throughRecordId: number): Promise<void> {
		await this.appendRecord({
			type: "call_noted",
			...buildRecordBase(this.channel, this.nextRecordId),
			throughRecordId,
		});
	}

	/** the agent reacts to one of your messages by the #id its prompt showed; an empty emoji takes it back */
	async reactToInbound(recordId: number, emoji: string): Promise<InboundChatRecord> {
		const record = this.records.find((candidate) => candidate.recordId === recordId);
		if (record?.type !== "inbound" || record.call)
			throw new ReactionRefused(`#${recordId} is not a message of theirs`);
		if (hiddenWebMessageIds(this.records).has(record.messageId))
			throw new ReactionRefused(`#${recordId} was deleted`);
		await this.noteReaction(record.messageId, emoji);
		return record;
	}

	/** you react to one of the agent's replies; an empty emoji takes it back */
	async reactToAssistant(messageId: string, emoji: string): Promise<void> {
		if (!this.assistantReplyTexts().has(messageId))
			throw new ReactionRefused(`${messageId} is not a reply to react to`);
		await this.noteReaction(messageId, emoji);
	}

	private async noteReaction(messageId: string, emoji: string): Promise<void> {
		await this.appendRecord({
			type: "reaction",
			...buildRecordBase(this.channel, this.nextRecordId),
			messageId,
			emoji: reactionEmoji(emoji),
		});
	}

	/** each finished, still-shown reply's words as they stand now, edits included */
	private assistantReplyTexts(): Map<string, string> {
		const hidden = hiddenWebMessageIds(this.records);
		const texts = new Map<string, string>();
		for (const record of this.records) {
			if (record.type === "outbound" && !record.control) {
				const messageId = record.webMessageId || record.messageIds[0];
				if (messageId && !hidden.has(messageId)) texts.set(messageId, record.text);
			}
			if (record.type === "message_edit" && texts.has(record.messageId)) texts.set(record.messageId, record.text);
		}
		return texts;
	}

	/** your reactions to its replies since a turn last heard them, each message's latest change once */
	pendingReactionNotes(): { texts: string[]; throughRecordId: number } | undefined {
		const heardUpTo = this.lastNotedReactionRecordId;
		if (!this.records.some((record) => record.type === "reaction" && record.recordId > heardUpTo)) return undefined;
		const replies = this.assistantReplyTexts();
		const before = new Map<string, string>();
		const after = new Map<string, string>();
		let throughRecordId = 0;
		for (const record of this.records) {
			if (record.type !== "reaction" || !replies.has(record.messageId)) continue;
			if (record.recordId <= heardUpTo) {
				before.set(record.messageId, record.emoji);
				continue;
			}
			after.set(record.messageId, record.emoji);
			throughRecordId = record.recordId;
		}
		const lines = [...after].flatMap(([messageId, emoji]) => {
			const was = before.get(messageId) ?? "";
			if (was === emoji) return [];
			return [reactionNoteLine({ before: was, after: emoji, text: replies.get(messageId) ?? "" })];
		});
		if (throughRecordId === 0) return undefined;
		return { texts: lines.length ? [lines.join("\n")] : [], throughRecordId };
	}

	/** mark your reactions as heard, so the next turn does not carry them a second time */
	async noteReactionsDelivered(throughRecordId: number): Promise<void> {
		await this.appendRecord({
			type: "reaction_noted",
			...buildRecordBase(this.channel, this.nextRecordId),
			throughRecordId,
		});
	}

	ambientQueryForActiveJob(jobId: string): string | undefined {
		if (this.activeJob?.jobId !== jobId) return undefined;
		return this.triggerInboundSlice(this.activeJob)
			.flatMap((record) => [
				record.text,
				...record.attachments.map((attachment) => attachment.derived?.text?.text ?? ""),
			])
			.filter((text) => text.trim())
			.join("\n");
	}

	private latestLiveAssistantTurn(): LatestAssistantTurn | undefined {
		const hidden = hiddenWebMessageIds(this.records);
		for (let index = this.records.length - 1; index >= 0; index--) {
			const record = this.records[index];
			if (!record) continue;
			if (record.type === "runtime" && record.event === "reset") return undefined;
			if (record.type === "inbound") return undefined;
			if (record.type === "outbound" && !record.control && record.jobId) {
				const messageId = record.webMessageId || record.messageIds[0];
				if (!messageId || hidden.has(messageId)) continue;
				return { record, messageId, jobId: record.jobId, attachments: record.attachments ?? [] };
			}
			if (record.type === "agent_event") {
				if (hidden.has(record.messageId)) continue;
				return { messageId: record.messageId, jobId: record.jobId, attachments: [] };
			}
		}
		return undefined;
	}

	latestAssistantRetryTarget():
		| { messageId: string; triggerRecordId: number; attachments: StoredAttachment[] }
		| undefined {
		const found = this.latestLiveAssistantTurn();
		if (!found) return undefined;
		const { jobId, messageId } = found;
		if (this.assistantMessageWasAborted(messageId)) return undefined;
		const triggerRecordId = jobId ? this.queuedTriggerByJobId.get(jobId) : undefined;
		if (triggerRecordId === undefined) return undefined;
		return { messageId, triggerRecordId, attachments: found.attachments };
	}

	latestAssistantDeleteTarget(): { messageId: string } | undefined {
		const found = this.latestLiveAssistantTurn();
		return found ? { messageId: found.messageId } : undefined;
	}

	latestAssistantEditTarget(): { messageId: string } | undefined {
		const found = this.latestLiveAssistantTurn();
		if (!found || !this.assistantMessageHasEditableText(found)) return undefined;
		return { messageId: found.messageId };
	}

	private assistantMessageHasEditableText(found: LatestAssistantTurn): boolean {
		if (found.record?.silent) return false;
		let sawError = false;
		let streamedText = "";
		for (const record of this.records) {
			if (record.type !== "agent_event" || record.messageId !== found.messageId) continue;
			const event = record.event;
			if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
				streamedText += event.assistantMessageEvent.delta;
			}
			if (event.type === "message_end" && event.errorMessage) sawError = true;
		}
		if (streamedText) {
			const parsed = parseAgentReply(streamedText);
			return !parsed.silent && !!parsed.text.trim();
		}
		if (sawError) return false;
		return !!found.record?.text.trim();
	}

	private assistantMessageWasAborted(messageId: string): boolean {
		return this.records.some(
			(record) =>
				record.type === "agent_event" &&
				record.messageId === messageId &&
				record.event.type === "message_end" &&
				record.event.stopReason === "aborted",
		);
	}

	private triggerInboundSlice(job: QueuedJob): InboundChatRecord[] {
		const completedBoundary = this.lastCompletedTriggerRecordId;
		return this.records.filter(
			(record): record is InboundChatRecord =>
				record.type === "inbound" && record.recordId > completedBoundary && record.recordId <= job.triggerRecordId,
		);
	}

	async noteOutbound(options: {
		text: string;
		messageIds: string[];
		webMessageId?: string;
		attachments?: StoredAttachment[];
		thinking?: string;
		thinkingMs?: number;
		silent?: boolean;
		replyToMessageId?: string;
		jobId?: string;
		control?: ControlCommand;
	}): Promise<number | undefined> {
		const text = options.text.trim();
		if (!text && options.messageIds.length === 0 && !options.silent) return undefined;
		const record = {
			type: "outbound",
			...buildRecordBase(this.channel, this.nextRecordId),
			messageIds: options.messageIds,
			webMessageId: options.webMessageId,
			text,
			attachments: options.attachments?.length ? options.attachments : undefined,
			thinking: options.thinking,
			thinkingMs: options.thinkingMs,
			silent: options.silent || undefined,
			replyToMessageId: options.replyToMessageId,
			jobId: options.jobId,
			control: options.control,
		} as const;
		await this.appendRecord(record);
		return record.recordId;
	}

	async completeActiveJob(options: {
		text: string;
		messageIds: string[];
		webMessageId?: string;
		attachments?: StoredAttachment[];
		thinking?: string;
		thinkingMs?: number;
		silent?: boolean;
		replyToMessageId?: string;
	}): Promise<void> {
		const job = this.activeJob;
		if (!job) return;
		const outboundRecordId = await this.noteOutbound({
			text: options.text,
			messageIds: options.messageIds,
			webMessageId: options.webMessageId,
			attachments: options.attachments,
			thinking: options.thinking,
			thinkingMs: options.thinkingMs,
			silent: options.silent,
			replyToMessageId: options.replyToMessageId,
			jobId: job.jobId,
		});
		await this.appendRecord({
			type: "job_completed",
			...buildRecordBase(this.channel, this.nextRecordId),
			jobId: job.jobId,
			triggerRecordId: job.triggerRecordId,
			outboundRecordId,
		});
		this.activeJob = undefined;
	}

	async noteAgentEvent(
		jobId: string,
		messageId: string,
		event: StoredAgentEvent,
		options: { notify?: boolean } = {},
	): Promise<void> {
		await this.appendRecord(
			{
				type: "agent_event",
				...buildRecordBase(this.channel, this.nextRecordId),
				jobId,
				messageId,
				event,
			},
			options,
		);
	}

	async noteAssistantRetry(options: {
		oldMessageId: string;
		newMessageId: string;
		jobId: string;
		triggerRecordId: number;
	}): Promise<void> {
		await this.appendRecord({
			type: "assistant_retry",
			...buildRecordBase(this.channel, this.nextRecordId),
			oldMessageId: options.oldMessageId,
			newMessageId: options.newMessageId,
			jobId: options.jobId,
			triggerRecordId: options.triggerRecordId,
		});
	}

	async noteMessageDelete(messageId: string): Promise<void> {
		await this.appendRecord({
			type: "message_delete",
			...buildRecordBase(this.channel, this.nextRecordId),
			messageId,
		});
	}

	async noteCallDiscarded(durationMs: number): Promise<void> {
		await this.appendRecord({
			type: "call_discarded",
			...buildRecordBase(this.channel, this.nextRecordId),
			durationMs,
		});
	}

	async noteMessageEdit(messageId: string, text: string): Promise<void> {
		await this.appendRecord({
			type: "message_edit",
			...buildRecordBase(this.channel, this.nextRecordId),
			messageId,
			text: text.trim(),
		});
	}

	async failActiveJob(error: string): Promise<void> {
		const job = this.activeJob;
		if (!job) return;
		await this.appendRecord({
			type: "job_failed",
			...buildRecordBase(this.channel, this.nextRecordId),
			jobId: job.jobId,
			triggerRecordId: job.triggerRecordId,
			error,
		});
		this.activeJob = undefined;
	}

	async noteCheckpoint(checkpoint: { cursor?: string; messageId?: string }): Promise<void> {
		const previous = this.getLastCheckpoint();
		if (previous.cursor === checkpoint.cursor && previous.messageId === checkpoint.messageId) return;
		await this.appendRecord({
			type: "checkpoint",
			...buildRecordBase(this.channel, this.nextRecordId),
			cursor: checkpoint.cursor,
			messageId: checkpoint.messageId,
		});
	}

	getLastCheckpoint(): { cursor?: string; messageId?: string } {
		for (let index = this.records.length - 1; index >= 0; index--) {
			const record = this.records[index];
			if (record?.type === "checkpoint") return { cursor: record.cursor, messageId: record.messageId };
		}
		return {};
	}

	async resetConversation(detail = "new conversation requested"): Promise<void> {
		this.clearWork();
		// A reset is complete only after subscribers have applied its memory boundary.
		await this.appendRecord(
			{
				type: "runtime",
				...buildRecordBase(this.channel, this.nextRecordId),
				event: "reset",
				detail,
			},
			{ waitForListeners: true },
		);
	}

	// Interrupt the current turn without starting a new conversation: clear the
	// queue so nothing auto-resumes, but keep history so the user can continue.
	interruptWork(): void {
		this.clearWork();
	}

	private clearWork(): void {
		this.pendingJobs = [];
		this.activeJob = undefined;
		this.armedAfterRecordId = this.records.at(-1)?.recordId ?? 0;
	}

	async appendError(message: string): Promise<void> {
		await this.appendRecord({
			type: "error",
			...buildRecordBase(this.channel, this.nextRecordId),
			message,
		});
	}

	getStatus(): ConversationStatus {
		return {
			channelKey: this.channelKey,
			logDir: this.log.dir,
			queueLength: this.pendingJobs.length,
			hasActiveJob: this.activeJob !== undefined,
			recordCount: this.records.length,
			lastRecordId: this.records.at(-1)?.recordId ?? 0,
			armed: this.armedAfterRecordId !== undefined,
		};
	}

	hasLiveWork(): boolean {
		return this.activeJob !== undefined || this.pendingJobs.length > 0;
	}

	formatStatus(): string {
		const status = this.getStatus();
		const active = status.hasActiveJob ? "yes" : "no";
		return [
			`channel: ${status.channelKey}`,
			`records: ${status.recordCount}`,
			`last_record: ${status.lastRecordId}`,
			`queued: ${status.queueLength}`,
			`active_job: ${active}`,
			`armed: ${status.armed ? "yes" : "no"}`,
			`log_dir: ${status.logDir}`,
		].join("\n");
	}

	formatInboundForLog(record: InboundChatRecord): string {
		return `${formatAuthor(record.authorName, record.authorId)} @ ${formatLocalTimestamp(record.ts)}: ${record.text}`;
	}

	getRecords(): readonly ChatLogRecord[] {
		return this.records;
	}
}
