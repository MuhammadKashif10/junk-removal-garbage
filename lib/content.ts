import fs from 'node:fs';
import path from 'node:path';
import pagesData from '@/content/pages.json';
import postsData from '@/content/posts.json';
import siteData from '@/content/site.json';
import navData from '@/content/navigation.json';
import termsData from '@/content/terms.json';
import pageSeo from '@/content/page-seo.json';
import { loadArticles } from './articles';
import { classifyTopic } from './topics';
import { isPublished } from './publish';

export { dubaiToday, isPublished, normalizePublishDate } from './publish';
import { redirectPlan } from '../scripts/lib/redirect-plan.mjs';

export type ImageRef = { src: string; alt: string; width?: number; height?: number };
export type FaqItem = { q: string; a: string };

export type Block =
  | { type: 'hero'; eyebrow: string; title: string; text: string; image: ImageRef | null }
  | { type: 'heading'; eyebrow?: string; title: string; text?: string }
  | { type: 'text'; html: string }
  | { type: 'image'; image: ImageRef | null }
  | { type: 'card'; title: string; text: string; image: ImageRef | null; href?: string | null }
  | { type: 'feature'; icon: string; title: string; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'faq'; items: FaqItem[] }
  | { type: 'areas'; title: string; subtitle: string; columns: { title: string; items: string[] }[] }
  | { type: 'html'; html: string }
  | { type: 'map'; address: string }
  | { type: 'contactForm' }
  | { type: 'postsGrid' }
  | { type: 'omitted'; reason: string }
  | { type: 'button'; text: string; href: string | null }
  | { type: 'banner'; image: ImageRef | null };

export type Section = { blocks: Block[] };

type Seo = { title: string; description: string; ogTitle?: string; ogDescription?: string; keywords?: string[] };

export type Page = {
  id: string;
  type: 'page';
  path: string;
  slug: string;
  parentId: string;
  title: string;
  rawTitle: string;
  date: string;
  modified: string;
  seo: Seo;
  featuredImage: ImageRef | null;
  sections: Section[];
};

export type Term = { slug: string; name: string };

export type Post = {
  id: string;
  type: 'post';
  path: string;
  slug: string;
  title: string;
  date: string;
  modified: string;
  seo: Seo;
  featuredImage: ImageRef | null;
  categories: Term[];
  tags: Term[];
  excerpt: string;
  html: string;
  wordCount: number;
  /** Blog topic hub slug (see lib/topics.ts). */
  topic: string;
  /** Extra fields available on new Markdown articles. */
  source?: 'wordpress' | 'markdown';
  summary?: string[];
  faq?: FaqItem[];
  service?: string;
  areas?: string[];
  primaryKeyword?: string;
  author?: string;
  /** Markdown articles: publish date as written ("YYYY-MM-DD" or a timestamp); legacy posts use `date`. */
  publishAt?: string;
};

export type NavItem = { label: string; href: string; children: { label: string; href: string }[] };

const wpPages = pagesData as unknown as Page[];

// ---------------------------------------------------------------- area pages (10 legacy + new data-driven pages)
import areaListData from '@/content/area-list.json';
import areaPagesData from '@/content/area-pages.json';

export type AreaContent = {
  slug: string;
  seoTitle: string;
  description: string;
  eyebrow: string;
  tagline: string;
  intro: string;
  heading: string;
  paragraphs: string[];
  tips: string[];
  jobs: string[];
  faq: FaqItem[];
  imageAlt: string;
  imagePrompt?: string;
};
type AreaListItem = { slug: string; name: string; region: string; map: string; nearby: string[] };
const areaList = areaListData as unknown as { regions: { id: string; name: string }[]; legacyRegions: Record<string, string>; legacyNearby?: Record<string, string[]>; areas: AreaListItem[] };
const areaContent = areaPagesData as unknown as Record<string, AreaContent>;
export const areaRegions = areaList.regions;
const trimSlashes = (p: string) => p.replace(/^\/+|\/+$/g, '');

