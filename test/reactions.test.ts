import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import { describe, it, type TestContext } from "node:test";

import { createFamiliarTools } from "../src/agent/tools.js";
import { createChatLog } from "../src/conversation/chat-log.js";
import { ReactionRefused, reactionEmoji } from "../src/conversation/reactions.js";
import { createAgentWorkQueue } from "../src/runtime/agent-work-queue.js";
import { ConversationRuntime } from "../src/runtime/conversation-runtime.js";
import { createReactTool } from "../src/tools/react.js";
import { registerWebConversationRoutes } from "../src/web/conversation-routes.js";
import { HttpError } from "../src/web/http.js";
import { webHistoryPayload, webMessagesFromRecords } from "../src/web/messages.js";
import type { RegisterWebRoute, WebRoute } from "../src/web/routes.js";
import { configWithDataDir, createTempDataDir, FakeResponse, jsonRequest, stubMemoryService } from "./helpers.js";

async function webRuntime(t: TestContext) {
	const config = await configWithDataDir(t, await createTempDataDir(t));
	const runtime = await ConversationRuntime.connect({
		channelKey: "web-web-main",
		log: createChatLog(config, { service: "web", scope: "web", channelId: "main" }),
		ownerId: "owner",
	});
	t.after(() => runtime.disconnect());
	await runtime.armAfterCurrentTail();
	return { config, runtime };
}

/** one exchange: your message, and its finished reply */
async function exchange(runtime: ConversationRuntime, said: string, replied: string) {
	const { record } = await runtime.ingestInbound({ messageId: `in-${said}`, authorId: "owner", authorName: "qearl", text: said });
	await runtime.noteOutbound({ text: replied, messageIds: [`out-${said}`], webMessageId: `out-${said}` });
	return { inbound: record, replyId: `out-${said}` };
}

describe("reaction emoji", () => {
	it("keeps one emoji, modifiers and joins included, and an empty one as a take-back", () => {
		for (const emoji of ["❤️", "👍🏽", "👨‍👩‍👧", "🇯🇵", "1️⃣", "🥹", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "🧑🏻‍🤝‍🧑🏼", "🏽"]) assert.equal(reactionEmoji(` ${emoji} `), emoji);
		assert.equal(reactionEmoji(""), "");
	});

	it("refuses words, and more than one emoji", () => {
		for (const input of ["lol", "❤️❤️", "👍 nice", ":heart:"]) assert.throws(() => reactionEmoji(input), ReactionRefused);
	});
});

describe("reactions in the runtime", () => {
	it("gives each of your messages its #id in the prompt", async (t) => {
		const { runtime } = await webRuntime(t);
		const { record } = await runtime.ingestInbound({ messageId: "m-1", authorId: "owner", authorName: "qearl", text: "mornig" });
		const dispatch = runtime.beginNextJob();
		assert.ok(dispatch);
		assert.match(dispatch.prompt, new RegExp(`^\\[qearl uid:owner @ .+ #${record.recordId}\\] mornig$`));
		assert.equal(runtime.buildSteerPromptForRecord(record), dispatch.prompt);
	});

	it("puts the agent's reaction on your message by its #id, and takes it back with an empty one", async (t) => {
		const { config, runtime } = await webRuntime(t);
		const { inbound, replyId } = await exchange(runtime, "plums are in", "save me one");
		assert.equal((await runtime.reactToInbound(inbound.recordId, "🥹")).messageId, inbound.messageId);
		assert.equal(webMessagesFromRecords(config, runtime.getRecords(), "ghost").find((m) => m.id === inbound.messageId)?.reaction, "🥹");
		await runtime.reactToInbound(inbound.recordId, "");
		assert.equal(webMessagesFromRecords(config, runtime.getRecords(), "ghost").find((m) => m.id === inbound.messageId)?.reaction, undefined);

		const replyRecordId = runtime.getRecords().find((r) => r.type === "outbound" && r.webMessageId === replyId)!.recordId;
		await assert.rejects(runtime.reactToInbound(replyRecordId, "👍"), ReactionRefused);
		await assert.rejects(runtime.reactToInbound(999, "👍"), ReactionRefused);
		await assert.rejects(runtime.reactToInbound(inbound.recordId, "nice"), ReactionRefused);
	});

	it("lets you react to its replies only, and not once they're deleted", async (t) => {
		const { runtime } = await webRuntime(t);
		const { inbound, replyId } = await exchange(runtime, "hi", "hello");
		await runtime.reactToAssistant(replyId, "❤️");
		await assert.rejects(runtime.reactToAssistant(inbound.messageId, "❤️"), ReactionRefused);
		await runtime.noteMessageDelete(replyId);
		await assert.rejects(runtime.reactToAssistant(replyId, "❤️"), ReactionRefused);
	});

	it("tells the next turn what you reacted, once, with each reply's latest change and its edited words", async (t) => {
		const { runtime } = await webRuntime(t);
		const first = await exchange(runtime, "one", "the first reply, which runs on long enough that the opening gets cut short");
		const second = await exchange(runtime, "two", "second");
		const third = await exchange(runtime, "three", "third");
		await runtime.noteMessageEdit(second.replyId, "second, edited");
		await runtime.reactToAssistant(first.replyId, "😂");
		await runtime.reactToAssistant(first.replyId, "❤️");
		await runtime.reactToAssistant(second.replyId, "👍");
		await runtime.reactToAssistant(third.replyId, "😮");
		await runtime.reactToAssistant(third.replyId, "");
		// the agent's own reaction on your message is not news to it
		await runtime.reactToInbound(first.inbound.recordId, "🥹");

		const pending = runtime.pendingReactionNotes();
		assert.ok(pending);
		assert.deepEqual(pending.texts, [
			[
				'(i reacted ❤️ to your message "the first reply, which runs on long enough that the opening…")',
				'(i reacted 👍 to your message "second, edited")',
			].join("\n"),
		]);
		await runtime.noteReactionsDelivered(pending.throughRecordId);
		assert.equal(runtime.pendingReactionNotes(), undefined);

		await runtime.reactToAssistant(second.replyId, "");
		assert.deepEqual(runtime.pendingReactionNotes()?.texts, ['(i took back my 👍 on your message "second, edited")']);
	});

	it("hands your reactions to the next typed turn as a note, and marks them heard after it", async (t) => {
		const { runtime } = await webRuntime(t);
		const { replyId } = await exchange(runtime, "hi", "hello");
		await runtime.reactToAssistant(replyId, "❤️");
		await runtime.ingestInbound({ messageId: "m-next", authorId: "owner", text: "you there?" });
		const dispatch = runtime.beginNextJob();
		assert.ok(dispatch);
		const notes: (string[] | undefined)[] = [];
		const queue = createAgentWorkQueue({
			familiarAgent: {
				prompt: async (_key: string, _input: string, _images: unknown, _onEvent: unknown, options: { notes?: string[] }) => {
					notes.push(options.notes);
					return { text: "yes", messageId: "r", attachments: [] };
				},
			} as never,
		});
		await queue.promptForRuntime(runtime, dispatch.job.jobId, dispatch.prompt);
		assert.deepEqual(notes, [['(i reacted ❤️ to your message "hello")']]);
		assert.equal(runtime.pendingReactionNotes(), undefined);
	});
});

