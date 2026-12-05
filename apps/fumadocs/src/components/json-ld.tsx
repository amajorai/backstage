type JsonLdValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | JsonLdData
  | JsonLdValue[];

export interface JsonLdData {
  [key: string]: JsonLdValue;
}

/** Structured data for search engines, as a JSON-LD script tag. */
export function JsonLd({ data }: { data: JsonLdData }) {
  // "<" is escaped so page text can never close the script element early.
  const html = JSON.stringify(data).replace(/</g, "\\u003c");

  return (
    <script
      // biome-ignore lint/security/noDangerouslySetInnerHtml: trusted, server-built JSON-LD
      dangerouslySetInnerHTML={{ __html: html }}
      type="application/ld+json"
    />
  );
}
