import { type JsonLdGraph, serializeJsonLd } from "@/lib/json-ld";

/** Structured data in a script tag, built on the server from site data. */
export function JsonLd({ data }: { data: JsonLdGraph }) {
  return (
    <script
      // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD built from the site's own data, escaped by serializeJsonLd
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
      type="application/ld+json"
    />
  );
}
