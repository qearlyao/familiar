import { setMessageLook, MESSAGE_STYLES, type BubbleTint, type MessageLook } from "@/lib/messageLook";
import type { Message } from "../../types";
import { MessageRows } from "../MessageList";
import { Card, EnumToggle, Row, Rows } from "./inputs";

const STYLE_OPTIONS = MESSAGE_STYLES.map((style) => ({ value: style, label: style }));

const TINTS: { value: BubbleTint; color: string }[] = [
  { value: "paper", color: "#efe9df" },
  { value: "oat", color: "#e7e0d5" },
];
const TINT_OPTIONS = TINTS.map(({ value, color }) => ({
  value,
  label: (
    <>
      <i className="look-swatch" style={{ background: color }} />
      {value}
    </>
  ),
}));

function sample(personaName: string): Message[] {
  const turn = (id: string, role: Message["role"], who: string, text: string): Message => ({
    id,
    role,
    who,
    ts: 0,
    steps: [{ kind: "text", id: `${id}-text`, text, complete: true }],
  });
  return [
    turn("look-you", "user", "you", "back from the market, the plums were finally in"),
    turn("look-them", "assistant", personaName, "Finally!\n\nSave me one of the dark ones."),
  ];
}

/** How the talk sits on the page. Kept by this device alone, so the phone and the desk can differ. */
export function AppearanceSection({ look, personaName }: { look: MessageLook; personaName: string }) {
  return (
    <>
      <Card title="messages" hint="how the conversation sits on the page. only this device remembers it, so your phone and your desk can each have their own.">
        <Rows>
          <Row label="style" help="letters reads like a page; texts breaks every paragraph into its own bubble">
            <EnumToggle value={look.style} options={STYLE_OPTIONS} ariaPrefix="message style" disabled={false} onChange={(style) => setMessageLook({ style })} />
          </Row>
          <Row label="their bubbles" help="the color behind their side, in texts">
            <EnumToggle value={look.tint} options={TINT_OPTIONS} ariaPrefix="their bubble color" disabled={look.style !== "texts"} onChange={(tint) => setMessageLook({ tint })} />
          </Row>
        </Rows>
      </Card>
      <Card title="preview" hint="a few lines in the style you've picked.">
        <div className="look-preview" aria-hidden="true" inert>
          <MessageRows messages={sample(personaName)} personaName={personaName} look={look} />
        </div>
      </Card>
    </>
  );
}
