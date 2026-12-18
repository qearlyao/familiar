import { useContext, useState } from "react";
import { ChatMarkdown } from "@/components/ChatMarkdown";
import { renderInlineText } from "@/lib/renderInlineText";
import { TextsMode } from "@/lib/messageLook";
import {
  hasSilentMarker,
  stripStreamingTail,
  withoutSilentMarker,
} from "@/lib/silentMarker";
import type { TextStep as TextStepData } from "../../types";

export function TextStep({
  step,
  silent,
  writing,
}: {
  step: TextStepData;
  silent?: boolean;
  /** words still arriving here: the newest step of a reply that hasn't finished */
  writing: boolean;
}) {
  const texts = useContext(TextsMode);
  // only a reply that arrives while you watch is let out bubble by bubble; history shows whole
  const [paced] = useState(writing);
  const isSilent = silent === true || hasSilentMarker(step.text);
  const text = isSilent
    ? withoutSilentMarker(writing ? stripStreamingTail(step.text) : step.text)
    : step.text;
  return (
    <div className="flex w-full flex-col">
      {isSilent ? (
        // quiet words stay off the bubbles, in italics, even in texts
        <div className="font-serif italic text-sm leading-relaxed text-muted-foreground/70">
          {renderInlineText(text, { trailingCursor: writing })}
        </div>
      ) : texts ? (
        <ChatMarkdown text={text} streaming={writing} bubbles paced={paced} />
      ) : (
        renderInlineText(text, { trailingCursor: writing })
      )}
    </div>
  );
}
