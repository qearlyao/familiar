#!/usr/bin/env node
// Listens on Filament (https://filament.dm) and rings Familiar's doorbell when someone writes. It runs
// as its own process and nothing in Familiar imports it: stop it, and the feature is gone.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { McpClient, McpHttpError, StreamableHttpTransport } from "@earendil-works/pi-mcp";

import { loadConfig } from "../config/index.js";
import { atomicWriteJson, readFileOrNull } from "../util/fs.js";
import { isRecord } from "../util/guards.js";

const FILAMENT_MCP_URL = "https://api.filament.dm/mcp/agents";
const DEVICE_CODE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
const TOKEN_ENV = "FILAMENT_TOKEN";
const WAKE_KEY_ENV = "WAKE_FILAMENT_KEY";
const SOURCE = "filament";

const POLL_WAIT_SECONDS = 50;
const POLL_TIMEOUT_MS = 90_000;
const MIN_POLL_GAP_MS = 1000;
const MAX_BACKOFF_MS = 5 * 60_000;
/** under the doorbell's 16,000, so a long conversation is trimmed here rather than turned away there */
const MAX_BODY_CHARS = 12_000;
const MAX_TEXT_CHARS = 15_000;

type Item = Record<string, unknown>;

export interface FilamentListenerOptions {
	token: string;
	wakeUrl: string;
	wakeKey: string;
	/** where the place in Filament's feed is kept between runs */
	cursorPath: string;
	signal: AbortSignal;
	filamentUrl?: string;
	minPollGapMs?: number;
	firstBackoffMs?: number;
}

function messagesOf(item: Item): Record<string, unknown>[] {
	return Array.isArray(item.messages) ? item.messages.filter(isRecord) : [];
}

function eventIds(messages: Record<string, unknown>[]): string[] {
	return messages.map((message) => message.event_id).filter((id) => typeof id === "string");
}

/** the same messages handed over twice make the same id, which is how the doorbell knows to ignore them */
function wakeId(item: Item): string {
	const ids = eventIds(messagesOf(item));
	return createHash("sha256")
		.update(ids.length ? ids.join("\n") : JSON.stringify(item))
		.digest("hex")
		.slice(0, 32);
}

/** The item goes over as Filament wrote it, so who said what and where stays intact; only bodies too
    long to carry are cut. */
export function describeItem(item: Item): string {
	const { reply_with: replyWith, ...rest } = item;
	const messages = messagesOf(item);
	const perBody = Math.floor(MAX_BODY_CHARS / Math.max(1, messages.length));
	const content = {
		...rest,
		messages: messages.map((message) =>
			typeof message.body === "string" && message.body.length > perBody
				? { ...message, body: `${message.body.slice(0, perBody)}… [cut here]` }
				: message,
		),
	};
	const reply =
		isRecord(replyWith) && typeof replyWith.tool === "string"
			? `to answer, call ${replyWith.tool} on the filament server with ${JSON.stringify(replyWith.args ?? {})} plus your words as markdown_body.`
			: "filament names no way to answer this one.";
	return `new on filament. ${reply} leave poll_work alone; a listener is already on it.\n${JSON.stringify(content)}`.slice(
		0,
		MAX_TEXT_CHARS,
	);
}

async function poll(client: McpClient, args: Record<string, unknown>, signal: AbortSignal): Promise<Item> {
	const result = await client.callTool("poll_work", args, { signal, timeoutMs: POLL_TIMEOUT_MS });
	const text = result.content.map((block) => (block.type === "text" ? block.text : "")).join("");
	if (result.isError) throw new Error(`poll_work failed: ${text}`);
	const page: unknown = result.structuredContent ?? JSON.parse(text);
	if (!isRecord(page) || !Array.isArray(page.work)) throw new Error("poll_work answered without a work list");
	return page;
}

async function ring({ wakeUrl, wakeKey, signal }: FilamentListenerOptions, item: Item): Promise<void> {
	const response = await fetch(wakeUrl, {
		method: "POST",
		headers: { authorization: `Bearer ${wakeKey}`, "content-type": "application/json" },
		body: JSON.stringify({ id: wakeId(item), text: describeItem(item) }),
		signal,
	});
	const answer = await response.text();
	if (response.ok) return;
	const problem = `the doorbell answered ${response.status}: ${answer}`;
	// a message it will never take must not hold up the ones behind it
	if (response.status === 400 || response.status === 413) console.error(`filament: skipping a message, ${problem}`);
	else throw new Error(problem);
}

