import type { JsonLdNode } from "@/lib/seo/structured-data";

/**
 * Escapes `<` and Unicode line separators inside serialized JSON-LD payloads
 * to eliminate inline `</script>` injection / XSS vectors.
 */
export function safeJsonLdString(data: JsonLdNode | JsonLdNode[]): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function JsonLd({
  id,
  data,
}: {
  id?: string;
  data: JsonLdNode | JsonLdNode[];
}) {
  return (
    <script
      id={id}
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeJsonLdString(data) }}
    />
  );
}

