import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import type { AgentTool } from "@earendil-works/pi-agent-core";
import { type AssistantMessage, createAssistantMessageEventStream, type Model } from "@earendil-works/pi-ai/compat";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { createAgentSession } from "../src/agent/session.js";
import type { SessionMemory } from "../src/agent/session-memory.js";
import { loadStoredMessages } from "../src/agent/transcript-log.js";
import { createCodemodeTool, missingToolError } from "../src/tools/codemode.js";
import { configWithDataDir, createTempDataDir } from "./helpers.js";

const tool = (name: string): AgentTool<any> => ({
	name,
	label: name,
	description: name,
	parameters: { type: "object", properties: {} } as any,
	execute: async () => ({ content: [], details: undefined }),
});
const model = { id: "test-model", provider: "test", api: "openai-completions", input: ["text"] } as Model<any>;
const usage = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

// a runtime whose model calls the named tools in its first reply, then stops
function runtimeCalling(names: string[]): ModelRuntime {
	let replies = 0;
	return {
		streamSimple: () => {
			const calling = replies++ === 0;
			const message: AssistantMessage = {
				role: "assistant",
				content: calling
					? names.map((name) => ({ type: "toolCall", id: name, name, arguments: {} }))
					: [{ type: "text", text: "done" }],
				api: model.api,
				provider: model.provider,
				model: model.id,
				usage,
				stopReason: calling ? "toolUse" : "stop",
				timestamp: Date.now(),
			};
			const stream = createAssistantMessageEventStream();
			stream.push({ type: "done", reason: calling ? "toolUse" : "stop", message });
			stream.end();
			return stream;
		},
	} as unknown as ModelRuntime;
}

describe("a call of a tool the turn doesn't have", () => {
	it("is pointed to codemode when a script reaches the tool", { timeout: 10_000 }, async (t) => {
		const config = await configWithDataDir(t, await createTempDataDir(t));
		const session = await createAgentSession({
			config,
			modelRuntime: runtimeCalling(["mcp__my-docs__search", "nonsense"]),
			memory: {
				isSummarized: () => () => false,
				transformContext: async (_session: unknown, messages: unknown) => messages,
				observe() {},
			} as unknown as SessionMemory,
			sessionKey: "web-web-main",
			sessionId: "s1",
			systemPrompt: "hi",
			model,
			thinkingLevel: "off",
			tools: () => [createCodemodeTool([tool("mcp__my-docs__search")])],
			deferredToolNames: () => new Set(),
		});
		let written = 0;
		session.agent.subscribe((event) => {
			if (event.type === "message_end") written += 1;
		});
		await session.agent.prompt("look it up");
		// transcript writes aren't awaited; let them land before the data dir is cleaned up
		while ((await loadStoredMessages(config.workspace.dataDir, "s1")).length < written) await sleep(5);
		const errors = session.agent.state.messages.flatMap((message) =>
			message.role === "toolResult" ? message.content.map((block) => (block.type === "text" ? block.text : "")) : [],
		);
		assert.deepEqual(errors, [
			"Tool mcp__my-docs__search is not available as a direct tool call: call it from a codemode script, as `await tools.mcp__my_docs__search(args)`",
			"Tool nonsense not found",
		]);
	});

	it("keeps the loop's own words when codemode isn't held or the tool was only just loaded", () => {
		const search = tool("search_web");
		assert.equal(missingToolError([tool("bash")], "search_web"), undefined);
		assert.equal(missingToolError([createCodemodeTool([search]), search], "search_web"), undefined);
	});
});