// Shared "why choose us" feature blocks (titles shown compactly on area pages).
const sharedFeatures = (wpPages.find((p) => p.path === '/dubai-marina/')?.sections.flatMap((s) => s.blocks) ?? []).filter((b) => b.type === 'feature');
const FALLBACK_AREA_IMAGE: ImageRef = { src: '/wp-content/uploads/2025/12/Gemini_Generated_Image_ip6gtkip6gtkip6g.webp', alt: '', width: 1344, height: 768 };

const newAreaPages: Page[] = areaList.areas
  .filter((a) => areaContent[a.slug])
  .map((a) => {
    const c = areaContent[a.slug];
    return {
      id: `area-${a.slug}`,
      type: 'page',
      path: `/${a.slug}/`,
      slug: a.slug,
      parentId: '0',
      title: `Junk Removal ${a.name}`,
      rawTitle: `Junk Removal ${a.name}`,
      date: '2026-10-09T00:00:00Z',
      modified: '2026-10-09T00:00:00Z',
      seo: { title: c.seoTitle, description: c.description },
      featuredImage: null,
      sections: [
        { blocks: [{ type: 'hero', eyebrow: c.eyebrow, title: c.tagline, text: c.intro, image: { ...FALLBACK_AREA_IMAGE, alt: c.imageAlt } }] },
        { blocks: sharedFeatures },
        { blocks: [{ type: 'map', address: a.map }] },
      ],
    } satisfies Page;
  });

export const pages: Page[] = [...wpPages, ...newAreaPages];
// Legacy posts that were merged (redirected) or replaced in place by a Markdown article drop out of the blog.
const plan = redirectPlan();
// Replaced posts stay in this list so the legacy post keeps its URL until a scheduled (future-dated)
// replacement article goes live; getPosts() drops them once the replacement is published.
const legacyCandidates = (postsData as unknown as Omit<Post, 'topic'>[])
  .filter((p) => !plan.removed.has(p.slug))
  .map((p) => ({ ...p, source: 'wordpress' as const, topic: classifyTopic(p.title).slug }));
const legacyPosts = legacyCandidates.filter((p) => !plan.replaced.has(p.slug));
const legacySlugs = new Set((postsData as unknown as Post[]).map((p) => p.slug));

const RESERVED = new Set([...pages.map((p) => p.path), ...legacyPosts.map((p) => p.path), '/blog/', '/blogs/', '/feed/', '/category/', '/tag/']);
const replacingSlugs = new Set<string>();
const markdownPosts: Post[] = loadArticles().map((a) => {
  const path = `/${a.slug}/`;
  if (RESERVED.has(path)) throw new Error(`content/articles/${a.file}: URL ${path} is already used by an existing page or post (to replace a legacy post at the same URL, add "replaces: true")`);
  if (a.replaces && !legacySlugs.has(a.slug)) throw new Error(`content/articles/${a.file}: "replaces: true" but no legacy post exists at /${a.slug}/`);
  if (a.replaces) replacingSlugs.add(a.slug);
  const plain = a.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return {
    id: `md-${a.slug}`,
    type: 'post',
    source: 'markdown',
    path,
    slug: a.slug,
    title: a.title,
    date: a.date,
    publishAt: a.publishAt,
    modified: a.updated ?? a.date,
    seo: { title: a.seoTitle ?? '', description: a.description },
    featuredImage: a.image ? { src: a.image, alt: a.imageAlt ?? a.title } : null,
    categories: [{ slug: 'junk-removal-in-dubai', name: 'Junk Removal in Dubai' }],
    tags: (a.tags ?? []).map((t) => ({ slug: t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), name: t })),
    excerpt: a.description || plain.slice(0, 200),
    html: a.html,
    wordCount: a.wordCount,
    topic: classifyTopic(a.title, a.topic).slug,
    summary: a.summary,
    faq: a.faq,
    service: a.service,
    areas: a.areas,
    primaryKeyword: a.primaryKeyword,
    author: a.author,
  } satisfies Post;
});

const byNewest = (a: Post, b: Post) => b.date.localeCompare(a.date);

/** Scheduled publishing (lib/publish.ts): is this post live at `now`? */
export const isPostPublished = (p: Post, now: Date = new Date()) => isPublished(p.publishAt ?? p.date, now);

