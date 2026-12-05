import { Font, StyleSheet, Text } from "@react-pdf/renderer";
import { winAnsi } from "./win-ansi";

/** The setup both PDFs share: built-in fonts, one page style, the draft watermark. */

// Never split words across lines: applicant tracking systems read the text back.
Font.registerHyphenationCallback((word) => [word]);

export const base = StyleSheet.create({
  page: {
    paddingVertical: 42,
    paddingHorizontal: 48,
    fontFamily: "Helvetica",
    fontSize: 10,
    lineHeight: 1.4,
    color: "#111111",
  },
  name: { fontFamily: "Helvetica-Bold", fontSize: 20, lineHeight: 1.2 },
  meta: { color: "#444444" },
  watermark: {
    position: "absolute",
    top: 360,
    left: 90,
    fontFamily: "Helvetica-Bold",
    fontSize: 120,
    color: "#000000",
    opacity: 0.08,
    transform: "rotate(-35deg)",
  },
});

export const t = winAnsi;
export const join = (parts: (string | null)[], by = " | ") => t(parts.filter(Boolean).join(by));

/** On every page of anything not yet frozen. */
export function DraftWatermark() {
  return (
    <Text style={base.watermark} fixed>
      DRAFT
    </Text>
  );
}

/** A plain-ASCII download name, safe inside a header. */
export function downloadName(kind: string, fullName: string, version: number): string {
  const name = winAnsi(fullName)
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${kind}-${name ? `${name}-` : ""}v${String(version)}.pdf`;
}
