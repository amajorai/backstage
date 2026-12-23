const DAY: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "long",
  year: "numeric",
};

/** The day of `iso`, such as "20 December 2026"; "" when it is not a date. */
export function releaseDay(iso: string | undefined, timeZone?: string): string {
  const date = new Date(iso ?? "");
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-GB", { ...DAY, timeZone });
}

// The server writes the day in UTC. This runs while the page is read, before
// it is painted, so the visitor only ever sees the day in their own zone.
const TO_LOCAL_DAY = `(function(){var t=document.currentScript.previousElementSibling;t.textContent=new Date(t.dateTime).toLocaleDateString("en-GB",${JSON.stringify(DAY)})})()`;

/** The day a release came out, in the visitor's time zone. */
export function ReleaseDay({ iso }: { iso: string }) {
  const onServer = typeof window === "undefined";
  return (
    <>
      <time dateTime={iso} suppressHydrationWarning>
        {releaseDay(iso, onServer ? "UTC" : undefined)}
      </time>
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant from this file
        dangerouslySetInnerHTML={{ __html: TO_LOCAL_DAY }}
        suppressHydrationWarning
        // A script only runs from the server's page; in the browser React
        // already writes the visitor's day, and must not try to run it.
        type={onServer ? "text/javascript" : "text/plain"}
      />
    </>
  );
}
