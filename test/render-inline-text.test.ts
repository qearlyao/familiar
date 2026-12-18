import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	CHAT_MARKDOWN_LINK_CARD_CLASS,
	CHAT_MARKDOWN_MEDIA_SPLIT_CLASS,
	remarkBubbles,
	remarkImageParagraphs,
	remarkLinkCards,
} from "../web/src/lib/chatMarkdownLayout.js";

describe("chat markdown media layout", () => {
	it("renders a bare image URL as a split image paragraph", () => {
		const url = "https://files.catbox.moe/faj921.png";
		const tree = {
			type: "root" as const,
			children: [
				{
					type: "paragraph" as const,
					children: [
						{ type: "text" as const, value: "before" },
						{ type: "link" as const, title: null, url, children: [{ type: "text" as const, value: url }] },
						{ type: "text" as const, value: "after" },
					],
				},
			],
		};

		remarkImageParagraphs()(tree);

		const data = { hProperties: { className: CHAT_MARKDOWN_MEDIA_SPLIT_CLASS } };
		assert.deepEqual(tree.children, [
			{ type: "paragraph", data, children: [{ type: "text", value: "before" }] },
			{ type: "paragraph", data, children: [{ type: "image", url, alt: "" }] },
			{ type: "paragraph", data, children: [{ type: "text", value: "after" }] },
		]);
	});

	it("leaves ordinary links and paragraphs unchanged", () => {
		const tree = {
			type: "root" as const,
			children: [
				{
					type: "paragraph" as const,
					children: [
						{
							type: "link" as const,
							title: null,
							url: "https://example.com/docs",
							children: [{ type: "text" as const, value: "docs" }],
						},
					],
				},
			],
		};
		const before = structuredClone(tree);

		remarkImageParagraphs()(tree);

		assert.deepEqual(tree, before);
	});

	it("drops the line breaks that bordered a split image, so the words don't open on an empty line", () => {
		const url = "https://example.com/meme.png";
		const tree = {
			type: "root" as const,
			children: [
				{
					type: "paragraph" as const,
					children: [
						{ type: "text" as const, value: "look\n" },
						{ type: "image" as const, url, alt: "meme" },
						{ type: "text" as const, value: "\nstill bored" },
					],
				},
			],
		};

		remarkImageParagraphs()(tree);

		const data = { hProperties: { className: CHAT_MARKDOWN_MEDIA_SPLIT_CLASS } };
		assert.deepEqual(tree.children, [
			{ type: "paragraph", data, children: [{ type: "text", value: "look" }] },
			{ type: "paragraph", data, children: [{ type: "image", url, alt: "meme" }] },
			{ type: "paragraph", data, children: [{ type: "text", value: "still bored" }] },
		]);
	});
});

describe("chat markdown bubbles", () => {
	const text = (value: string) => ({ type: "paragraph" as const, children: [{ type: "text" as const, value }] });
	type Wrapped = { type: string; data?: { hProperties: { className: string[] } } };
	const classes = (tree: { children: unknown[] }) =>
		(tree.children as Wrapped[]).map((child) => child.data?.hProperties.className.join(" ") ?? child.type);

	it("gives each top-level block its own bubble and leaves objects bare", () => {
		const url = "https://example.com/bread";
		const tree = {
			type: "root" as const,
			children: [
				{ type: "code", lang: null, meta: null, value: "levain sat 08:00" },
				text("first words"),
				{
					type: "list",
					ordered: true,
					spread: true,
					children: [
						{ type: "listItem", spread: false, children: [text("cold kitchen")] },
						{ type: "listItem", spread: false, children: [text("cut it hot")] },
					],
				},
				{ type: "paragraph", children: [{ type: "link", url, title: null, children: [{ type: "text", value: url }] }] },
				{ type: "definition", identifier: "a", label: "a", url, title: null },
				text("last words"),
			],
		};

		remarkLinkCards()(tree as never);
		remarkBubbles()(tree as never);

		// the whole list is one bubble, a definition renders nothing and stays unwrapped,
		// and only the first sentence of the run keeps its top corner round
		assert.deepEqual(classes(tree), [
			"chat-bubble is-bare",
			"chat-bubble is-first",
			"chat-bubble",
			"chat-bubble is-bare",
			"definition",
			"chat-bubble",
		]);
		const card = tree.children[3] as unknown as { children: [{ children: [{ data: { hProperties: { className: string } } }] }] };
		assert.equal(card.children[0].children[0].data.hProperties.className, CHAT_MARKDOWN_LINK_CARD_CLASS);
	});
});
