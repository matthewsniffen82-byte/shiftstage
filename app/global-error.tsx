"use client";

import "../public/dancr-typography.v1.css";
import { PageError } from "./components/PageError";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en" style={{ colorScheme: "only dark", backgroundColor: "#000000", color: "#f5f3f7" }}>
      <head>
        <title>Page unavailable · mydancr</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="color-scheme" content="dark" />
      </head>
      <body style={{ margin: 0, background: "#000000" }}>
        <PageError reset={reset} />
      </body>
    </html>
  );
}
