import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StickyNoteApp } from "./StickyNoteApp";

describe("StickyNoteApp opacity adjustment", () => {
  it("reads initial opacity from URL and updates note opacity from the more menu", () => {
    window.history.replaceState({}, "", "/?window=note&id=test-note&draft=1&kind=checklist&opacity=0.80");

    const { container } = render(<StickyNoteApp />);
    const noteRoot = container.querySelector('[data-color="yellow"]') as HTMLElement;
    expect(noteRoot).toBeInTheDocument();
    expect(noteRoot.style.opacity).toBe("0.8");

    fireEvent.click(screen.getByRole("button", { name: "更多操作" }));

    const slider = screen.getByLabelText("调整便签窗口透明度") as HTMLInputElement;
    expect(slider.value).toBe("80");

    fireEvent.change(slider, { target: { value: "55" } });
    expect(noteRoot.style.opacity).toBe("0.55");
    expect(screen.getByText("55%")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "60%" }));
    expect(noteRoot.style.opacity).toBe("0.6");
    expect(slider.value).toBe("60");
  });
});
