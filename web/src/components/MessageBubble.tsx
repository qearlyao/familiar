import { memo, useContext, useState } from "react";
import type { Attachment, Message } from "../types";
import { cn } from "@/lib/utils";
import { renderInlineText } from "@/lib/renderInlineText";
import { AudioPlayer } from "./AudioPlayer";
import { FileAttachmentCard } from "./FilePreview";
import { MediaPreview, type PreviewMedia } from "./MediaPreview";
import { ReactionBadge, ReactToReply } from "./Reactions";
import { TurnView } from "./TurnView";
import { ErrorNotice } from "./steps/ErrorNotice";
import { withoutSilentMarker } from "@/lib/silentMarker";
import { copyToClipboard } from "@/lib/clipboard";
import { TextsMode } from "@/lib/messageLook";
import { IconAgain, IconBell, IconCheck, IconChevronDown, IconChevronUp, IconClock, IconCopy, IconEdit, IconFern, IconKeep, IconMic, IconX } from "./organicIcons";

type ImageAttachment = Attachment & { url: string };

function isImage(attachment: Attachment): attachment is ImageAttachment {
  return Boolean(attachment.url) && (attachment.kind === "image" || attachment.mimeType?.startsWith("image/") === true);
}

function isMedia(attachment: Attachment): boolean {
  return isImage(attachment) || attachment.mimeType?.startsWith("video/") === true;
}

// Voice transcripts are already gated by the "transcribed" pill, so only other derived text folds.
function DerivedText({ derived, foldable }: { derived: NonNullable<Attachment["derivedText"]>; foldable: boolean }) {
  const [open, setOpen] = useState(!foldable);
  return (
    <div className="chat-attachment-context" data-open={open || undefined}>
      <div className="chat-attachment-context-head">
        {derived.label ? <small>{derived.label}</small> : null}
        {foldable ? (
          <button type="button" aria-expanded={open} aria-label={open ? "collapse" : "expand"} onClick={() => setOpen((was) => !was)}>
            {open ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />}
          </button>
        ) : null}
      </div>
      <span>{derived.text}</span>
    </div>
  );
}

function VoiceAttachment({ src, name, spoken }: { src: string; name?: string; spoken?: string }) {
  const [showWords, setShowWords] = useState(false);
  return (
    <>
      <AudioPlayer src={src} name={name} />
      {spoken && (
        <>
          <button type="button" className="chat-words-toggle" aria-expanded={showWords} onClick={() => setShowWords((open) => !open)}>
            {showWords ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />}
            <span>{showWords ? "hide the words" : "read the words"}</span>
          </button>
          {showWords && <p className="chat-spoken-words">{spoken}</p>}
        </>
      )}
    </>
  );
}

function AttachmentItem({ attachment, media }: { attachment: Attachment; media: PreviewMedia[] }) {
  if (!attachment.url) return null;
  if (isImage(attachment)) {
    return <MediaPreview src={attachment.url} alt={attachment.name} items={media} className="chat-media-frame" imageClassName="w-full rounded-[16px] object-cover" />;
  }
  if (attachment.mimeType?.startsWith("video/")) {
    return <MediaPreview src={attachment.url} alt={attachment.name} kind="video" items={media} className="chat-media-frame" />;
  }
  if (attachment.mimeType?.startsWith("audio/")) {
    return (
      <VoiceAttachment
        src={attachment.url}
        name={attachment.name}
        spoken={attachment.derivedText?.label === "spoken" ? attachment.derivedText.text : undefined}
      />
    );
  }
  return <FileAttachmentCard attachment={attachment} url={attachment.url} />;
}

function Attachments({ attachments }: { attachments: Attachment[] }) {
  const media: PreviewMedia[] = attachments.flatMap((item) => item.url && isMedia(item) ? [{ src: item.url, name: item.name, kind: isImage(item) ? "image" : "video" }] : []);
  const images = attachments.filter(isImage);
  const album = images.length >= 2;
  return (
    <>
      {album && (
        <div className="chat-image-album">
          {images.map((image) => (
            <div key={image.id}>
              <MediaPreview src={image.url} alt={image.name} items={media} className="block h-full w-full" imageClassName="h-full w-full max-h-none object-cover rounded-none" />
            </div>
          ))}
        </div>
      )}
      {attachments.map((attachment) =>
        album && isImage(attachment) ? null : <AttachmentItem key={attachment.id} attachment={attachment} media={media} />,
      )}
    </>
  );
}