/**
 * RAW list: every post in the build, including scheduled (future-dated) ones and legacy posts that a
 * scheduled replacement article will take over. Internal use only — never render this publicly.
 */
export const allPostsIncludingScheduled: Post[] = [...markdownPosts, ...legacyCandidates].sort(byNewest);

/**
 * Published posts, newest first. Evaluated per call (not at module load) so that ISR regenerations
 * pick up scheduled posts once their date arrives. All public pages must use this (or the helpers below).
 */
export function getPosts(now: Date = new Date()): Post[] {
  const md = markdownPosts.filter((p) => isPostPublished(p, now));
  const liveReplacements = new Set(md.filter((p) => replacingSlugs.has(p.slug)).map((p) => p.slug));
  const legacy = legacyCandidates.filter(
    (p) => (plan.replaced.has(p.slug) ? !liveReplacements.has(p.slug) : true) && !scheduledRedirectFor(p.slug, now) && isPostPublished(p, now),
  );
  return [...md, ...legacy].sort(byNewest);
}

/**
 * `redirectFrom` of a scheduled (future-dated) article: the legacy post keeps its URL until the article
 * goes live, then this returns the new destination and app/[slug] issues a permanent redirect.
 * (Redirects already live at build time are in next.config.ts instead.)
 */
export function scheduledRedirectFor(slug: string, now: Date = new Date()): string | undefined {
  const r = plan.scheduled.find((s) => s.source === `/${slug}/`);
  return r && isPublished(r.publishAt, now) ? r.destination : undefined;
}
export const site = {
  ...siteData,
  url: siteData.url.replace(/\/$/, ''),
};
export const navigation = navData as { primary: NavItem[]; footer: NavItem[] };
export const terms = termsData as { categories: Record<string, string>; tags: Record<string, string> };
export const defaultFaq = site.defaultFaq as FaqItem[];

/** WordPress "posts per page" (default 10) — /blog/page/2/ … match the live site. */
export const POSTS_PER_PAGE = 10;

const seoOverrides = pageSeo as unknown as Record<string, { title: string; description: string }>;

export const getPageByPath = (path: string) => pages.find((p) => p.path === path);
export const getPostBySlug = (slug: string) => getPosts().find((p) => p.slug === slug);

export const SERVICE_PAGE_PARENT = '25';
export const servicePages = pages.filter((p) => p.parentId === SERVICE_PAGE_PARENT);

// Location pages: order taken from the "Service Areas" submenu.
/** The 10 original area pages (order from the "Service Areas" menu) — used where space is limited. */
export const featuredAreaPages: Page[] = (navigation.primary.find((n) => n.href === '/service-areas/')?.children ?? [])
  .map((c) => getPageByPath(c.href))
  .filter((p): p is Page => !!p)
  .reverse();
/** All area pages: the 10 originals plus the data-driven pages from content/area-list.json. */
export const areaPages: Page[] = [...featuredAreaPages, ...newAreaPages];

export const areaRegionOf = (p: Page) => areaList.legacyRegions[p.path] ?? areaList.areas.find((a) => `/${a.slug}/` === p.path)?.region ?? 'central';
export const areaContentFor = (p: Page) => areaContent[p.slug];
/** Neighbouring area pages: explicit list for new areas, same-region pages otherwise. */
export function nearbyAreas(p: Page, n = 6): Page[] {
  const listed = areaList.areas.find((a) => `/${a.slug}/` === p.path)?.nearby ?? areaList.legacyNearby?.[p.path] ?? [];
  const explicit = listed.map((x) => getPageByPath(x.startsWith('/') ? x : `/${x}/`)).filter((x): x is Page => !!x);
  const region = areaRegionOf(p);
  const sameRegion = areaPages.filter((a) => a.id !== p.id && areaRegionOf(a) === region && !explicit.includes(a));
  const rest = areaPages.filter((a) => a.id !== p.id && !explicit.includes(a) && !sameRegion.includes(a));
  return [...explicit, ...sameRegion, ...rest].slice(0, n);
}
/** Per-area photo (Antigravity) if it exists in public/images/areas/<key>.webp, where key = slug without "junk-removal-". */
// Stock photos (Unsplash License) used for some areas: real alt text + photographer credit.
const areaImageCredits = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'content/area-image-credits.json'), 'utf8')) as Record<string, { id: string; alt: string; credit: string }>;

