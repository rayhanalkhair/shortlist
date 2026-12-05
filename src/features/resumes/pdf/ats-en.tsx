import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { period, SECTION_TITLES } from "../format";
import type { ResumeDoc } from "../schema";
import { winAnsi } from "./win-ansi";

// Never split words across lines: applicant tracking systems read the text back.
Font.registerHyphenationCallback((word) => [word]);

/** One column, real text, built-in fonts: what applicant tracking systems read best. */
const styles = StyleSheet.create({
  page: {
    paddingVertical: 42,
    paddingHorizontal: 48,
    fontFamily: "Helvetica",
    fontSize: 10,
    lineHeight: 1.4,
    color: "#111111",
  },
  name: { fontFamily: "Helvetica-Bold", fontSize: 20, lineHeight: 1.2 },
  heading: {
    fontFamily: "Helvetica-Bold",
    fontSize: 11,
    marginTop: 12,
    marginBottom: 4,
    borderBottomWidth: 0.75,
    borderBottomColor: "#999999",
  },
  item: { marginBottom: 6 },
  title: { fontFamily: "Helvetica-Bold" },
  meta: { color: "#444444" },
  bullet: { flexDirection: "row", marginTop: 1 },
  dot: { width: 10 },
  bulletText: { flex: 1 },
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

const t = winAnsi;
const join = (parts: (string | null)[], by = " | ") => t(parts.filter(Boolean).join(by));

function AtsEn({ doc, draft }: { doc: ResumeDoc; draft: boolean }) {
  const { header } = doc;
  const contact = join([header.email, header.phone, header.location]);
  const links = join(header.links.map((l) => `${l.label}: ${l.url}`));
  return (
    <Document title={t(`${header.fullName} resume`)} author={t(header.fullName)} language="en">
      <Page size="A4" style={styles.page}>
        {draft ? (
          <Text style={styles.watermark} fixed>
            DRAFT
          </Text>
        ) : null}
        <Text style={styles.name}>{t(header.fullName)}</Text>
        {header.headline ? <Text>{t(header.headline)}</Text> : null}
        {contact ? <Text style={styles.meta}>{contact}</Text> : null}
        {links ? <Text style={styles.meta}>{links}</Text> : null}

        {doc.summary ? (
          <View>
            <Text style={styles.heading}>Summary</Text>
            <Text>{t(doc.summary)}</Text>
          </View>
        ) : null}

        {doc.sections.map((section) => (
          <View key={section.kind}>
            <Text style={styles.heading} minPresenceAhead={40}>
              {SECTION_TITLES[section.kind]}
            </Text>
            {section.items.map((item) => (
              <View key={item.sourceItemId} style={styles.item}>
                {/* The title never sits alone at a page foot, away from its dates and bullets. */}
                <View minPresenceAhead={45} wrap={false}>
                  <Text style={styles.title}>{join([item.title, item.org], ", ")}</Text>
                  <Text style={styles.meta}>{join([period(item), item.location])}</Text>
                </View>
                {item.bullets.map((bullet, i) => (
                  <View key={i} style={styles.bullet} wrap={false}>
                    <Text style={styles.dot}>•</Text>
                    <Text style={styles.bulletText}>{t(bullet.text)}</Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        ))}

        {doc.skills.length > 0 ? (
          <View>
            <Text style={styles.heading}>Skills</Text>
            <Text>{t(doc.skills.join(", "))}</Text>
          </View>
        ) : null}
      </Page>
    </Document>
  );
}

/** The PDF is drawn from the stored content every time and never kept (D6). */
export function renderResumePdf(doc: ResumeDoc, draft: boolean): Promise<Buffer> {
  return renderToBuffer(<AtsEn doc={doc} draft={draft} />);
}

/** A plain-ASCII download name, safe inside a header. */
export function pdfFileName(doc: ResumeDoc, version: number): string {
  const name = winAnsi(doc.header.fullName)
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `resume-${name ? `${name}-` : ""}v${String(version)}.pdf`;
}
