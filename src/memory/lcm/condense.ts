import { formatLocalTimestamp } from "../../util/time.js";
import type { ChunkIndexer } from "../index/chunk-indexer.js";
import { estimateTextTokens, selectRetainedSummaries } from "./context.js";
import { indexLcmSummaries } from "./indexer.js";
import type { LcmStore } from "./store.js";
import { capSummaryText, type LcmSummarizer } from "./summarizer.js";
import type { StoredLcmSummary } from "./types.js";

export interface LcmCondenseConfig {
	condenseGroupSize: number;
	maxSummaryDepth: number;
	condensedTargetTokens: number;
	leafChunkTokens: number;
}

export interface LcmCondenseOptions {
	segmentId: string;
	depth: number;
	store: LcmStore;
	summarizer: LcmSummarizer;
	config: LcmCondenseConfig;
	/** adjacent summaries at `depth`, oldest first; ones carried over /new belong to earlier segments */
	summaryIds: readonly number[];
	/** the summary right before them in the context */
	previousSummary?: string;
	indexer?: ChunkIndexer;
	signal?: AbortSignal;
}

export async function condense(input: LcmCondenseOptions): Promise<StoredLcmSummary[]> {
	const groupSize = positiveInteger(input.config.condenseGroupSize, "condenseGroupSize");
	const maxDepth = positiveInteger(input.config.maxSummaryDepth, "maxSummaryDepth");
	if (input.depth >= maxDepth) return [];

	const children = input.summaryIds.flatMap((id) => {
		const summary = input.store.getSummary(id);
		return summary?.status === "ready" && input.store.getSummaryChildren(id).length === 0 ? [summary] : [];
	});

	let previousSummary = input.previousSummary;
	const created: StoredLcmSummary[] = [];
	const minTokens = Math.max(input.config.condensedTargetTokens, Math.floor(input.config.leafChunkTokens * 0.1));
	for (const group of groupChildren(children, groupSize, minTokens)) {
		const coversFromRecordId = minNullable(group.map((summary) => summary.coversFromRecordId));
		const coversToRecordId = maxNullable(group.map((summary) => summary.coversToRecordId));
		const text = capSummaryText(
			await summarizeCondensedGroup({
				group,
				targetTokens: input.config.condensedTargetTokens,
				depth: input.depth + 1,
				// Like lossless-claw, only the first condensed level reads the note before it.
				previousSummary: input.depth === 1 ? previousSummary : undefined,
				summarizer: input.summarizer,
				signal: input.signal,
			}),
			input.config.condensedTargetTokens,
		);
		previousSummary = text;
		const id = input.store.insertSummary({
			segmentId: input.segmentId,
			depth: input.depth + 1,
			status: "ready",
			text,
			coversFromRecordId,
			coversToRecordId,
			source: {
				sourceType: "manual",
				sourceRef: `lcm_condense:d${input.depth + 1}:${group.map((summary) => summary.id).join("-")}`,
			},
			sourceItems: group.map((summary) => ({ sourceRef: `lcm_summary:${summary.id}` })),
			parents: group.map((summary) => summary.id),
			metadata: {
				source: "condense",
				childDepth: input.depth,
				childSummaryIds: group.map((summary) => summary.id),
				...coverageMetadataFromSummaries(group),
			},
		});
		const summary = input.store.getSummary(id);
		if (summary) {
			created.push(summary);
			if (input.indexer) {
				await indexLcmSummaries({ indexer: input.indexer, summaries: [summary], signal: input.signal }).catch(
					(error) => console.error("memory LCM condensed summary indexing failed", error),
				);
			}
		}
	}

	return created;
}

export function renderCondensedSummariesForContext(summaries: readonly StoredLcmSummary[]): StoredLcmSummary[] {
	return selectRetainedSummaries(summaries);
}

/** Group size is a floor: a group closes once it also carries enough text to be worth condensing (lossless-claw's condensedMinChunkTokens). */
function groupChildren(
	children: readonly StoredLcmSummary[],
	groupSize: number,
	minTokens: number,
): StoredLcmSummary[][] {
	const groups: StoredLcmSummary[][] = [];
	let group: StoredLcmSummary[] = [];
	let tokens = 0;
	for (const child of children) {
		group.push(child);
		tokens += estimateTextTokens(child.text);
		if (group.length >= groupSize && tokens >= minTokens) {
			groups.push(group);
			group = [];
			tokens = 0;
		}
	}
	return groups;
}

async function summarizeCondensedGroup(input: {
	group: StoredLcmSummary[];
	targetTokens: number;
	depth: number;
	previousSummary?: string;
	summarizer: LcmSummarizer;
	signal?: AbortSignal;
}): Promise<string> {
	return input.summarizer.summarizeCondensed(
		{
			text: renderCondensedSummaryInput(input.group),
			targetTokens: input.targetTokens,
			depth: input.depth,
			childSummaryCount: input.group.length,
			previousSummary: input.previousSummary,
		},
		input.signal,
	);
}

function renderCondensedSummaryInput(group: readonly StoredLcmSummary[]): string {
	return group
		.map((summary) =>
			[
				`<summary id="${summary.id}" depth="${summary.depth}" from="${summary.coversFromRecordId ?? ""}" to="${
					summary.coversToRecordId ?? ""
				}" tokens="${estimateTextTokens(summary.text)}">`,
				formatSummaryTimeRange(summary),
				summary.text,
				"</summary>",
			]
				.filter(Boolean)
				.join("\n"),
		)
		.join("\n\n");
}

function formatSummaryTimeRange(summary: StoredLcmSummary): string {
	const from = metadataTime(summary.metadata?.coverageFromHappenedAt ?? summary.metadata?.timestamp);
	const to = metadataTime(summary.metadata?.coverageToHappenedAt ?? summary.metadata?.timestamp);
	if (!from && !to) return "";
	return `[time_range ${from ?? "unknown"} - ${to ?? "unknown"}]`;
}

function metadataTime(value: unknown): string | null {
	return typeof value === "string" && value.trim() ? formatLocalTimestamp(value.trim()) : null;
}

function minNullable(values: Array<number | null>): number | null {
	const present = values.filter((value): value is number => value !== null);
	return present.length === 0 ? null : Math.min(...present);
}

function maxNullable(values: Array<number | null>): number | null {
	const present = values.filter((value): value is number => value !== null);
	return present.length === 0 ? null : Math.max(...present);
}

function coverageMetadataFromSummaries(group: readonly StoredLcmSummary[]): Record<string, string> {
	const from = firstValidTime(
		group.map((summary) => summary.metadata?.coverageFromHappenedAt ?? summary.metadata?.timestamp),
	);
	const to = lastValidTime(
		group.map((summary) => summary.metadata?.coverageToHappenedAt ?? summary.metadata?.timestamp),
	);
	return {
		...(from ? { coverageFromHappenedAt: from } : {}),
		...(to ? { coverageToHappenedAt: to, timestamp: to } : {}),
	};
}

function firstValidTime(values: readonly unknown[]): string | null {
	for (const value of values) {
		if (typeof value === "string" && Number.isFinite(Date.parse(value))) return value;
	}
	return null;
}

function lastValidTime(values: readonly unknown[]): string | null {
	for (let index = values.length - 1; index >= 0; index -= 1) {
		const value = values[index];
		if (typeof value === "string" && Number.isFinite(Date.parse(value))) return value;
	}
	return null;
}

function positiveInteger(value: number, name: string): number {
	if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be an integer >= 1`);
	return value;
}
