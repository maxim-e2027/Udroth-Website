/**
 * "Related" list shown at the end of every article, text and image page.
 *
 * Built automatically from:
 *   - [[wikilinks]] in the body (both directions: what this page links to,
 *     and what links to this page),
 *   - facet/tag wikilinks (place, era, culture, politics, religion, tags),
 *   - the related_* fields filled in by hand (listed first, and mirrored:
 *     if an image lists a text, the text lists the image too),
 *   - for texts/images: other texts/images sharing the most tags (max 6).
 * Only published pages are listed. A page never lists itself.
 */
import { getCollection, type CollectionEntry } from "astro:content";
import { parseWikilink, slugify } from "./wikilinks";

export type Kind = "article" | "text" | "image";
export interface RelatedLink {
  key: string;
  kind: Kind;
  title: string;
  href: string;
  label: string; // small grey note: category / subtype
}
export interface Related {
  articles: RelatedLink[];
  texts: RelatedLink[];
  images: RelatedLink[];
}

const CATEGORY_LABELS: Record<string, string> = {
  geography: "Geography",
  theology: "Theology",
  ethnography: "Ethnography",
  history: "History",
  themes: "Themes",
};

const FACETS = ["place", "era", "culture", "politics", "religion", "tags"] as const;
const SIMILAR_MAX = 6;
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : "");

interface Node {
  link: RelatedLink;
  manual: string[]; // raw related_* wikilinks
  tags: Set<string>; // article keys from facets/tags
  bodyLinks: string[]; // raw wikilink names in body/caption, in order
}

type AnyEntry = CollectionEntry<"articles"> | CollectionEntry<"texts"> | CollectionEntry<"images">;

let graph: { nodes: Map<string, Node>; lookup: Map<string, string> } | null = null;

const WL = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
function wikiNames(s: string | undefined): string[] {
  return [...String(s ?? "").matchAll(WL)].map((m) => m[1].trim());
}
const nameOf = (w: string) => (parseWikilink(w)?.name ?? w).trim();

async function build() {
  if (graph) return graph;
  const nodes = new Map<string, Node>();
  const lookup = new Map<string, string>(); // slug of title/id -> node key
  const addLookup = (name: string, key: string, override = false) => {
    const s = slugify(name);
    if (s && (override || !lookup.has(s))) lookup.set(s, key);
  };

  // Articles first so that article titles win name clashes
  for (const a of (await getCollection("articles")).filter((a) => a.data.publish)) {
    const key = `article:${slugify(a.data.title)}`;
    nodes.set(key, {
      link: {
        key, kind: "article", title: a.data.title,
        href: `/encyclopedia/${a.data.category}/${slugify(a.data.title)}`,
        label: CATEGORY_LABELS[a.data.category] ?? a.data.category,
      },
      manual: a.data.related_articles,
      tags: new Set(),
      bodyLinks: wikiNames(a.body),
    });
    addLookup(a.data.title, key, true);
  }
  for (const t of (await getCollection("texts")).filter((t) => t.data.publish)) {
    const key = `text:${t.id}`;
    nodes.set(key, {
      link: { key, kind: "text", title: t.data.title, href: `/texts/${t.id}`, label: cap(t.data.subtype) },
      manual: t.data.related_images,
      tags: new Set(),
      bodyLinks: wikiNames(t.body),
    });
    addLookup(t.id, key); addLookup(t.data.title, key);
  }
  for (const i of (await getCollection("images")).filter((i) => i.data.publish)) {
    const key = `image:${i.id}`;
    nodes.set(key, {
      link: { key, kind: "image", title: i.data.title, href: `/gallery/${i.id}`, label: cap(i.data.subtype) },
      manual: i.data.related_texts,
      tags: new Set(),
      bodyLinks: [...wikiNames(i.data.caption), ...wikiNames(i.body)],
    });
    addLookup(i.id, key); addLookup(i.data.title, key);
  }

  // Facet tags (texts/images), resolved to article keys
  const entries: AnyEntry[] = [
    ...(await getCollection("texts")),
    ...(await getCollection("images")),
  ];
  for (const e of entries) {
    const node = nodes.get(`${e.collection === "texts" ? "text" : "image"}:${e.id}`);
    if (!node) continue;
    for (const f of FACETS) {
      for (const w of ((e.data as any)[f] ?? []) as string[]) {
        const k = lookup.get(slugify(nameOf(w)));
        if (k?.startsWith("article:")) node.tags.add(k);
      }
    }
  }
  graph = { nodes, lookup };
  return graph;
}

/** Related pages for an entry, grouped by kind. */
export async function relatedFor(kind: Kind, entry: AnyEntry): Promise<Related> {
  const { nodes, lookup } = await build();
  const selfKey =
    kind === "article" ? `article:${slugify((entry.data as any).title)}` : `${kind}:${entry.id}`;
  const self = nodes.get(selfKey);
  const out: Related = { articles: [], texts: [], images: [] };
  if (!self) return out;

  const seen = new Set<string>([selfKey]);
  const push = (key: string | undefined) => {
    if (!key || seen.has(key)) return;
    const n = nodes.get(key);
    if (!n) return;
    seen.add(key);
    (n.link.kind === "article" ? out.articles : n.link.kind === "text" ? out.texts : out.images).push(n.link);
  };
  const resolve = (name: string) => lookup.get(slugify(name));
  const byTitle = (a: string, b: string) => nodes.get(a)!.link.title.localeCompare(nodes.get(b)!.link.title, "en");

  // 1. Hand-picked, in the order written
  for (const w of self.manual) push(resolve(nameOf(w)));
  // ...and pages that hand-picked this one
  const pickedUs = [...nodes.values()]
    .filter((n) => n.manual.some((w) => resolve(nameOf(w)) === selfKey))
    .map((n) => n.link.key);
  pickedUs.sort(byTitle).forEach(push);

  // 2. What this page links to in its text, in order
  for (const name of self.bodyLinks) push(resolve(name));

  // 3. Its tags (texts/images)
  [...self.tags].sort(byTitle).forEach(push);

  // 4. Pages that link to this one, or (for articles) are tagged with it
  const incoming = [...nodes.values()]
    .filter((n) => n.bodyLinks.some((name) => resolve(name) === selfKey) || n.tags.has(selfKey))
    .map((n) => n.link.key);
  incoming.sort(byTitle).forEach(push);

  // 5. Texts/images sharing the most tags with this text/image
  if (kind !== "article" && self.tags.size) {
    [...nodes.values()]
      .filter((n) => n.link.kind !== "article" && !seen.has(n.link.key))
      .map((n) => ({ key: n.link.key, score: [...n.tags].filter((t) => self.tags.has(t)).length }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || byTitle(a.key, b.key))
      .slice(0, SIMILAR_MAX)
      .forEach((x) => push(x.key));
  }
  return out;
}
