import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TextNoteEditor } from "./TextNoteEditor";

describe("TextNoteEditor (PRD F01)", () => {
  it("blocks pure image paste, preserves existing text, and shows notice", () => {
    const onChange = vi.fn();
    render(
      <TextNoteEditor
        body="已有正文"
        isDraft={false}
        onChange={onChange}
        onBlur={vi.fn()}
      />,
    );

    const textarea = screen.getByLabelText("文本便签正文") as HTMLTextAreaElement;
    const pasteEvent = fireEvent.paste(textarea, {
      clipboardData: {
        getData: () => "",
        items: [{ type: "image/png" }],
      },
    });

    expect(pasteEvent).toBe(false); // preventDefault() was called
    expect(textarea.value).toBe("已有正文");
    expect(screen.getByText("暂仅支持文本")).toBeInTheDocument();
  });
});
