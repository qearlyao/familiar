// follows pi's coding-agent/src/extensions/codemode (tool.ts + execute.ts): the listing, budget and
// discovery globals are pi-codemode's own. pi only ships the tool as an AgentSession extension, so
// this rebuilds it over plain AgentTools; store()/load() and models.* need pi's session and are left out.
import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import {
	type CodemodeResult,
	CodemodeSandbox,
	type CodemodeTool,
	parseCodemodeSource,
	renderToolSample,
} from "@earendil-works/pi-codemode";
import {
	codemodeSection,
	DISCOVERY_GLOBALS,
	type DiscoveryCatalog,
	discover,
} from "@earendil-works/pi-codemode/discovery";
import { toCodemodeIdentifier } from "@earendil-works/pi-codemode/names";
import { Type } from "typebox";
import { type NamespaceOf, toCodemodeDeclaration, toolCatalog } from "./tool-search.js";

export const CODEMODE_TOOL_NAME = "codemode";
/** estimated tokens the tool declarations in the description may spend */
const DEFAULT_CODEMODE_INLINE_BUDGET = 3000;
const CHARS_PER_TOKEN = 4;
const DEFAULT_MAX_OUTPUT_TOKENS = 10_000;
/** the worker shares the process; without a cap a runaway script can grow to wasm32's 4 GiB */
const CODEMODE_MEMORY_LIMIT_BYTES = 256 * 1024 * 1024;

const DESCRIPTION_INTRO = `run javascript that calls your tools as \`await tools.<name>(args)\`, including ones you haven't loaded. only what you text(), console.log, image() or return comes back, so the results in between never touch your context — use it to chain calls, fan out with Promise.all, or pare a big result down.
- mcp tools resolve to their whole CallToolResult (read \`result.content\`, check \`result.isError\`); other tools resolve to their text output.
- not every tool is listed below. \`return await api(...)\` shows the rest: a namespace's tools, tools by name with their whole docs, or \`{ query: "what you want to do", namespace? }\` to search. ask for everything you need in one call.
- \`image(result.content[0])\` passes an image along; \`exit()\` ends the script early.
- an optional first line \`// @options: {"max_output_tokens": 10000, "timeout_ms": 60000}\` sets the output budget (10000 tokens by default) and a hard deadline (none by default).`;

export interface CodemodeDescriptionOptions {
	namespaceOf?: NamespaceOf;
	/** callable but never listed with a declaration; their namespaces are still listed */
	deferred?: ReadonlySet<string>;
	inlineBudget?: number;
}

/** the intro, then pi's codemode section: namespaces one line each and declarations within the budget */
export function createCodemodeDescription(
	listed: readonly AgentTool<any>[],
	options: CodemodeDescriptionOptions = {},
): string {
	const catalog = toolCatalog(listed, options.namespaceOf);
	const section = codemodeSection(
		{ ...catalog, tools: catalog.tools.filter((tool) => !options.deferred?.has(tool.name)) },
		options.inlineBudget ?? DEFAULT_CODEMODE_INLINE_BUDGET,
	);
	return section ? `${DESCRIPTION_INTRO}\n\n${section}` : DESCRIPTION_INTRO;
}

function textOf(result: AgentToolResult<unknown>): string {
	return (result.content ?? [])
		.filter((block): block is TextContent => block.type === "text")
		.map((block) => block.text)
		.join("\n");
}

function valueText(value: unknown): string {
	if (typeof value === "string") return value;
	return JSON.stringify(value) ?? String(value);
}

function formatError(result: Extract<CodemodeResult, { ok: false }>): string {
	const { error } = result;
	const head =
		error.kind === "script"
			? (error.stack ?? `${error.name ?? "Error"}: ${error.message}`)
			: error.kind === "timeout"
				? `Script timed out: ${error.message}`
				: error.kind === "aborted"
					? `Script aborted: ${error.message}`
					: `Script sandbox failed: ${error.message}`;
	const calls =
		result.calls.length === 0
			? "No tool calls were made."
			: `Tool calls made before the failure (they are not undone): ${result.calls.map((call) => `${call.name} (${call.status})`).join(", ")}`;
	return `${head}\n\n${calls}`;
}

/** past the budget, the text keeps its start and end and the whole of it goes to a temp file */
async function truncateOutput(
	items: (TextContent | ImageContent)[],
	maxTokens: number,
): Promise<(TextContent | ImageContent)[]> {
	const combined = items
		.filter((item): item is TextContent => item.type === "text")
		.map((item) => item.text)
		.join("\n");
	const budget = maxTokens * CHARS_PER_TOKEN;
	if (combined.length <= budget) return items;
	const headChars = Math.floor(budget / 2);
	const tailChars = budget - headChars;
	const removed = combined.length - headChars - tailChars;
	const tail = tailChars > 0 ? combined.slice(-tailChars) : "";
	let text = `Warning: truncated output (original token count: ${Math.ceil(combined.length / CHARS_PER_TOKEN)})\nTotal output lines: ${combined.split("\n").length}\n\n${combined.slice(0, headChars)}…${Math.ceil(removed / CHARS_PER_TOKEN)} tokens truncated…${tail}`;
	const path = join(tmpdir(), `codemode-${randomBytes(8).toString("hex")}.txt`);
	try {
		await writeFile(path, combined, { mode: 0o600 });
		text += `\n\n[Full output: ${path} (read with offset/limit)]`;
	} catch (error) {
		text += `\n\n[Could not save the full output: ${error instanceof Error ? error.message : String(error)}]`;
	}
	return [{ type: "text", text }, ...items.filter((item) => item.type === "image")];
}

