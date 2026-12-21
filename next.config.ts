import type { NextConfig } from 'next';
import posts from './content/posts.json' with { type: 'json' };
import { redirectPlan } from './scripts/lib/redirect-plan.mjs';

// Redirects that keep old WordPress URLs working after the move to Vercel.
async function redirects() {
  const list = [
    // Old post slugs WordPress auto-redirected (_wp_old_slug).
    ...posts.flatMap((p) => p.oldSlugs.map((old) => ({ source: `/${old}/`, destination: p.path, permanent: true }))),
    // URLs linked from post content that never existed as pages.
    { source: '/contact-us/', destination: '/contact/', permanent: true },
    { source: '/office-clearance-dubai/', destination: '/services/commercial-waste-management/', permanent: true },
    // WordPress pagination page 1 aliases.
    { source: '/blog/page/1/', destination: '/blog/', permanent: true },
    // Legacy /blogs/ listing duplicated /blog/ (/blogs/ itself is in content/redirects.json).
    { source: '/blogs/page/1/', destination: '/blog/', permanent: true },
    { source: '/blogs/page/:n/', destination: '/blog/page/:n/', permanent: true },
    // Legacy WordPress category archives (GSC: /category/junk-removal-in-dubai/ crawled, not indexed).
    { source: '/category/:slug/', destination: '/blog/', permanent: true },
    { source: '/category/:slug/page/:n/', destination: '/blog/', permanent: true },
    // WordPress RSS aliases.
    { source: '/rss/', destination: '/feed/', permanent: true },
    { source: '/blog/feed/', destination: '/feed/', permanent: true },
    // All in One SEO sitemap index/sub-sitemaps -> single Next.js sitemap.
    ...['sitemap_index.xml', 'post-sitemap.xml', 'page-sitemap.xml', 'category-sitemap.xml', 'post_tag-sitemap.xml', 'sitemap.rss'].map((f) => ({ source: '/' + f, destination: '/sitemap.xml', permanent: true })),
  ];
  // Content consolidation: merged legacy posts (content/redirects.json + article "redirectFrom").
  list.push(...redirectPlan().redirects.map((r) => ({ ...r, permanent: true })));
  // Collapse chains (A -> B -> C becomes A -> C) so every old URL reaches its final page in one hop,
  // e.g. a WordPress old slug pointing at a post that was later merged into a service page.
  const next = new Map(list.map((r) => [r.source, r.destination]));
  for (const r of list) {
    const seen = new Set([r.source]);
    while (next.has(r.destination) && !seen.has(r.destination)) {
      seen.add(r.destination);
      r.destination = next.get(r.destination)!;
    }
  }
  // Plain permalinks (?p=ID / ?page_id=ID) are handled in proxy.ts.
  return list;
}

const nextConfig: NextConfig = {
  // WordPress URLs all end with a slash; keep them identical.
  trailingSlash: true,
  poweredByHeader: false,
  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [640, 828, 1080, 1280, 1600, 1920],
    minimumCacheTTL: 60 * 60 * 24 * 30,
  },
  redirects,
  async headers() {
    return [
      {
        source: '/wp-content/uploads/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        ],
      },
    ];
  },
};

export default nextConfig;
