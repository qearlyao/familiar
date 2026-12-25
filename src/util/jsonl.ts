import { createReadStream } from "node:fs";
import { mkdir, open } from "node:fs/promises";
import { dirname } from "node:path";
import { createInterface } from "node:readline";

const NEWLINE = 0x0a;

/** adds one record. A write a power cut interrupted leaves the file without its closing newline (a record
    cut short, or null bytes), so the new record starts on a line of its own instead of joining the damage */
export async function appendJsonl(
	path: string,
	record: unknown,
	replacer?: (key: string, value: unknown) => unknown,
): Promise<void> {
	await mkdir(dirname(path), { recursive: true });
	const file = await open(path, "a+");
	try {
		const { size } = await file.stat();
		const last = Buffer.alloc(1, NEWLINE);
		if (size > 0) await file.read(last, 0, 1, size - 1);
		await file.appendFile(`${last[0] === NEWLINE ? "" : "\n"}${JSON.stringify(record, replacer)}\n`, "utf8");
	} finally {
		await file.close();
	}
}

/** the file's records, one line in memory at a time. A line that `accepts` turns down, or that isn't JSON
    at all, is logged and skipped: one damaged line must not cost the rest of the file.
    `wants` passes over lines by their raw text, before the cost of parsing them */
export async function* readJsonl<T>(
	path: string,
	accepts: (value: unknown) => value is T,
	wants: (line: string) => boolean = () => true,
): AsyncGenerator<T> {
	let index = 0;
	for await (const line of createInterface({
		input: createReadStream(path),
		crlfDelay: Number.POSITIVE_INFINITY,
	})) {
		index += 1;
		if (!line.trim() || !wants(line)) continue;
		let parsed: unknown;
		try {
			parsed = JSON.parse(line);
		} catch {
			console.error(`skipping unparsable line: ${path}:${index}`);
			continue;
		}
		if (accepts(parsed)) yield parsed;
		else console.error(`skipping malformed record: ${path}:${index}`);
	}
}