export function areaImageFor(p: Page): (ImageRef & { credit?: string }) | null {
  const key = p.slug.replace(/^junk-removal-/, '');
  const file = `/images/areas/${key}.webp`;
  if (!fs.existsSync(path.join(process.cwd(), 'public', file))) return null;
  const stock = areaImageCredits[key];
  return { src: file, alt: stock?.alt ?? `Junk removal crew loading a truck in ${areaName(p)}, Dubai`, width: 1600, height: 1000, credit: stock?.credit };
}

export const isAreaPage = (p: Page) => areaPages.some((a) => a.id === p.id);

/** Human name for a location page, e.g. "Dubai Marina", "The Meadows & Springs". */
// GSC review (Dec 2026): searchers type "The Springs" and "The Meadows" separately, so name both in full.
const AREA_NAME_OVERRIDES: Record<string, string> = { '/the-meadows-springs/': 'The Springs & The Meadows' };
export const areaName = (p: Page) =>
  AREA_NAME_OVERRIDES[p.path] ?? p.title.replace(/^Junk Removal\s+/i, '').replace(' / ', ' & ');

export function pageSeoFor(path: string, fallback: { title: string; description: string }) {
  const area = areaContent[trimSlashes(path)];
  return seoOverrides[path] ?? (area ? { title: area.seoTitle, description: area.description } : fallback);
}

// Posts without an AIOSEO title: use the part of the post title before its first separator.
function shortTitle(t: string) {
  if (t.length <= 60) return t;
  const m = t.match(/^(.{12,}?)(?:\s[–|-]\s|:\s|\?\s)/);
  let s = m ? m[1] + (t[m[1].length] === '?' ? '?' : '') : t;
  if (s.length > 60) s = s.slice(0, 57).replace(/\s+\S*$/, '') + '…';
  return s;
}

// Fixes for broken AIOSEO data in the export (e.g. a description copied from another post).
const DESCRIPTION_OVERRIDES: Record<string, string> = {
  'furniture-disposal-dubai-sofa-bed-removal-service':
    'Furniture disposal in Dubai: sofa, bed and mattress removal from apartments and villas, with responsible disposal. Call or WhatsApp +971 55 765 1866.',
};

export function postSeo(post: Post) {
  const title = post.seo.title || shortTitle(post.title);
  const description = DESCRIPTION_OVERRIDES[post.slug] || post.seo.description || post.excerpt.replace(/…$/, '').slice(0, 155).replace(/\s+\S*$/, '') + '…';
  return { title, description };
}

export const allBlocks = (p: Page) => p.sections.flatMap((s) => s.blocks);
export const firstBlock = <T extends Block['type']>(p: Page, type: T) =>
  allBlocks(p).find((b) => b.type === type) as Extract<Block, { type: T }> | undefined;

export function paginate<T>(list: T[], page: number, perPage = POSTS_PER_PAGE) {
  const totalPages = Math.max(1, Math.ceil(list.length / perPage));
  return { items: list.slice((page - 1) * perPage, page * perPage), totalPages, page };
}

export const categoriesInUse = () => {
  const map = new Map<string, Term>();
  getPosts().forEach((p) => p.categories.forEach((c) => map.set(c.slug, c)));
  return [...map.values()];
};
export const tagsInUse = () => {
  const map = new Map<string, Term>();
  getPosts().forEach((p) => p.tags.forEach((t) => map.set(t.slug, t)));
  return [...map.values()];
};

export const categoryData = (slug: string) => {
  const term = categoriesInUse().find((c) => c.slug === slug);
  return term ? { term, list: getPosts().filter((p) => p.categories.some((c) => c.slug === slug)) } : null;
};

export const tagData = (slug: string) => {
  const term = tagsInUse().find((t) => t.slug === slug);
  return term ? { term, list: getPosts().filter((p) => p.tags.some((t) => t.slug === slug)) } : null;
};

