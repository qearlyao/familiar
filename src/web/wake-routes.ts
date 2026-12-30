import type { IncomingMessage, ServerResponse } from "node:http";

import type { Config } from "../config/index.js";
import type { WakeRunner } from "../runtime/wake.js";
import { isRecord } from "../util/guards.js";
import { readBearerToken, safeEqual } from "./auth.js";
import { HttpError, readJsonBody, sendJson } from "./http.js";

export const WAKE_PATH = "/api/wake";
const MAX_ID_CHARS = 200;
const MAX_TEXT_CHARS = 16_000;

function readField(body: Record<string, unknown>, field: "id" | "text", maxChars: number): string {
	const value = body[field];
	if (typeof value !== "string" || !value.trim()) throw new HttpError(400, `${field} must be a non-empty string`);
	if (value.length > maxChars) throw new HttpError(413, `${field} is longer than ${maxChars} characters`);
	return value;
}

/** The doorbell sits outside /api/web: a source's key opens this path and nothing else, and no WebUI
    sign-in opens it. Returns false for every other path. */
export async function handleWakeRequest(
	config: Config,
	wake: Pick<WakeRunner, "ring">,
	request: IncomingMessage,
	response: ServerResponse,
	url: URL,
): Promise<boolean> {
	if (url.pathname !== WAKE_PATH) return false;
	try {
		if (request.method !== "POST") throw new HttpError(405, "use POST");
		const key = readBearerToken(request);
		// the key names the source, so a sender cannot claim to be another one
		const source = Object.entries(config.wake.sources).find(([, { key: own }]) => key && safeEqual(key, own))?.[0];
		if (!source) throw new HttpError(401, "unauthorized");
		const body = await readJsonBody(request);
		if (!isRecord(body)) throw new HttpError(400, "Request body must be an object");
		const status = await wake.ring(source, {
			id: readField(body, "id", MAX_ID_CHARS),
			text: readField(body, "text", MAX_TEXT_CHARS),
		});
		if (status === "full") throw new HttpError(429, "too much is waiting already; try again later");
		sendJson(response, status === "queued" ? 202 : 200, { status });
	} catch (error) {
		if (!(error instanceof HttpError)) throw error;
		sendJson(response, error.status, { error: error.message });
	}
	return true;
}
