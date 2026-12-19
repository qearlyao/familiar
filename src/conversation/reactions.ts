import { opening } from "../util/text.js";

// one emoji: a pictograph with its modifiers, tags and joins, a flag or a lone flag letter, a keycap, or a lone
// skin tone. Checked against every emoji and skin tone in emojibase, so whatever a keyboard sends is kept.
const PICTOGRAPH = String.raw`\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:[\u{E0020}-\u{E007E}]+\u{E007F})?`;
const SINGLE_EMOJI = new RegExp(
	String.raw`^(?:\p{Regional_Indicator}{1,2}|[#*0-9]\uFE0F?\u20E3|\p{Emoji_Modifier}|${PICTOGRAPH}(?:\u200D${PICTOGRAPH})*)$`,
	"u",
);

/** whether the text is exactly one emoji; the web's + field asks this of what you type, too */
export function isSingleEmoji(text: string): boolean {
	return SINGLE_EMOJI.test(text);
}

/** a reaction that can't be kept: not one emoji, or nothing there to put it on */
export class ReactionRefused extends Error {
	override name = "ReactionRefused";
}

/** a reaction as it is kept: one emoji, or empty to take one back. anything else is refused, not trimmed down */
export function reactionEmoji(input: string): string {
	const emoji = input.trim();
	if (emoji && !isSingleEmoji(emoji)) throw new ReactionRefused(`a reaction is a single emoji, not "${input}"`);
	return emoji;
}

/** how the agent hears that you reacted to one of its messages (or took a reaction back) */
export function reactionNoteLine(change: { before: string; after: string; text: string }): string {
	const quoted = change.text.trim() ? ` "${opening(change.text)}"` : "";
	return change.after
		? `(i reacted ${change.after} to your message${quoted})`
		: `(i took back my ${change.before} on your message${quoted})`;
}
