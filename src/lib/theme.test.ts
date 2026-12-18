import { describe, expect, it } from "vitest";
import { applyThemeToDocument, clampNoteOpacity } from "./theme";

describe("Theme System (UI Spec Section 2)", () => {
  it("applies light/dark theme and preset accent attributes", () => {
    applyThemeToDocument({
      themeMode: "dark",
      accentColor: "emerald",
      customAccentHex: "#6366F1",
      defaultNoteColor: "yellow",
      defaultNoteOpacity: 1,
    });

    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.documentElement.getAttribute("data-accent")).toBe("emerald");
  });

  it("computes WCAG-safe foreground text for custom bright vs dark accent colors", () => {
    // Bright yellow custom accent -> dark text (#18191f) for >= 4.5:1 contrast
    applyThemeToDocument({
      themeMode: "light",
      accentColor: "custom",
      customAccentHex: "#FDE047",
      defaultNoteColor: "yellow",
      defaultNoteOpacity: 0.85,
    });
    expect(document.documentElement.style.getPropertyValue("--accent-on-primary")).toBe("#18191f");

    // Deep indigo custom accent -> white text (#ffffff)
    applyThemeToDocument({
      themeMode: "light",
      accentColor: "custom",
      customAccentHex: "#4F46E5",
      defaultNoteColor: "yellow",
      defaultNoteOpacity: 0.85,
    });
    expect(document.documentElement.style.getPropertyValue("--accent-on-primary")).toBe("#ffffff");
  });

  it("clamps note opacity within [0.2, 1.0]", () => {
    expect(clampNoteOpacity(0.05)).toBe(0.2);
    expect(clampNoteOpacity(1.5)).toBe(1.0);
    expect(clampNoteOpacity(0.75)).toBe(0.75);
    expect(clampNoteOpacity(Number.NaN)).toBe(1.0);
  });
});
