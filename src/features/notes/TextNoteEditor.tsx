import { useEffect, useRef, useState, type ClipboardEvent } from "react";

interface TextNoteEditorProps {
  body: string;
  isDraft: boolean;
  onChange: (body: string) => void;
  onBlur: () => void;
}

export function TextNoteEditor({
  body,
  isDraft,
  onChange,
  onBlur,
}: TextNoteEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isComposingRef = useRef(false);
  const [imageNotice, setImageNotice] = useState(false);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isDraft) {
      window.setTimeout(() => textareaRef.current?.focus(), 40);
    }
  }, [isDraft]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const dt = e.clipboardData;
    const plainText = dt.getData("text/plain");
    const hasImage = Array.from(dt.items || []).some((item) =>
      item.type.startsWith("image/"),
    );

    // PRD 4.3 & UI Spec 5.4B: image-only paste shows toast and preserves existing text
    if (hasImage && !plainText) {
      e.preventDefault();
      setImageNotice(true);
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      noticeTimerRef.current = window.setTimeout(() => {
        setImageNotice(false);
      }, 2500);
    }
  };

  return (
    <div className="relative flex flex-1 flex-col p-3">
      <div
        style={{ boxShadow: "var(--note-card-shadow)" }}
        className="flex flex-1 flex-col overflow-hidden rounded-[12px] border border-[var(--note-card-border)] bg-[var(--note-card-bg)] transition focus-within:border-[var(--accent-primary)]/45 focus-within:bg-[var(--note-card-hover)]"
      >
        <textarea
          ref={textareaRef}
          value={body}
          placeholder="随手记点什么..."
          aria-label="文本便签正文"
          onCompositionStart={() => {
            isComposingRef.current = true;
          }}
          onCompositionEnd={(e) => {
            isComposingRef.current = false;
            onChange(e.currentTarget.value);
          }}
          onChange={(e) => {
            onChange(e.target.value);
          }}
          onBlur={() => {
            if (!isComposingRef.current) {
              onBlur();
            }
          }}
          onPaste={handlePaste}
          className="inline-input thin-scrollbar h-full w-full flex-1 resize-none bg-transparent px-4 py-3 text-[15.5px] leading-[25px] text-[var(--note-text)] placeholder:text-[var(--note-text-muted)]/75"
        />
      </div>

      {imageNotice && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-[8px] bg-[var(--toast-bg)] px-3 py-1 text-[12px] text-[var(--toast-text)] shadow-md"
        >
          暂仅支持文本
        </div>
      )}
    </div>
  );
}