function messageText(message: Message): string {
  return message.steps.map((step) => (step.kind === "text" ? step.text : "")).join("");
}

function UserTurn({ message }: { message: Message }) {
  const texts = useContext(TextsMode);
  const [showTranscript, setShowTranscript] = useState(false);
  const text = messageText(message);
  const attachments = message.attachments ?? [];
  const hasMedia = attachments.some((a) => a.url && isMedia(a));
  const derived = attachments.filter((a) => a.derivedText);
  const transcripts = derived.filter((a) => a.mimeType?.startsWith("audio/") && a.derivedText?.label !== "spoken");
  const transcribed = transcripts.length > 0 && (
    <button
      type="button"
      className="chat-transcribed"
      aria-expanded={showTranscript}
      onClick={() => setShowTranscript((open) => !open)}
    >
      <IconMic size={12} /> <span>transcribed</span>
    </button>
  );
  // texts: photos and video sit bare like the words' neighbours; a voice note or a file keeps its bubble
  const bareMedia = attachments.every((a) => !a.url || isMedia(a));
  return (
    <div className="chat-user-turn">
      <span className="sr-only">{message.who}</span>
      {texts ? (
        <>
          {attachments.length > 0 && (
            <div className={bareMedia ? "chat-user-media" : "chat-user-bubble has-media"}>
              <Attachments attachments={attachments} />
              {transcribed}
            </div>
          )}
          {text && renderInlineText(text, { align: "end", bubbles: true })}
        </>
      ) : (
        <div className={cn("chat-user-bubble", hasMedia && "has-media")}>
          <Attachments attachments={attachments} />
          {transcribed}
          {text && renderInlineText(text, { align: "end" })}
        </div>
      )}
      {derived
        .filter((a) => showTranscript || !transcripts.includes(a))
        .map((a) => (
          <DerivedText key={`${a.id}-derived`} derived={a.derivedText!} foldable={!transcripts.includes(a)} />
        ))}
      <ReactionBadge emoji={message.reaction} side="yours" />
    </div>
  );
}

function EditForm({ initialText, onSave, onCancel, saving }: { initialText: string; onSave?: (text: string) => Promise<void>; onCancel: () => void; saving: boolean }) {
  const [text, setText] = useState(initialText);
  return (
    <div className="chat-assistant-turn chat-edit">
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={Math.max(3, Math.min(12, text.split("\n").length))} autoFocus />
      <div className="chat-message-actions">
        <button type="button" className="chat-action" disabled={saving || !text.trim()} onClick={() => void onSave?.(text).then(onCancel, () => undefined)}>
          <IconCheck /> {saving ? "saving…" : "keep"}
        </button>
        <button type="button" className="chat-action" disabled={saving} onClick={onCancel}>
          <IconX /> never mind
        </button>
      </div>
    </div>
  );
}

function SystemRow({ message, text, live }: { message: Message; text: string; live?: boolean }) {
  switch (message.notice) {
    case "heartbeat":
    case "cron":
    case "wake": {
      const Icon = { heartbeat: IconFern, cron: IconClock, wake: IconBell }[message.notice];
      return (
        <div className={live ? "chat-notice-pill is-live" : "chat-notice-pill"}>
          <Icon size={12} />
          {message.notice === "heartbeat" ? "heartbeat" : `${message.notice} · ${text}`}
        </div>
      );
    }
    case "reset":
      return <div className="chat-page-break">a fresh page</div>;
    case "error":
      return <ErrorNotice label="something slipped" text={text} />;
    default:
      return text ? <p className="chat-system">{text}</p> : null;
  }
}

