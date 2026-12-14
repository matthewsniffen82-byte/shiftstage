"use client";

import Link from "next/link";

export default function LegalDocumentBack() {
  return (
    <Link
      className="legal-document-back"
      data-dancr-action="tertiary"
      href="/"
      replace
      onNavigate={(event) => {
        const { navigation } = window as Window & { navigation?: { canGoBack: boolean } };
        if (navigation?.canGoBack ?? window.history.length > 1) {
          event.preventDefault();
          window.history.back();
        } else if (window.history.length === 1) {
          // Signup and request forms keep their drafts in the original tab.
          event.preventDefault();
          window.close();
          window.setTimeout(() => {
            if (!window.closed) window.location.replace("/");
          }, 250);
        }
      }}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m12 5-7 7 7 7M5 12h14" />
      </svg>
      Back
    </Link>
  );
}
