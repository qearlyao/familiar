import type { AgentTool } from "@earendil-works/pi-agent-core";
import { type Static, Type } from "typebox";
import type { InboundChatRecord } from "../conversation/chat-log.js";
import { opening } from "../util/text.js";

const reactSchema = Type.Object(
	{
		message: Type.Integer({
			minimum: 1,
			description: "the #number at the end of my message's [header]; without the #.",
		}),
		emoji: Type.String({
			description: "one emoji. an empty string takes your reaction back.",
		}),
	},
	{ additionalProperties: false },
);

type ReactInput = Static<typeof reactSchema>;

export interface ReactTarget {
	/** the agent's reaction on one of the owner's messages, by the #id its prompt header showed */
	reactToInbound(recordId: number, emoji: string): Promise<InboundChatRecord>;
}

export function createReactTool(
	conversation: () => Promise<ReactTarget | undefined>,
): AgentTool<typeof reactSchema, { messageId: string; emoji: string }> {
	return {
		name: "react",
		label: "react",
		description:
			"put an emoji on one of my messages, the way you'd tap one in a chat. it shows on my message and that's all: you can react and still answer, or react and leave it there. one per message; a new one replaces the old.",
		parameters: reactSchema,
		executionMode: "sequential",
		async execute(_toolCallId, input: ReactInput) {
			const target = await conversation();
			if (!target) throw new Error("react: there's no conversation here to react in.");
			let record: InboundChatRecord;
			try {
				record = await target.reactToInbound(input.message, input.emoji);
			} catch (error) {
				throw new Error(`react: ${error instanceof Error ? error.message : String(error)}`);
			}
			const emoji = input.emoji.trim();
			const quoted = `#${record.recordId} "${opening(record.text)}"`;
			return {
				content: [
					{
						type: "text",
						text: emoji ? `reacted ${emoji} to ${quoted}.` : `took back your reaction on ${quoted}.`,
					},
				],
				details: { messageId: record.messageId, emoji },
			};
		},
	};
}
