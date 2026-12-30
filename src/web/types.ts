import type { Server } from "node:http";

import type { StoredVoiceCall, TurnOpener } from "../conversation/chat-log.js";

export const WEB_USER_NAME = "you";
export const EVENT_REPLAY_LIMIT = 1000;

export type WebAttachment = {
	id: string;
	name: string;
	kind?: "image" | "file" | "audio" | "video";
	mimeType?: string;
	size?: number;
	url?: string;
	derivedText?: {
		label?: string;
		text: string;
	};
};

export type WebToolEvent = {
	id: string;
	name: string;
	status: "pending" | "running" | "completed" | "error";
	args?: unknown;
	partialResult?: unknown;
	result?: unknown;
	error?: string;
	startedAt?: number;
	updatedAt?: number;
	completedAt?: number;
};

export type WebUsage = {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: number;
};

export type WebStep =
	| {
			kind: "thinking";
			id: string;
			text: string;
			startedAt: number;
			endedAt?: number;
			complete?: boolean;
	  }
	| {
			kind: "tool";
			id: string;
			tool: WebToolEvent;
	  }
	| {
			kind: "text";
			id: string;
			text: string;
			complete?: boolean;
	  }
	| {
			kind: "error";
			id: string;
			text: string;
	  };

export type WebMessage = {
	id: string;
	role: "user" | "assistant" | "system";
	who: string;
	text: string;
	steps?: WebStep[];
	attachments?: WebAttachment[];
	thinking?: string;
	thinkingMs?: number;
	tools?: WebToolEvent[];
	usage?: WebUsage;
	silent?: boolean;
	/** a voice call's mark in the chat */
	call?: StoredVoiceCall;
	/** how a system row is drawn: his heartbeat, cron or wake pill, a page break, or a rust error block */
	notice?: WebNotice;
	/** the emoji the other side put on it: the agent's on yours, yours on its */
	reaction?: string;
	ts: number;
};

export type WebNotice = TurnOpener | "reset" | "error";

export type WebStreamEvent =
	| {
			type: "message_started";
			eventId: string;
			ts: number;
			channelKey?: string;
			messageId: string;
			role: WebMessage["role"];
			who: string;
			call?: StoredVoiceCall;
			notice?: WebNotice;
	  }
	| {
			type: "delta";
			eventId: string;
			ts: number;
			channelKey?: string;
			messageId: string;
			part: "thinking" | "text";
			content: string;
			text: string;
	  }
	| {
			type: "message_completed";
			eventId: string;
			ts: number;
			channelKey?: string;
			messageId: string;
			thinkingMs?: number;
			attachments?: WebAttachment[];
			usage?: WebUsage;
			silent?: boolean;
	  }
	| {
			type: "message_replaced";
			eventId: string;
			ts: number;
			channelKey?: string;
			oldMessageId: string;
			newMessageId: string;
	  }
	| {
			type: "message_deleted";
			eventId: string;
			ts: number;
			channelKey?: string;
			messageId: string;
	  }
	| {
			type: "message_edited";
			eventId: string;
			ts: number;
			channelKey?: string;
			messageId: string;
			text: string;
	  }
	| {
			type: "message_reacted";
			eventId: string;
			ts: number;
			channelKey?: string;
			messageId: string;
			/** empty when the reaction was taken back */
			emoji: string;
	  }
	| {
			type: "tool_event";
			eventId: string;
			ts: number;
			channelKey?: string;
			messageId: string;
			tool: WebToolEvent;
	  }
	| {
			type: "status";
			eventId: string;
			ts: number;
			channelKey?: string;
			kind: "thinking" | "tool" | "idle" | "queued";
			detail?: string;
	  }
	| {
			type: "error";
			eventId: string;
			ts: number;
			channelKey?: string;
			code: "rate_limited" | "tool_failed" | "abort" | "unknown";
			message: string;
	  }
	| {
			type: "model_error";
			eventId: string;
			ts: number;
			channelKey?: string;
			messageId: string;
			message: string;
	  }
	| {
			type: "replay_window_lost";
			eventId: string;
			ts: number;
			channelKey?: string;
	  };

export interface WebDaemon {
	server: Server;
	stop(): Promise<void>;
}

export type WebPublishEvent = WebStreamEvent extends infer Event
	? Event extends { eventId: string; ts: number }
		? Omit<Event, "eventId" | "ts"> & { ts?: number }
		: never
	: never;