describe("reactions on the web", () => {
	it("draws a reaction on its message in a history page", async (t) => {
		const { config, runtime } = await webRuntime(t);
		const { inbound, replyId } = await exchange(runtime, "hi", "hello");
		await runtime.reactToAssistant(replyId, "❤️");
		await runtime.reactToInbound(inbound.recordId, "👋");
		const page = webHistoryPayload(config, runtime.getRecords(), "ghost", runtime.channelKey, { limit: 10 });
		assert.deepEqual(
			page.messages.map((m) => [m.id, m.reaction]),
			[
				[inbound.messageId, "👋"],
				[replyId, "❤️"],
			],
		);
	});

	it("takes your reaction over POST /api/web/react, and refuses one that can't be kept with a 400", async (t) => {
		const { config, runtime } = await webRuntime(t);
		const { inbound, replyId } = await exchange(runtime, "hi", "hello");
		const routes = new Map<string, WebRoute>();
		const route: RegisterWebRoute = (method, pathname, handler) => routes.set(`${method} ${pathname}`, handler);
		registerWebConversationRoutes({
			route,
			config,
			auth: {} as never,
			authMode: "tailscale-only",
			agentCore: {} as never,
			getRuntime: async () => runtime,
			personaName: "ghost",
			actions: {} as never,
			familiarAgent: {} as never,
		});
		const react = routes.get("POST /api/web/react");
		assert.ok(react);
		const send = (body: unknown) =>
			react(jsonRequest(body), new FakeResponse() as unknown as ServerResponse, new URL("http://localhost/api/web/react"));

		await send({ messageId: replyId, emoji: "🫶" });
		assert.equal(webMessagesFromRecords(config, runtime.getRecords(), "ghost").find((m) => m.id === replyId)?.reaction, "🫶");
		for (const body of [{ messageId: inbound.messageId, emoji: "🫶" }, { messageId: replyId, emoji: "wow" }, { messageId: replyId }]) {
			await assert.rejects(send(body), (error) => error instanceof HttpError && error.status === 400);
		}
	});
});

describe("the react tool", () => {
	it("is held only by a web chat's session", async (t) => {
		const config = await configWithDataDir(t, await createTempDataDir(t));
		const names = (sessionKey: string) =>
			createFamiliarTools({
				config,
				sessionKey,
				mediaSink: { drain() {}, take: () => [] } as never,
				referenceAttachments: () => [],
				memory: stubMemoryService(),
				mcp: { tools: () => [], namespaceOf: () => undefined } as never,
				agent: () => ({ state: { messages: [], tools: [] } }) as never,
				paused: new Set(),
				conversation: async () => undefined,
				personaName: () => "ghost",
			}).map((tool) => tool.name);
		assert.ok(names("web-web-main").includes("react"));
		assert.ok(!names("discord-channel-123").includes("react"));
		assert.ok(!names("voice:call").includes("react"));
	});

	it("reacts by #id and says back which message it landed on, or why it couldn't", async (t) => {
		const { runtime } = await webRuntime(t);
		const { inbound } = await exchange(runtime, "the plums were finally in", "save me one");
		const tool = createReactTool(async () => runtime);
		const result = await tool.execute("call-1", { message: inbound.recordId, emoji: "🥹" });
		assert.deepEqual(result.content, [{ type: "text", text: `reacted 🥹 to #${inbound.recordId} "the plums were finally in".` }]);
		await assert.rejects(tool.execute("call-2", { message: 999, emoji: "🥹" }), /react: #999 is not a message of theirs/);
	});
});
