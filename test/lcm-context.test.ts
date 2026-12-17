import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { AssistantMessage } from "@earendil-works/pi-ai/compat";

import {
	createAgentMessageFingerprint,
	createRawContextItems,
	estimateAgentMessageTokens,
	estimateTextTokens,
	selectLcmCompactionCandidate,
} from "../src/memory/lcm/context.js";
import {
	buildCondensedSummaryPrompt,
	buildLeafSummaryPrompt,
	capSummaryText,
	DefaultLcmSummarizer,
} from "../src/memory/lcm/summarizer.js";
import type { StoredLcmRecord } from "../src/memory/lcm/types.js";
import { createModelRuntime } from "../src/models/runtime.js";
import { configWithDataDir, createTempDataDir, withEnv } from "./helpers.js";
import { assistantMessage, lcmRecord as record, zeroUsage } from "./memory-fakes.js";

describe("LCM context helpers", () => {
	it("uses companion-oriented prompts and depth-aware condensed prompts", () => {
		const leaf = buildLeafSummaryPrompt({
			text: "The user felt overwhelmed but wanted help planning tomorrow.",
			mode: "normal",
			targetTokens: 120,
		});
		assert.match(leaf, /companion conversation/);
		assert.match(leaf, /stay close to the user/);
		assert.match(leaf, /what's still open between them/);
		assert.doesNotMatch(leaf, /Files: none/);

		const d2 = buildCondensedSummaryPrompt({
			text: "leaf one\nleaf two",
			targetTokens: 120,
			depth: 2,
			childSummaryCount: 2,
		});
		assert.match(d2, /session-level continuity memory/);
		const d3 = buildCondensedSummaryPrompt({
			text: "session one\nsession two",
			targetTokens: 120,
			depth: 3,
			childSummaryCount: 2,
		});
		assert.match(d3, /trajectory-level continuity memory/);
	});

	it("caps oversized summaries with a deterministic fallback marker", () => {
		const capped = capSummaryText("important detail ".repeat(200), 20);
		assert.ok(capped.length < "important detail ".repeat(200).length);
		assert.match(capped, /Compressed away: overflow beyond summary cap/);
	});

	it("keeps the model's footer when capping an oversized summary", () => {
		const capped = capSummaryText(`${"important detail ".repeat(200)}\nCompressed away: the long walk, the playlist`, 20);
		assert.ok(capped.length <= 200);
		assert.match(capped, /\nCompressed away: the long walk, the playlist, overflow beyond summary cap$/);
	});

	it("gives the first condensed level previous_context and every level a timeline", () => {
		const d2 = buildCondensedSummaryPrompt({
			text: "<summary>notes</summary>",
			targetTokens: 120,
			depth: 2,
			childSummaryCount: 4,
			previousSummary: "the session before",
		});
		assert.match(d2, /<previous_context>\nthe session before\n<\/previous_context>/);
		assert.match(d2, /timeline/);
		for (const depth of [3, 4]) {
			assert.match(buildCondensedSummaryPrompt({ text: "x", targetTokens: 120, depth, childSummaryCount: 4 }), /timeline/);
		}
	});

	it("applies configured OpenRouter routing to LCM completions", async (t) => {
		await withEnv("OPENROUTER_API_KEY", "openrouter-test", async () => {
			const dataDir = await createTempDataDir(t);
			const config = await configWithDataDir(t, dataDir, {
				models: { openRouterRouting: { openrouter: { order: ["anthropic"], sort: "latency" } } },
				memory: { lcm: { enabled: true, model: "openrouter/anthropic/claude-fable-5" } },
			});
			let requestPayload: unknown;
			const summarizer = new DefaultLcmSummarizer(config, async (model, _context, options) => {
				requestPayload = await options.onPayload?.({ messages: [] }, model);
				return {
					role: "assistant",
					content: [{ type: "text", text: "short continuity summary" }],
					api: model.api,
					provider: model.provider,
					model: model.id,
					usage: zeroUsage(),
					stopReason: "stop",
					timestamp: Date.now(),
				} as AssistantMessage;
			});

			assert.equal(await summarizer.summarizeLeaf({ text: "old conversation", targetTokens: 40 }), "short continuity summary");
			assert.deepEqual(requestPayload, { messages: [], provider: { order: ["anthropic"], sort: "latency" } });
		});
	});

	it("asks OpenRouter variants like :floor for a summary the way their base model takes it", async (t) => {
		await withEnv("OPENROUTER_API_KEY", "openrouter-test", async () => {
			const dataDir = await createTempDataDir(t);
			const config = await configWithDataDir(t, dataDir, {
				memory: { lcm: { enabled: true, model: "openrouter/google/gemini-3.8-flash:floor" } },
			});
			const runtime = await createModelRuntime(config);
			let body: Record<string, unknown> | undefined;
			t.mock.method(globalThis, "fetch", async (_input: string | URL | Request, init?: RequestInit) => {
				body = JSON.parse(String(init?.body));
				return Response.json({ error: { message: "stop here" } }, { status: 400 });
			});
			const summarizer = new DefaultLcmSummarizer(config, undefined, runtime);

			await assert.rejects(summarizer.summarizeLeaf({ text: "old conversation", targetTokens: 40 }));
			assert.equal(body?.model, "google/gemini-3.8-flash:floor");
			// the base model can't turn reasoning off, so no reasoning is asked for rather than effort "none"
			assert.equal(body?.reasoning, undefined);
			// that reasoning shares the output budget, so the summary isn't held to a small cap
			assert.ok(Number(body?.max_tokens ?? body?.max_completion_tokens) >= 16_000);
		});
	});

	it("refuses a summary the model's output limit cut off", async (t) => {
		const dataDir = await createTempDataDir(t);
		const config = await configWithDataDir(t, dataDir, {
			memory: { lcm: { enabled: true, model: "openrouter/anthropic/claude-fable-5" } },
		});
		const summarizer = new DefaultLcmSummarizer(
			config,
			async (model) =>
				({
					role: "assistant",
					content: [{ type: "text", text: "the summary was getting to the part that" }],
					api: model.api,
					provider: model.provider,
					model: model.id,
					usage: zeroUsage(),
					stopReason: "length",
					timestamp: Date.now(),
				}) as AssistantMessage,
		);

		await assert.rejects(summarizer.summarizeLeaf({ text: "old conversation", targetTokens: 40 }), /output limit/);
	});

	it("estimates text and AgentMessage tokens conservatively", () => {
		assert.equal(estimateTextTokens("abcdefghijkl"), 4);
		assert.equal(estimateTextTokens("你好"), 2);

		const user: AgentMessage = {
			role: "user",
			content: [
				{ type: "text", text: "look at this compact toolbar" },
				{ type: "image", data: "base64", mimeType: "image/png" },
			],
			timestamp: 1,
		};
		const assistant: AgentMessage = {
			role: "assistant",
			content: [
				{ type: "thinking", thinking: "check the plan" },
				{ type: "text", text: "I see it." },
				{ type: "toolCall", id: "call-1", name: "read", arguments: { path: "PLAN.md" } },
			],
			api: "test",
			provider: "test",
			model: "test",
			usage: zeroUsage(),
			stopReason: "toolUse",
			timestamp: 2,
		};

		assert.ok(estimateAgentMessageTokens(user) >= 1200);
		assert.ok(estimateAgentMessageTokens(assistant) > estimateTextTokens("I see it."));
	});

	it("counts replay signatures on assistant content blocks", () => {
		const base = assistantMessage([
			{ type: "text", text: "I see it." },
			{ type: "thinking", thinking: "check the plan" },
			{ type: "toolCall", id: "call-1", name: "read", arguments: { path: "PLAN.md" } },
		]);
		const withSignatures = assistantMessage([
			{ type: "text", text: "I see it.", textSignature: "sig-text ".repeat(12) },
			{ type: "thinking", thinking: "check the plan", thinkingSignature: "sig-thinking ".repeat(12) },
			{
				type: "toolCall",
				id: "call-1",
				name: "read",
				arguments: { path: "PLAN.md" },
				thoughtSignature: "sig-thought ".repeat(12),
			},
		]);

		assert.ok(estimateAgentMessageTokens(withSignatures) > estimateAgentMessageTokens(base));
	});

	it("creates stable AgentMessage fingerprints independent of starting index", () => {
		const messages: AgentMessage[] = [
			{ role: "user", content: "first stable detail", timestamp: 1 },
			{ role: "assistant", content: [{ type: "text", text: "second stable detail" }], api: "test", provider: "test", model: "test", usage: zeroUsage(), stopReason: "stop", timestamp: 2 },
			{ role: "user", id: "msg-3", content: "third stable detail" } as unknown as AgentMessage,
		];
		const first = messages.map((message, index) => createAgentMessageFingerprint(message, index));
		const second = messages.map((message, index) => createAgentMessageFingerprint(message, index + 42));

		assert.deepEqual(first, second);
		assert.deepEqual(
			createRawContextItems(messages).map((item) => item.id),
			first,
		);
	});

	it("keeps twin tool results from parallel calls apart", () => {
		const twin = (toolCallId: string) =>
			({
				role: "toolResult",
				toolCallId,
				toolName: "cron",
				content: [{ type: "text", text: "Cron job not found: nope" }],
				isError: true,
				timestamp: 7,
			}) as AgentMessage;
		const ids = createRawContextItems([twin("a"), twin("b")]).map((item) => item.id);

		assert.equal(new Set(ids).size, 2);
		assert.equal(ids[0], createAgentMessageFingerprint(twin("a"), 0));
	});

	it("leaf chunk is the oldest raw run: keeps tool pairs whole and stops at a summary", () => {
		const toolCall = record(1, "assistant", "[tool_call: read]");
		const toolResult = record(2, "tool", "[tool_result: read -> output]");
		const after = record(3, "user", "after the summary");
		const fresh = record(4, "user", "fresh question");
		const items = [
			rawItem(toolCall, {
				role: "assistant",
				content: [{ type: "toolCall", id: "call-1", name: "read", arguments: { path: "PLAN.md" } }],
				api: "test",
				provider: "test",
				model: "test",
				usage: zeroUsage(),
				stopReason: "toolUse",
				timestamp: 1,
			}),
			rawItem(toolResult, {
				role: "toolResult",
				toolCallId: "call-1",
				toolName: "read",
				content: [{ type: "text", text: "output" }],
				details: { text: "output" },
				isError: false,
				timestamp: 2,
			}),
			{ type: "summary" as const, tokens: 50 },
			rawItem(after, { role: "user", content: after.text, timestamp: 3 }),
			rawItem(fresh, { role: "user", content: fresh.text, timestamp: 4 }),
		];
		const select = (leafChunkTokens: number) =>
			selectLcmCompactionCandidate(items, { contextThreshold: 0.75, freshTailCount: 1, leafChunkTokens }, 100);

		assert.deepEqual(
			select(1).chunk.map((item) => item.record?.id),
			[1, 2],
		);
		const large = select(1_000);
		assert.deepEqual(large.reasons, ["context_threshold"]);
		assert.deepEqual(
			large.chunk.map((item) => item.record?.id),
			[1, 2],
		);
	});

	it("signature-aware assistant estimates can affect leaf chunk compaction", () => {
		const signedAssistantRecord = record(1, "assistant", "structured assistant reply");
		const signedAssistant = assistantMessage([
			{ type: "text", text: "structured assistant reply", textSignature: "sig-text ".repeat(20) },
			{ type: "thinking", thinking: "internal note", thinkingSignature: "sig-thinking ".repeat(20) },
			{
				type: "toolCall",
				id: "call-1",
				name: "read",
				arguments: { path: "PLAN.md" },
				thoughtSignature: "sig-thought ".repeat(20),
			},
		]);
		const userRecord = record(2, "user", "leaf trigger prompt");
		const items = [
			rawItem(signedAssistantRecord, signedAssistant),
			rawItem(userRecord, { role: "user", content: userRecord.text, timestamp: 2 }),
		];

		const withSignatures = selectLcmCompactionCandidate(
			items,
			{
				contextThreshold: 0.9,
				freshTailCount: 0,
				leafChunkTokens: 50,
			},
			100,
		);
		const withoutSignatures = selectLcmCompactionCandidate(
			[
				rawItem(
					signedAssistantRecord,
					assistantMessage([
						{ type: "text", text: "structured assistant reply" },
						{ type: "thinking", thinking: "internal note" },
						{ type: "toolCall", id: "call-1", name: "read", arguments: { path: "PLAN.md" } },
					]),
				),
				rawItem(userRecord, { role: "user", content: userRecord.text, timestamp: 2 }),
			],
			{
				contextThreshold: 0.9,
				freshTailCount: 0,
				leafChunkTokens: 50,
			},
			100,
		);

		assert.equal(withoutSignatures.shouldCompact, false);
		assert.equal(withSignatures.shouldCompact, true);
		assert.ok(withSignatures.rawTokensOutsideTail > withoutSignatures.rawTokensOutsideTail);
	});

	it("fresh_tail_max_tokens narrows protected tail instead of expanding it", () => {
		const items = [
			rawItem(record(1, "user", "old alpha"), { role: "user", content: "old alpha ".repeat(20), timestamp: 1 }),
			rawItem(record(2, "user", "old beta"), { role: "user", content: "old beta ".repeat(20), timestamp: 2 }),
			rawItem(record(3, "user", "old gamma"), { role: "user", content: "old gamma ".repeat(20), timestamp: 3 }),
			rawItem(record(4, "user", "fresh delta"), { role: "user", content: "fresh delta", timestamp: 4 }),
		];

		const candidate = selectLcmCompactionCandidate(
			items,
			{
				contextThreshold: 0.75,
				freshTailCount: 4,
				freshTailMaxTokens: 20,
				leafChunkTokens: 1,
			},
			10_000,
		);

		assert.equal(candidate.freshTailStartIndex, 3);
		assert.equal(candidate.shouldCompact, true);
		assert.deepEqual(
			candidate.chunk.map((item) => item.record?.id),
			[1],
		);
	});
});

function rawItem(record: StoredLcmRecord, message: AgentMessage) {
	return {
		id: `item-${record.id}`,
		message,
		record,
		tokens: estimateAgentMessageTokens(message),
	};
}
