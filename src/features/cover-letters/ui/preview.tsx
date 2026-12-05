import type { CoverLetterDoc } from "../schema";

/** The letter as the PDF will read. It is English, whatever the interface language is. */
export function LetterPreview({ doc }: { doc: CoverLetterDoc }) {
  const { header } = doc;
  return (
    <article
      lang="en"
      className="bg-background flex min-w-0 flex-col gap-3 rounded-xl border p-5 text-[13px] break-words sm:p-7"
    >
      <div>
        <h2 className="text-xl font-semibold tracking-tight">{header.fullName}</h2>
        <p className="text-muted-foreground">
          {[header.email, header.phone, header.location].filter(Boolean).join(" · ")}
        </p>
        {header.links.length > 0 ? (
          <p className="text-muted-foreground">
            {header.links.map((l) => `${l.label}: ${l.url}`).join(" · ")}
          </p>
        ) : null}
      </div>
      <p>{doc.greeting}</p>
      {doc.paragraphs.map((paragraph, i) => (
        <p key={i}>{paragraph.text}</p>
      ))}
      <div>
        <p>{doc.closing}</p>
        <p>{header.fullName}</p>
      </div>
    </article>
  );
}