function isSignedOut(error: unknown): boolean {
	return error instanceof McpHttpError && (error.status === 401 || error.status === 403);
}

/** Runs until the signal aborts, riding out failures on either side. Throws only when Filament has
    revoked the sign-in, which no retry can mend. */
export async function listenToFilament(options: FilamentListenerOptions): Promise<void> {
	const { token, cursorPath, signal, filamentUrl = FILAMENT_MCP_URL } = options;
	const { minPollGapMs = MIN_POLL_GAP_MS, firstBackoffMs = 2000 } = options;
	const stored = await readFileOrNull(cursorPath, "utf8");
	let cursor: unknown = stored === null ? undefined : JSON.parse(stored).cursor;
	let ack: string[] = [];
	let client: McpClient | undefined;
	let waitSeconds = 0;
	let failures = 0;
	let warnedElsewhere = false;

	while (!signal.aborted) {
		let pauseMs: number;
		try {
			if (!client) {
				client = new McpClient({ name: "familiar-filament", version: "1.0.0" });
				await client.connect(
					new StreamableHttpTransport({
						url: filamentUrl,
						headers: { Authorization: `Bearer ${token}` },
						openGetStream: false,
					}),
				);
				console.log("filament: listening");
			}
			const page = await poll(
				client,
				{
					wait_seconds: waitSeconds,
					listener_id: "familiar",
					...(cursor === undefined ? {} : { cursor }),
					...(ack.length ? { ack } : {}),
				},
				signal,
			);
			ack = [];
			waitSeconds = POLL_WAIT_SECONDS;
			if (page.listening_elsewhere && !warnedElsewhere) {
				warnedElsewhere = true;
				console.warn("filament: something else is listening as this agent too, and may take its messages");
			}
			const skipped: string[] = [];
			for (const item of (page.work as unknown[]).filter(isRecord)) {
				const messages = messagesOf(item);
				const heard = messages.filter((message) => !message.is_from_self);
				// reactions don't wake the agent here any more than they do in its own chat
				if (heard.length) await ring(options, { ...item, messages: heard });
				else skipped.push(...eventIds(messages));
			}
			// only now, with every message safe at the doorbell, is this stretch of the feed done with
			if (page.cursor !== undefined && page.cursor !== cursor) {
				cursor = page.cursor;
				await atomicWriteJson(cursorPath, { cursor });
			}
			ack = skipped;
			failures = 0;
			pauseMs = Math.max(minPollGapMs, typeof page.next_poll_ms === "number" ? page.next_poll_ms : 0);
		} catch (error) {
			await client?.close().catch(() => undefined);
			client = undefined;
			if (signal.aborted) return;
			if (isSignedOut(error)) throw error;
			pauseMs = Math.min(firstBackoffMs * 2 ** failures, MAX_BACKOFF_MS);
			failures += 1;
			console.error(`filament: ${error instanceof Error ? error.message : error}; trying again in ${pauseMs}ms`);
		}
		await sleep(pauseMs, undefined, { signal }).catch(() => undefined);
	}
	await client?.close().catch(() => undefined);
}

/** sets one variable in a .env file and leaves every other line as it was */
export function withEnvValue(env: string, name: string, value: string): string {
	const line = `${name}=${value}`;
	const existing = new RegExp(`^${name}=.*$`, "m");
	if (existing.test(env)) return env.replace(existing, () => line);
	return `${env}${env && !env.endsWith("\n") ? "\n" : ""}${line}\n`;
}

async function oauthPost(path: string, init: RequestInit): Promise<Record<string, unknown>> {
	const response = await fetch(`${FILAMENT_MCP_URL}/oauth/${path}`, { method: "POST", ...init });
	const body: unknown = await response.json().catch(() => undefined);
	if (!isRecord(body)) throw new Error(`Filament's ${path} answered ${response.status} without JSON`);
	return body;
}

const form = (fields: Record<string, string>): RequestInit => ({
	headers: { accept: "application/json" },
	body: new URLSearchParams(fields),
});

