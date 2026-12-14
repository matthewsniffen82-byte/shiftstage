import Link from "next/link";
import type { ReactNode } from "react";
import LegalDocumentBack from "./LegalDocumentBack";
import "./legal-document.css";

export type DocumentContent = {
  title: string;
  downloadHref: string;
  html: string;
  contents: { id: string; title: string }[];
};

export function LegalDocumentBody({ document, showDownload = true, standalone = false }: { document: DocumentContent; showDownload?: boolean; standalone?: boolean }) {
  return (
    <>
      {showDownload ? <p className="legal-download"><a href={document.downloadHref} download>Download original Word document</a></p> : null}
      <details className="legal-contents">
        <summary>On this page</summary>
        <nav aria-label={`${document.title} sections`}>
          {/* Section jumps should not make Back retrace the document. */}
          {document.contents.map((item) => standalone
            ? <Link key={item.id} href={`#${item.id}`} replace>{item.title}</Link>
            : <a key={item.id} href={`#${item.id}`}>{item.title}</a>)}
        </nav>
      </details>
      {/* Static, escaped HTML generated only from the checked-in legal documents. */}
      <div className="legal-document-content" dangerouslySetInnerHTML={{ __html: document.html }} />
    </>
  );
}

export default function LegalDocument({ document, children, showDownload = true }: { document: DocumentContent; children?: ReactNode; showDownload?: boolean }) {
  return (
    <main className="legal-document-shell">
      <nav className="legal-document-nav legal-document-toolbar" aria-label="Legal navigation">
        <LegalDocumentBack />
        <Link className="legal-document-brand" href="/" aria-label="MyDancr home">mydancr</Link>
        <Link href="/legal">Legal &amp; Privacy</Link>
      </nav>
      <header className="legal-document-header"><span>Legal</span><h1>{document.title}</h1></header>
      {children ? <aside className="legal-related">{children}</aside> : null}
      <article aria-label={document.title}><LegalDocumentBody document={document} showDownload={showDownload} standalone /></article>
    </main>
  );
}
