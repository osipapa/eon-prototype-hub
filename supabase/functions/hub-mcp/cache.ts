// Prototype HTML kept in the worker's memory between requests, keyed by its
// SHA-256. A caller only gets an entry after the database has told them, under
// their own token, that a prototype they can read has that checksum now, so
// the cache is as current as the database's checksum and never crosses teams.
export const HTML_CACHE_CHARS = 16_000_000;
const MAX_SLUGS = 500;

export function createHtmlCache(maxChars = HTML_CACHE_CHARS) {
  const bySha = new Map<string, string>(); // oldest first
  const slugs = new Set<string>();
  let chars = 0;

  return {
    // Whether asking for the checksum first is likely to save the download.
    seen: (slug: string) => slugs.has(slug),

    get(sha: string): string | undefined {
      const html = bySha.get(sha);
      if (html === undefined) return undefined;
      bySha.delete(sha);
      bySha.set(sha, html);
      return html;
    },

    set(slug: string, sha: string, html: string) {
      if (html.length > maxChars) return;
      if (slugs.size >= MAX_SLUGS) slugs.clear();
      slugs.add(slug);
      const previous = bySha.get(sha);
      if (previous !== undefined) {
        chars -= previous.length;
        bySha.delete(sha);
      }
      bySha.set(sha, html);
      chars += html.length;
      for (const [oldest, text] of bySha) {
        if (chars <= maxChars) break;
        bySha.delete(oldest);
        chars -= text.length;
      }
    },
  };
}

export type HtmlCache = ReturnType<typeof createHtmlCache>;