/** api(), searchTools(), describeTool() and describeNamespace(), answered from a catalog built on first use */
function discoveryGlobals(tools: readonly AgentTool<any>[], namespaceOf: NamespaceOf | undefined): CodemodeTool[] {
	let catalog: DiscoveryCatalog | undefined;
	return DISCOVERY_GLOBALS.map((name) => ({
		name,
		spread: true,
		execute: (args) => {
			catalog ??= toolCatalog(tools, namespaceOf);
			return discover(catalog, name, args as unknown[]);
		},
	}));
}

const codemodeSchema = Type.Object({
	code: Type.String({
		description:
			'raw javascript source; top-level await and return work. may start with a `// @options: {"max_output_tokens": 1000}` line.',
	}),
});

export interface CodemodeToolOptions extends CodemodeDescriptionOptions {
	/** declared to the model already, so callable from scripts but not listed again */
	direct?: ReadonlySet<string>;
}

export interface CodemodeAgentTool extends AgentTool<typeof codemodeSchema> {
	/** whether scripts can call the tool of this name */
	reaches(name: string): boolean;
}

/**
 * what a call of a tool the turn doesn't have gets back, in pi's words: the script that reaches it, or
 * undefined for the loop's "Tool X not found". a tool already held was loaded mid-turn and is there next turn.
 */
export function missingToolError(held: readonly AgentTool<any>[], name: string): string | undefined {
	if (held.some((tool) => tool.name === name)) return undefined;
	const codemode = held.find((tool): tool is CodemodeAgentTool => tool.name === CODEMODE_TOOL_NAME);
	if (!codemode?.reaches(name)) return undefined;
	return `Tool ${name} is not available as a direct tool call: call it from a ${CODEMODE_TOOL_NAME} script, as \`await tools.${toCodemodeIdentifier(name)}(args)\``;
}

/**
 * scripts reach every tool given; only what the script prints or returns lands in context.
 * nested calls skip the agent's tool events, so they don't show up as their own calls.
 */
export function createCodemodeTool(
	callable: readonly AgentTool<any>[],
	options: CodemodeToolOptions = {},
): CodemodeAgentTool {
	const tools = callable.filter((tool) => tool.name !== CODEMODE_TOOL_NAME);
	const listed = tools.filter((tool) => !options.direct?.has(tool.name));
	return {
		name: CODEMODE_TOOL_NAME,
		label: "Codemode",
		description: createCodemodeDescription(listed, options),
		parameters: codemodeSchema,
		reaches: (name) => tools.some((tool) => tool.name === name),
		async execute(toolCallId, input, signal) {
			const startedAt = performance.now();
			const { code, options: sourceOptions } = parseCodemodeSource(input.code);
			let callCount = 0;
			const sandboxTools: CodemodeTool[] = tools.map((tool) => ({
				name: tool.name,
				description: renderToolSample(toCodemodeDeclaration(tool)),
				async execute(args, { signal: callSignal }) {
					const result = await tool.execute(`${toolCallId}/${++callCount}`, args as never, callSignal);
					// a declared output schema resolves to structuredContent, error results included
					if (tool.outputSchema && result.structuredContent !== undefined) return result.structuredContent;
					const text = textOf(result);
					if (result.isError) throw new Error(text || `Tool "${tool.name}" failed`);
					return text;
				},
			}));
			const sandbox = new CodemodeSandbox({
				tools: sandboxTools,
				globals: discoveryGlobals(tools, options.namespaceOf),
				timeoutMs: sourceOptions.timeoutMs ?? Number.POSITIVE_INFINITY,
				memoryLimitBytes: CODEMODE_MEMORY_LIMIT_BYTES,
			});
			let result: CodemodeResult;
			try {
				result = await sandbox.execute(code, { signal });
			} finally {
				await sandbox.close();
			}

			const items: (TextContent | ImageContent)[] = result.output.map((item) =>
				item.type === "text" ? { type: "text", text: item.text } : item,
			);
			if (!result.ok) items.push({ type: "text", text: `Script error:\n${formatError(result)}` });
			else if (result.value !== undefined) items.push({ type: "text", text: valueText(result.value) });
			const output = await truncateOutput(items, sourceOptions.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS);
			const wallTime = ((performance.now() - startedAt) / 1000).toFixed(1);
			const header = `${result.ok ? "Script completed" : "Script failed"}\nWall time ${wallTime} seconds\nOutput:\n`;
			return {
				content: [{ type: "text", text: header }, ...output],
				details: undefined,
				...(result.ok ? {} : { isError: true }),
			};
		},
	};
}
