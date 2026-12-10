// pi ships tool_search as an AgentSession extension; this rebuilds it over familiar's own loadout,
// ranking with pi-codemode's catalog search so it finds what codemode's api() finds.
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { CodemodeJsonSchema } from "@earendil-works/pi-codemode";
import {
	type DiscoveryCatalog,
	type DiscoveryNamespace,
	type DiscoveryTool,
	searchCatalog,
} from "@earendil-works/pi-codemode/discovery";
import { isMcpInputSchemaDeclarable } from "@earendil-works/pi-mcp";
import { Type } from "typebox";

const TOOL_SEARCH_TOOL_NAME = "tool_search";
const DEFAULT_TOOL_SEARCH_LIMIT = 8;
/** tools without an output schema resolve to their text in scripts */
const TEXT_OUTPUT_SCHEMA: CodemodeJsonSchema = { type: "string" };

/** the group a tool belongs to, like the mcp server it came from */
export type NamespaceOf = (name: string) => DiscoveryNamespace | undefined;

/** what a script sees of a tool */
export function toCodemodeDeclaration(tool: AgentTool<any>, namespace?: string): DiscoveryTool {
	return {
		name: tool.name,
		description: tool.description,
		inputSchema: tool.parameters as CodemodeJsonSchema,
		outputSchema: (tool.outputSchema as CodemodeJsonSchema | undefined) ?? TEXT_OUTPUT_SCHEMA,
		...(namespace ? { namespace } : {}),
	};
}

/** the tools as scripts and searches see them, each under its namespace */
export function toolCatalog(tools: readonly AgentTool<any>[], namespaceOf?: NamespaceOf): DiscoveryCatalog {
	const namespaces = new Map<string, DiscoveryNamespace>();
	const catalogTools = tools.map((tool) => {
		const namespace = namespaceOf?.(tool.name);
		if (namespace && !namespaces.has(namespace.name)) namespaces.set(namespace.name, namespace);
		return toCodemodeDeclaration(tool, namespace?.name);
	});
	return { tools: catalogTools, namespaces: [...namespaces.values()] };
}

const firstLine = (text: string | undefined) => text?.trim().split(/\r?\n/)[0] ?? "";

/** names the sources there is to search: each namespace once, and loose tools by name */
export function createToolSearchDescription(searchable: readonly AgentTool<any>[], namespaceOf: NamespaceOf): string {
	const namespaces = new Map<string, DiscoveryNamespace>();
	const loose: string[] = [];
	for (const tool of searchable) {
		const namespace = namespaceOf(tool.name);
		if (namespace) namespaces.set(namespace.name, namespace);
		else loose.push(tool.name);
	}
	const sources = [
		...[...namespaces.values()].map((namespace) => {
			const description = firstLine(namespace.description);
			return description ? `- ${namespace.name}: ${description}` : `- ${namespace.name}`;
		}),
		...loose.map((name) => `- ${name}`),
	];
	return `find tools you aren't holding yet and bring the best matches into reach; they become callable from your next turn. searches names, descriptions and arguments, so describe what you want to do. there's more to find from:\n${sources.join("\n")}`;
}

const toolSearchSchema = Type.Object({
	query: Type.String({ description: "what you're looking for, in a few words." }),
	limit: Type.Optional(Type.Number({ description: `most tools to load. defaults to ${DEFAULT_TOOL_SEARCH_LIMIT}.` })),
});

/** ranks the searchable tools not yet held and hands the matches to onLoad */
export function createToolSearchTool(
	searchable: readonly AgentTool<any>[],
	namespaceOf: NamespaceOf,
	held: () => ReadonlySet<string>,
	onLoad: (tools: AgentTool<any>[]) => void,
): AgentTool<typeof toolSearchSchema> {
	return {
		name: TOOL_SEARCH_TOOL_NAME,
		label: "Tool Search",
		description: createToolSearchDescription(searchable, namespaceOf),
		parameters: toolSearchSchema,
		async execute(_toolCallId, { query, limit }) {
			if (query.trim() === "") throw new Error("query must not be empty");
			const max = limit ?? DEFAULT_TOOL_SEARCH_LIMIT;
			if (!Number.isInteger(max) || max <= 0) throw new Error("limit must be a positive integer");
			const holding = held();
			// a parameter name providers reject (`$vectorSearch`) would fail every request once declared;
			// codemode scripts can still call those tools
			const candidates = searchable.filter(
				(tool) => !holding.has(tool.name) && isMcpInputSchemaDeclarable(tool.parameters),
			);
			const matches = searchCatalog(toolCatalog(candidates, namespaceOf), query, max).map(
				(match) => candidates.find((tool) => tool.name === match.name)!,
			);
			if (matches.length === 0) return { content: [{ type: "text", text: "nothing matched." }], details: undefined };
			onLoad(matches);
			const listed = matches.map((tool) => `- ${tool.name}: ${firstLine(tool.description)}`).join("\n");
			return {
				content: [{ type: "text", text: `loaded ${matches.length}, callable from your next turn:\n${listed}` }],
				details: undefined,
			};
		},
	};
}