export const relatedPosts = (post: Post, n = 3) => {
  const tagSet = new Set(post.tags.map((t) => t.slug));
  return getPosts()
    .filter((p) => p.id !== post.id)
    .map((p) => ({ p, score: (p.topic === post.topic ? 5 : 0) + p.tags.filter((t) => tagSet.has(t.slug)).length }))
    .sort((a, b) => b.score - a.score || b.p.date.localeCompare(a.p.date))
    .slice(0, n)
    .map((x) => x.p);
};

export const telHref = `tel:${site.phoneE164}`;
export const whatsappHref = (text = 'Hi, I need junk removal in Dubai.') =>
  `https://wa.me/${site.whatsapp}?text=${encodeURIComponent(text)}`;

export const absoluteUrl = (path: string) => `${site.url}${path}`;

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Dubai' });

// ---------------------------------------------------------------- unique per-page content (SEO)
import localContentData from '@/content/local-content.json';
import serviceContentData from '@/content/service-content.json';

/** `guides`: article slugs pinned first in the area page's Guides section. */
export type LocalContent = { heading: string; paragraphs: string[]; tips: string[]; jobs: string[]; nearby: string[]; faq: FaqItem[]; guides?: string[] };
/** `guides`: article slugs pinned first in the service page's Guides section (main article for each sub-topic). */
export type ServiceContent = { pricing: string[]; notTaken: string[]; faq: FaqItem[]; guides?: string[] };

export const localContentFor = (path: string): LocalContent | undefined => {
  const legacy = (localContentData as unknown as Record<string, LocalContent>)[path];
  if (legacy) return legacy;
  const c = areaContent[trimSlashes(path)];
  return c ? { heading: c.heading, paragraphs: c.paragraphs, tips: c.tips, jobs: c.jobs, nearby: [], faq: c.faq } : undefined;
};
export const serviceContentFor = (path: string) => (serviceContentData as unknown as Record<string, ServiceContent>)[path];

// ---------------------------------------------------------------- money page → article links (internal linking)
import { TOPICS } from './topics';

/**
 * Best articles to link from a service or area page: articles that name this page in their
 * frontmatter (`service` / `areas`) first, then same-topic articles; newest first within each group.
 */
// Area type → topics that matter most there (keeps area pages' guide lists relevant and varied).
const REGION_TOPICS: Record<string, string[]> = {
  'new-dubai': ['furniture-appliances', 'home-cleanouts'],
  central: ['commercial', 'furniture-appliances'],
  'old-dubai': ['furniture-appliances', 'commercial'],
  'barsha-quoz': ['home-cleanouts', 'construction-waste'],
  villa: ['garden-waste', 'home-cleanouts'],
  dubailand: ['home-cleanouts', 'furniture-appliances'],
  east: ['furniture-appliances', 'home-cleanouts'],
  south: ['construction-waste', 'commercial'],
};

export function guidesFor(opts: { service?: string; area?: string }, n = 3): Post[] {
  const topic = opts.service ? TOPICS.find((t) => t.service === opts.service)?.slug : undefined;
  const areaPage = opts.area ? getPageByPath(opts.area) : undefined;
  const regionTopics = areaPage ? REGION_TOPICS[areaRegionOf(areaPage)] ?? [] : [];
  // Small deterministic offset per area so pages in the same region don't all show identical lists.
  const seed = opts.area ? [...opts.area].reduce((a, c) => a + c.charCodeAt(0), 0) : 0;
  const score = (p: Post, i: number) =>
    (opts.service && p.service === opts.service ? 6 : 0) +
    (opts.area && p.areas?.includes(opts.area) ? 6 : 0) +
    (topic && p.topic === topic ? 3 : 0) +
    (regionTopics[0] === p.topic ? 3 : regionTopics[1] === p.topic ? 2 : 0) +
    (p.source === 'markdown' ? 1 : 0) +
    (opts.area ? ((i + seed) % 5) / 10 : 0);
  return getPosts()
    .map((p, i) => ({ p, s: score(p, i) }))
    .filter((x) => x.s >= 2 || (opts.area && x.s >= 1))
    .sort((a, b) => b.s - a.s || b.p.date.localeCompare(a.p.date))
    .slice(0, n)
    .map((x) => x.p);
}
