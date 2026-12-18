import type { Image, Link, Paragraph, PhrasingContent, Root, RootContent } from "mdast";

export const CHAT_MARKDOWN_MEDIA_SPLIT_CLASS = "chat-markdown-media-split";
const IMAGE_URL_RE = /\.(?:jpe?g|png|gif|webp)(?:\?[^\s]*)?$/i;

function hasVisibleChildren(children: PhrasingContent[]): boolean {
  return children.some((child) => child.type !== "text" || child.value.trim().length > 0);
}

function paragraph(children: PhrasingContent[], splitByMedia = false): Paragraph {
  if (!splitByMedia) return { type: "paragraph", children };
  return {
    type: "paragraph",
    children,
    data: { hProperties: { className: CHAT_MARKDOWN_MEDIA_SPLIT_CLASS } },
  };
}

function bareImage(node: PhrasingContent): Image | undefined {
  const child = node.type === "link" && node.children.length === 1 ? node.children[0] : undefined;
  if (node.type !== "link" || node.title != null || child?.type !== "text" || child.value !== node.url) return;
  return IMAGE_URL_RE.test(node.url) ? { type: "image", url: node.url, alt: "" } : undefined;
}

/** The words left beside an image keep the line breaks that bordered it; paragraphs keep their
    whitespace (pre-wrap), so a leading one would open the text with an empty line. */
function trimEdges(children: PhrasingContent[]): PhrasingContent[] {
  const trimmed = [...children];
  const first = trimmed[0];
  if (first?.type === "text") trimmed[0] = { ...first, value: first.value.trimStart() };
  const last = trimmed.at(-1);
  if (last?.type === "text") trimmed[trimmed.length - 1] = { ...last, value: last.value.trimEnd() };
  return trimmed;
}

function splitImageParagraph(parent: Paragraph): RootContent[] {
  const children = parent.children.map((child) => bareImage(child) ?? child);
  if (!children.some((child) => child.type === "image")) return [parent];

  const blocks: RootContent[] = [];
  let textChildren: PhrasingContent[] = [];

  for (const child of children) {
    if (child.type !== "image") {
      textChildren.push(child);
      continue;
    }

    if (hasVisibleChildren(textChildren)) blocks.push(paragraph(trimEdges(textChildren), true));
    textChildren = [];
    blocks.push(paragraph([child], true));
  }

  if (hasVisibleChildren(textChildren)) blocks.push(paragraph(trimEdges(textChildren), true));
  return blocks.length > 0 ? blocks : [parent];
}

export function remarkImageParagraphs() {
  return (tree: Root) => {
    for (let index = 0; index < tree.children.length; index += 1) {
      const child = tree.children[index];
      if (child?.type !== "paragraph") continue;
      const replacement = splitImageParagraph(child);
      if (replacement.length === 1 && replacement[0] === child) continue;
      tree.children.splice(index, 1, ...replacement);
      index += replacement.length - 1;
    }
  };
}

export const CHAT_MARKDOWN_LINK_CARD_CLASS = "chat-link-card";

/** The one thing a paragraph says, when it says only one: a lone image, a lone link. */
function loneChild(paragraph: Paragraph): PhrasingContent | undefined {
  const visible = paragraph.children.filter((c) => c.type !== "text" || c.value.trim().length > 0);
  return visible.length === 1 ? visible[0] : undefined;
}

/** A link alone in its own paragraph is a door out of the room, not a word in a sentence. */
function linkCard(paragraph: Paragraph): Link | undefined {
  const link = loneChild(paragraph);
  return link?.type === "link" && /^https?:\/\//i.test(link.url) ? link : undefined;
}

export function remarkLinkCards() {
  return (tree: Root) => {
    for (const child of tree.children) {
      const link = child.type === "paragraph" ? linkCard(child) : undefined;
      if (link) link.data = { ...link.data, hProperties: { className: CHAT_MARKDOWN_LINK_CARD_CLASS } };
    }
  };
}

export const CHAT_BUBBLE_CLASS = "chat-bubble";

/** Objects rather than sentences: they sit on the page with no bubble around them. */
function isBare(node: RootContent): boolean {
  if (node.type === "code" || node.type === "blockquote" || node.type === "table" || node.type === "thematicBreak" || node.type === "html") return true;
  return node.type === "paragraph" && (loneChild(node)?.type === "image" || linkCard(node) != null);
}

/** Texts: every top-level block (a paragraph, a whole list) becomes its own bubble. Splitting the
    tree rather than the raw text keeps a list or a fenced block whole across its blank lines.
    `shown` holds back every bubble from that one on, still drawn but hidden, so a reply can be let
    out one bubble at a time; left out, every bubble shows. */
export function remarkBubbles({ shown = Infinity }: { shown?: number } = {}) {
  return (tree: Root) => {
    let first = true;
    let index = 0;
    tree.children = tree.children.map((child) => {
      // link definitions render nothing: wrapped, they would leave an empty bubble behind
      if (child.type === "definition" || child.type === "footnoteDefinition") return child;
      const bare = isBare(child);
      const className = [CHAT_BUBBLE_CLASS, bare ? "is-bare" : first ? "is-first" : "", index++ >= shown ? "is-held" : ""].filter(Boolean);
      if (!bare) first = false;
      return { type: "chatBubble", data: { hName: "div", hProperties: { className } }, children: [child] } as unknown as RootContent;
    });
  };
}