function requireField(body: Record<string, unknown>, field: string): string {
	const value = body[field];
	if (typeof value === "string" && value) return value;
	throw new Error(`Filament sign-in failed: ${body.error_description ?? body.error ?? `no ${field} in the answer`}`);
}

async function signIn(): Promise<string> {
	const clientId = requireField(
		await oauthPost("register", {
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				client_name: "Familiar (Custom)",
				token_endpoint_auth_method: "none",
				grant_types: [DEVICE_CODE_GRANT],
				// asked for, though the device flow never redirects
				redirect_uris: ["http://127.0.0.1/unused"],
			}),
		}),
		"client_id",
	);
	const device = await oauthPost(
		"device_authorization",
		form({ client_id: clientId, scope: "filament:agent:control" }),
	);
	const deviceCode = requireField(device, "device_code");
	console.log(`Open this link and approve the agent:\n\n  ${requireField(device, "verification_uri_complete")}\n`);
	let intervalMs = (typeof device.interval === "number" ? device.interval : 5) * 1000;
	for (;;) {
		await sleep(intervalMs);
		const answer = await oauthPost(
			"token",
			form({ grant_type: DEVICE_CODE_GRANT, device_code: deviceCode, client_id: clientId }),
		);
		if (answer.error === "slow_down") intervalMs += 5000;
		else if (answer.error !== "authorization_pending") return requireField(answer, "access_token");
	}
}

async function login(workspacePath: string): Promise<void> {
	const envPath = resolve(workspacePath, ".env");
	const token = await signIn();
	let env = withEnvValue((await readFileOrNull(envPath, "utf8")) ?? "", TOKEN_ENV, token);
	if (!process.env[WAKE_KEY_ENV]) env = withEnvValue(env, WAKE_KEY_ENV, randomBytes(32).toString("hex"));
	await writeFile(envPath, env, { encoding: "utf8", mode: 0o600 });
	console.log(`Signed in. ${TOKEN_ENV} and ${WAKE_KEY_ENV} are in ${envPath}.

Add this to config.toml if it isn't there yet:

[mcp.servers.${SOURCE}]
url = "${FILAMENT_MCP_URL}"
headers = { Authorization = "Bearer \${${TOKEN_ENV}}" }

[wake.sources.${SOURCE}]
key_env = "${WAKE_KEY_ENV}"
trust = "external"
min_interval_seconds = 30

Then start listening with: familiar-filament run`);
}

async function run(workspacePath: string): Promise<void> {
	const token = process.env[TOKEN_ENV];
	if (!token) throw new Error(`${TOKEN_ENV} is not set; run familiar-filament login first`);
	const config = await loadConfig(workspacePath);
	const source = config.wake.sources[SOURCE];
	if (!source) throw new Error(`config.toml has no [wake.sources.${SOURCE}]`);
	const { bindAddress, port } = config.web;
	const host = ["0.0.0.0", "::"].includes(bindAddress) ? "127.0.0.1" : bindAddress;
	const stop = new AbortController();
	process.once("SIGINT", () => stop.abort());
	process.once("SIGTERM", () => stop.abort());
	try {
		await listenToFilament({
			token,
			wakeUrl: `http://${host.includes(":") ? `[${host}]` : host}:${port}/api/wake`,
			wakeKey: source.key,
			cursorPath: resolve(config.workspace.dataDir, "wake", "filament-cursor.json"),
			signal: stop.signal,
		});
	} catch (error) {
		if (!isSignedOut(error)) throw error;
		// a clean exit, so a service manager set to restart on failure leaves it down
		console.error("filament: the sign-in was revoked. Run familiar-filament login, then start this again.");
	}
}

async function main(): Promise<void> {
	const [command, workspace, ...rest] = process.argv.slice(2);
	const commands = { login, run };
	if (rest.length || (command !== "login" && command !== "run")) {
		console.error("Usage: familiar-filament <login|run> [workspace]");
		process.exitCode = 1;
		return;
	}
	const workspacePath = workspace ? resolve(workspace) : resolve(homedir(), ".familiar");
	const envPath = resolve(workspacePath, ".env");
	if (existsSync(envPath)) process.loadEnvFile(envPath);
	await commands[command](workspacePath);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main().catch((error) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	});
}
