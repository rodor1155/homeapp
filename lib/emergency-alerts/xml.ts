/*
 * Minimal, dependency-free XML text extraction for the two XML feeds the
 * dashboard reads (Met Office RSS 2.0 and GOV.UK Atom). We only ever need to
 * pull plain text out of known, small official feeds, so a tolerant regex
 * walk beats shipping an XML parser. Never used for anything user-controlled.
 */

import { decodeHtmlEntities } from "@/lib/html-entities";

/** Remove CDATA wrappers (feeds occasionally wrap HTML in <![CDATA[ … ]]>). */
export function stripCdata(text: string): string {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, inner: string) => inner);
}

/** Collapse runs of whitespace to single spaces and trim. */
export function collapseWs(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** First <name>…</name> inside a block (namespace-agnostic, attributes allowed). */
export function extractTag(block: string, name: string): string | null {
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}\\s*>`, "i");
  const match = re.exec(block);
  if (!match) return null;
  return collapseWs(stripCdata(match[1] ?? ""));
}

/** Every <name>…</name> inside a block. */
export function extractAllTags(block: string, name: string): string[] {
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}\\s*>`, "gi");
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(block)) !== null) {
    out.push(collapseWs(stripCdata(match[1] ?? "")));
  }
  return out;
}

/**
 * A tag with a namespace prefix, e.g. `<dc:creator>`. Works when the name is
 * passed without the prefix (callers pass "creator" for `dc:creator`).
 */
export function extractPrefixedTag(block: string, localName: string): string | null {
  const re = new RegExp(`<[\\w-]+:${localName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/[\\w-]+:${localName}\\s*>`, "i");
  const match = re.exec(block);
  if (!match) return null;
  return collapseWs(stripCdata(match[1] ?? ""));
}

/** Split an XML document into <item>/<entry> blocks. */
export function splitBlocks(xml: string, blockName: string): string[] {
  const re = new RegExp(`<${blockName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${blockName}\\s*>`, "gi");
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    out.push(match[1] ?? "");
  }
  return out;
}

/** Plain text from an (X)HTML fragment — strip tags, decode entities. */
export function htmlToText(html: string): string {
  return collapseWs(decodeHtmlEntities(stripCdata(html).replace(/<[^>]+>/g, " ")));
}

/**
 * Extract an attribute value from a tag, including self-closing tags like
 * `<link href="…" />`. Returns null when the tag or attribute is absent.
 */
export function extractAttr(block: string, name: string, attr: string): string | null {
  const re = new RegExp(
    `<${name}(?:\\s[^>]*)?\\s${attr}=["']([^"']*)["']`,
    "i",
  );
  const match = re.exec(block);
  return match ? match[1] ?? null : null;
}
