/** the start of a message, short enough to say back */
export function opening(text: string): string {
	const line = text.replace(/\s+/g, " ").trim();
	return line.length > 60 ? `${line.slice(0, 60).trimEnd()}…` : line;
}
