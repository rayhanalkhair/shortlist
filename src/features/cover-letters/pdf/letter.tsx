import { Document, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { base, downloadName, DraftWatermark, join, t } from "@/features/resumes/pdf/shared";
import type { CoverLetterDoc } from "../schema";

const styles = StyleSheet.create({
  greeting: { marginTop: 24 },
  paragraph: { marginTop: 10 },
  closing: { marginTop: 14 },
});

function Letter({ doc, draft }: { doc: CoverLetterDoc; draft: boolean }) {
  const { header } = doc;
  const contact = join([header.email, header.phone, header.location]);
  const links = join(header.links.map((l) => `${l.label}: ${l.url}`));
  return (
    <Document
      title={t(`${header.fullName} cover letter`)}
      author={t(header.fullName)}
      language="en"
    >
      <Page size="A4" style={base.page}>
        {draft ? <DraftWatermark /> : null}
        <Text style={base.name}>{t(header.fullName)}</Text>
        {contact ? <Text style={base.meta}>{contact}</Text> : null}
        {links ? <Text style={base.meta}>{links}</Text> : null}
        <Text style={styles.greeting}>{t(doc.greeting)}</Text>
        {doc.paragraphs.map((paragraph, i) => (
          <Text key={i} style={styles.paragraph}>
            {t(paragraph.text)}
          </Text>
        ))}
        {/* The closing never sits on a page apart from the name under it. */}
        <View style={styles.closing} wrap={false}>
          <Text>{t(doc.closing)}</Text>
          <Text>{t(header.fullName)}</Text>
        </View>
      </Page>
    </Document>
  );
}

/** Drawn from the stored content every time and never kept (D6). */
export function renderLetterPdf(doc: CoverLetterDoc, draft: boolean): Promise<Buffer> {
  return renderToBuffer(<Letter doc={doc} draft={draft} />);
}

export const letterFileName = (doc: CoverLetterDoc, version: number): string =>
  downloadName("cover-letter", doc.header.fullName, version);
