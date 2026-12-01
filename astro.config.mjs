import { defineConfig } from "astro/config";
import remarkWikiLink from "remark-wiki-link";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://udroth.net", // production domain
  markdown: {
    syntaxHighlight: false,
    remarkPlugins: [
      [
        remarkWikiLink,
        {
          // Body wikilinks resolve via /wiki/[slug] which redirects to the
          // right page (article, text, image, or author) at build time.
          hrefTemplate: (permalink) => `/wiki/${permalink}`,
          // Same slug rules as src/lib/wikilinks.ts slugify(): tolerates stray
          // spaces, diacritics and punctuation in [[link names]].
          pageResolver: (name) => [
            name
              .normalize("NFKD")
              .replace(/[\u0300-\u036f]/g, "")
              .replace(/[^\p{L}\p{N}]+/gu, "-")
              .replace(/^-+|-+$/g, "")
              .toLowerCase(),
          ],
          aliasDivider: "|",
        },
      ],
    ],
  },
  integrations: [sitemap()],
  vite: {
    server: {
      watch: {
        ignored: ["**/.obsidian/**", "**/Raw/**", "**/node_modules/**"],
      },
    },
  },
});
