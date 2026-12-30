import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { describe, it } from "node:test";

import { describeItem, listenToFilament, withEnvValue } from "../src/connectors/filament.js";
import { createTempDataDir, type TestAfter } from "./helpers.js";

type Json = Record<string, any>;

async function serve(
	t: TestAfter,
	handle: (body: Json, request: IncomingMessage, response: ServerResponse) => void,
): Promise<string> {
	const server = createServer(async (request, response) => {
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk);
		const raw = Buffer.concat(chunks).toString();
		handle(raw ? JSON.parse(raw) : {}, request, response);
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}

/** Filament as its guide describes it: poll_work hands out one page per cursor, then nothing. */
async function fakeFilament(t: TestAfter, pages: Json[]) {
	const polls: Json[] = [];
	const url = await serve(t, (message, request, response) => {
		if (request.headers.authorization !== "Bearer good") return void response.writeHead(401).end();
		if (message.id === undefined) return void response.writeHead(202).end();
		let result: Json = {};
		if (message.method === "initialize") {
			result = { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "f", version: "1" } };
		} else if (message.method === "tools/call") {
			polls.push(message.params.arguments);
			const at = Number(message.params.arguments.cursor ?? 0);
			const page = { work: pages[at]?.work ?? [], cursor: String(Math.min(at + 1, pages.length)), next_poll_ms: 0 };
			result = { content: [{ type: "text", text: JSON.stringify(page) }] };
		}
		response.writeHead(200, { "content-type": "application/json" });
		response.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
	});
	return { url, polls };
}

async function fakeDoorbell(t: TestAfter, answers: number[] = []) {
	const rings: Json[] = [];
	const url = await serve(t, (body, request, response) => {
		assert.equal(request.headers.authorization, "Bearer wake-key");
		rings.push(body);
		response.writeHead(answers.shift() ?? 202).end("{}");
	});
	return { url, rings };
}

const item = (id: string, extra: Json = {}): Json => ({
	kind: "message",
	channel_id: "c1",
	messages: [{ event_id: id, body: `hello from ${id}`, sender: "Lapis", ...extra }],
	reply_with: { tool: "post_message", args: { channel_id: "c1" } },
});

async function listenUntil(
	t: TestAfter,
	urls: { filamentUrl: string; wakeUrl: string },
	done: () => boolean,
): Promise<string> {
	const cursorPath = resolve(await createTempDataDir(t), "cursor.json");
	const stop = new AbortController();
	t.after(() => stop.abort());
	const listening = listenToFilament({
		token: "good",
		wakeKey: "wake-key",
		cursorPath,
		signal: stop.signal,
		minPollGapMs: 5,
		firstBackoffMs: 5,
		...urls,
	});
	for (let attempt = 0; attempt < 400 && !done(); attempt++) await new Promise((r) => setTimeout(r, 5));
	stop.abort();
	await listening;
	assert.ok(done(), "timed out");
	return cursorPath;
}

describe("filament listener", () => {
	it("rings once per item, moves the cursor on, and skips its own words and reactions", async (t) => {
		t.mock.method(console, "log", () => {});
		const filament = await fakeFilament(t, [
			{ work: [item("a"), item("mine", { is_from_self: true }), { kind: "reaction", emoji: "🌿" }] },
			{ work: [item("b")] },
		]);
		const doorbell = await fakeDoorbell(t);
		const cursorPath = await listenUntil(
			t,
			{ filamentUrl: filament.url, wakeUrl: doorbell.url },
			() => filament.polls.length >= 3,
		);
		assert.equal(doorbell.rings.length, 2);
		assert.match(doorbell.rings[0].text, /call post_message on the filament server with \{"channel_id":"c1"\}/);
		assert.match(doorbell.rings[0].text, /"body":"hello from a","sender":"Lapis"/);
		assert.notEqual(doorbell.rings[0].id, doorbell.rings[1].id);
		assert.deepEqual(filament.polls.slice(0, 3), [
			{ wait_seconds: 0, listener_id: "familiar" },
			{ wait_seconds: 50, listener_id: "familiar", cursor: "1", ack: ["mine"] },
			{ wait_seconds: 50, listener_id: "familiar", cursor: "2" },
		]);
		assert.deepEqual(JSON.parse(await readFile(cursorPath, "utf8")), { cursor: "2" });
	});

	it("holds its place while the doorbell is down and sends the same id again", async (t) => {
		t.mock.method(console, "log", () => {});
		t.mock.method(console, "error", () => {});
		const filament = await fakeFilament(t, [{ work: [item("a")] }]);
		const doorbell = await fakeDoorbell(t, [503, 429]);
		await listenUntil(t, { filamentUrl: filament.url, wakeUrl: doorbell.url }, () => filament.polls.at(-1)?.cursor === "1");
		assert.equal(doorbell.rings.length, 3);
		assert.equal(new Set(doorbell.rings.map((ring) => ring.id)).size, 1);
	});

	it("moves past a message the doorbell will never take", async (t) => {
		t.mock.method(console, "log", () => {});
		t.mock.method(console, "error", () => {});
		const filament = await fakeFilament(t, [{ work: [item("a"), item("b")] }]);
		const doorbell = await fakeDoorbell(t, [413]);
		await listenUntil(t, { filamentUrl: filament.url, wakeUrl: doorbell.url }, () => filament.polls.at(-1)?.cursor === "1");
		assert.equal(doorbell.rings.length, 2);
	});

	it("stops when the sign-in is revoked", async (t) => {
		const filament = await fakeFilament(t, []);
		await assert.rejects(
			listenToFilament({
				token: "revoked",
				wakeKey: "wake-key",
				wakeUrl: "http://127.0.0.1:1/",
				filamentUrl: filament.url,
				cursorPath: resolve(await createTempDataDir(t), "cursor.json"),
				signal: AbortSignal.timeout(5000),
			}),
			{ status: 401 },
		);
	});

	it("cuts long bodies to what the doorbell takes and keeps the way to answer", () => {
		const text = describeItem(item("a", { body: "x".repeat(50_000) }));
		assert.ok(text.length < 16_000);
		assert.match(text, /post_message/);
		assert.match(text, /\[cut here\]/);
	});

	it("sets a .env value in place, or adds it", () => {
		assert.equal(withEnvValue("A=1\nTOKEN=\nB=2\n", "TOKEN", "a$&b"), "A=1\nTOKEN=a$&b\nB=2\n");
		assert.equal(withEnvValue("A=1", "TOKEN", "x"), "A=1\nTOKEN=x\n");
	});
});
