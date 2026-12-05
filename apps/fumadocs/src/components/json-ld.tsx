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

const LESS_THAN = /</g;

/**
 * Structured data for search engines. `<` is escaped so page text cannot
 * close the script tag.
 */
export function JsonLd({ data }: { data: JsonLdData }) {
  const html = JSON.stringify(data).replace(LESS_THAN, "\\u003c");

  return (
    <script
      // biome-ignore lint/security/noDangerouslySetInnerHtml: server-built JSON-LD, escaped above
      dangerouslySetInnerHTML={{ __html: html }}
      type="application/ld+json"
    />
  );
}