export const MessageBubble = memo(function MessageBubble({
  message,
  onRetry,
  onDelete,
  onEdit,
  onKeep,
  onReact,
  pendingLatestAssistantAction,
  live,
}: {
  message: Message;
  onRetry?: () => void;
  onDelete?: () => void;
  onEdit?: (text: string) => Promise<void>;
  onKeep?: () => void;
  /** your reaction on any finished reply, not only the latest; an empty emoji takes it back */
  onReact?: (messageId: string, emoji: string) => void;
  pendingLatestAssistantAction?: "retry" | "delete" | "edit";
  /** a heartbeat, cron or wake pill still breathes while he's waking */
  live?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const pending = pendingLatestAssistantAction != null;
  const text = messageText(message);
  const canEdit = !!onEdit && !!text.trim();

  if (message.role === "system") return <SystemRow message={message} text={text} live={live} />;
  if (message.role === "user") return <UserTurn message={message} />;
  if (editing) return <EditForm initialText={text} onSave={onEdit} onCancel={() => setEditing(false)} saving={pendingLatestAssistantAction === "edit"} />;

  const attachments = message.attachments ?? [];
  // marker-only silence: whatever steps ran sit above, the quiet note beneath.
  // silence with words left over, or with media it sent (a tts voice note), falls through.
  if (message.silent && !withoutSilentMarker(text) && attachments.length === 0 && !message.steps.some((s) => s.kind === "error")) {
    return (
      <>
        <TurnView message={message} />
        <div className="chat-silent">
          <span className="chat-speaker">{message.who}</span>
          <em>stayed quiet for a moment.</em>
        </div>
      </>
    );
  }

  // A turn that has only tool steps so far (tts/image_gen still running) gets no speaker block of its own.
  const hasBody = message.steps.some((step) => (step.kind === "text" && withoutSilentMarker(step.text)) || step.kind === "error");
  const showActions = (onRetry || onDelete || canEdit || onKeep) && (hasBody || attachments.length > 0);
  const copyText = withoutSilentMarker(text).trim();
  const copy = () =>
    void copyToClipboard(copyText).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    }, (error) => console.error("[message] copy failed", error));
  // a reaction answers words it said out loud, never a quiet turn's private ones
  const reactable = !!onReact && !message.silent && message.steps.some((step) => step.kind === "text" && withoutSilentMarker(step.text).trim());
  if (attachments.length === 0 && !showActions && !message.reaction && !reactable) return <TurnView message={message} />;
  return (
    <TurnView message={message}>
      <Attachments attachments={attachments} />
      {reactable ? (
        <ReactToReply emoji={message.reaction} copyText={copyText} onReact={(emoji) => onReact(message.id, emoji)} />
      ) : (
        <ReactionBadge emoji={message.reaction} side="theirs" />
      )}
      {showActions && (
        <div className="chat-message-actions">
          {pendingLatestAssistantAction === "retry" && (
            <span className="chat-retrying">
              retrying
              {[0, 1, 2].map((i) => (
                <i key={i} style={{ animationDelay: `${i * 140}ms` }} />
              ))}
            </span>
          )}
          {copyText && (
            <button type="button" className="chat-action icon-only" onClick={copy} title={copied ? "copied" : "copy the words"} aria-label={copied ? "copied" : "copy"}>
              {copied ? <IconCheck /> : <IconCopy />}
            </button>
          )}
          {onRetry && (
            <button type="button" className="chat-action icon-only" disabled={pending} onClick={onRetry} title="say it again" aria-label="again">
              <IconAgain />
            </button>
          )}
          {canEdit && (
            <button type="button" className="chat-action icon-only" disabled={pending} onClick={() => setEditing(true)} title="edit the latest reply" aria-label="edit">
              <IconEdit />
            </button>
          )}
          {onKeep && (
            <button type="button" className="chat-action icon-only" disabled={pending} onClick={onKeep} title="keep a stretch of this for the library" aria-label="keep">
              <IconKeep />
            </button>
          )}
          {onDelete && (
            <button type="button" className="chat-action icon-only" disabled={pending} onClick={onDelete} title="let it go" aria-label="let go">
              <IconX />
            </button>
          )}
        </div>
      )}
    </TurnView>
  );
});
