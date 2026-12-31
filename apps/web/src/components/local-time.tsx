type Format = Intl.DateTimeFormatOptions;

const words = (date: Date, format: Format, timeZone?: string) =>
  Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString("en-GB", { ...format, timeZone });

/**
 * A moment in the visitor's time zone, which the server does not know. The
 * server writes it in UTC. The script runs while the page is read, before it
 * is painted, so the visitor only ever sees their own time.
 */
export function LocalTime({ format, iso }: { format: Format; iso: string }) {
  const onServer = typeof window === "undefined";
  const toLocal = `(function(){var t=document.currentScript.previousElementSibling;t.textContent=new Date(t.dateTime).toLocaleString("en-GB",${JSON.stringify(format)})})()`;
  return (
    <>
      <time dateTime={iso} suppressHydrationWarning>
        {words(new Date(iso), format, onServer ? "UTC" : undefined)}
      </time>
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: only code and a format from this site
        dangerouslySetInnerHTML={{ __html: toLocal }}
        suppressHydrationWarning
        // A script only runs from the server's page; in the browser React
        // already writes the visitor's time, and must not try to run it.
        type={onServer ? "text/javascript" : "text/plain"}
      />
    </>
  );
}
