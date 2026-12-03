import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(root + path, 'utf8');

const html = read('public/index.html');
const llms = read('public/llms.txt');
const robots = read('public/robots.txt');
const sitemap = read('public/sitemap.xml');
const pkg = JSON.parse(read('package.json'));

const SITE = 'https://ian.owira.co.za/';

// Apply a removal until the string stops changing, so nested or overlapping
// fragments (e.g. "<scr<script>ipt>") cannot reassemble into markup.
const removeAll = (s, pattern) => {
  let prev;
  do {
    prev = s;
    s = s.replace(pattern, '');
  } while (s !== prev);
  return s;
};

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };

const decode = (s) =>
  removeAll(s, /<[^>]*>/g)
    .replace(/[<>]/g, '')
    // Decode entities in a single pass so "&amp;lt;" becomes "&lt;", not "<".
    .replace(/&(amp|lt|gt|quot|nbsp);/g, (_, name) => ENTITIES[name])
    .replace(/\s+/g, ' ')
    .trim();

const stripScriptsAndStyles = (s) => removeAll(s, /<(script|style)\b[\s\S]*?<\/\1\s*>/gi);

const jsonLd = () => {
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  expect(match, 'JSON-LD block present').not.toBeNull();
  return JSON.parse(match[1]);
};
const node = (type) => jsonLd()['@graph'].find((n) => n['@type'] === type);

describe('structured data (JSON-LD)', () => {
  test('parses and contains WebSite, ProfilePage, Person and FAQPage', () => {
    const types = jsonLd()['@graph'].map((n) => n['@type']);
    expect(types).toEqual(expect.arrayContaining(['WebSite', 'ProfilePage', 'Person', 'FAQPage']));
  });

  test('profile page points at the person', () => {
    expect(node('ProfilePage').mainEntity['@id']).toBe(node('Person')['@id']);
  });

  test('person has identity, links and Southern Africa location', () => {
    const person = node('Person');
    expect(person.name).toBe('Ian Owira');
    expect(person.jobTitle).toBe('Product Engineer');
    expect(person.url).toBe(SITE);
    expect(person.sameAs).toEqual(
      expect.arrayContaining(['https://linkedin.com/in/ian-owira', 'https://github.com/ianowira']),
    );
    expect(person.homeLocation.name).toBe('Southern Africa');
    expect(person.hasOccupation.occupationLocation.name).toBe('Southern Africa');
    expect(person.address).toBeUndefined();
  });

  test.each(['Shopify', 'Ruby', 'Ruby on Rails', 'Cloudflare', 'Next.js', 'Laravel'])(
    'knowsAbout includes %s',
    (skill) => {
      expect(node('Person').knowsAbout).toContain(skill);
    },
  );

  test('FAQ structured data matches the visible FAQ exactly', () => {
    const dl = html.match(/<dl class="faq">([\s\S]*?)<\/dl>/)[1];
    const questions = [...dl.matchAll(/<dt>([\s\S]*?)<\/dt>/g)].map((m) => decode(m[1]));
    const answers = [...dl.matchAll(/<dd>([\s\S]*?)<\/dd>/g)].map((m) => decode(m[1]));
    const faq = node('FAQPage').mainEntity;

    expect(faq.length).toBeGreaterThanOrEqual(5);
    expect(faq.map((q) => q.name)).toEqual(questions);
    expect(faq.map((q) => q.acceptedAnswer.text)).toEqual(answers);
  });
});

describe('SEO meta tags', () => {
  test('has a single h1 naming Ian Owira', () => {
    const h1s = html.match(/<h1[^>]*>[\s\S]*?<\/h1>/g) ?? [];
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toContain('Ian Owira');
  });

  test('has title, description, canonical, viewport and language', () => {
    expect(html).toMatch(/<title>Ian Owira \| Product Engineer/);
    expect(html).toMatch(/<meta name="description" content="Ian Owira is a product engineer/);
    expect(html).toContain(`<link rel="canonical" href="${SITE}">`);
    expect(html).toContain('<meta name="viewport"');
    expect(html).toContain('<html lang="en-ZA">');
  });

  test('has Open Graph and Twitter tags', () => {
    for (const tag of ['og:type', 'og:url', 'og:title', 'og:description']) {
      expect(html).toContain(`property="${tag}"`);
    }
    expect(html).toContain('name="twitter:card"');
  });
});

describe('content', () => {
  test('location is Southern Africa, not a fixed city', () => {
    for (const file of [html, llms]) {
      expect(file).not.toMatch(/Durban|KwaZulu/);
      expect(file).toContain('Southern Africa');
    }
  });

  test.each(['Shopify', 'Ruby on Rails', 'Cloudflare'])('mentions %s on the page and in llms.txt', (term) => {
    expect(html).toContain(term);
    expect(llms).toContain(term);
  });

  test('does not publish salary information', () => {
    expect(html).not.toMatch(/R\d{2},\d{3}|salary/i);
    expect(llms).not.toMatch(/R\d{2},\d{3}|salary/i);
  });

  test('uses no gendered pronouns for Ian', () => {
    const text = decode(stripScriptsAndStyles(html));
    expect(text).not.toMatch(/\b(he|him|his)\b/i);
    expect(JSON.stringify(jsonLd())).not.toMatch(/\b(he|him|his)\b/i);
  });

  test('every nav link targets a section that exists', () => {
    const targets = [...html.matchAll(/<a href="#([a-z-]+)">/g)].map((m) => m[1]);
    expect(targets.length).toBeGreaterThan(0);
    for (const id of targets) expect(html).toContain(`id="${id}"`);
  });
});

describe('Netscape Navigator 4 compatibility', () => {
  test('uses only ASCII characters in the source', () => {
    expect(html).not.toMatch(/[^\x00-\x7F]/);
  });

  // Parcel's minifier decodes named entities like &copy; into raw UTF-8, so
  // only entities that stay ASCII after minification are allowed.
  test('uses only entities that survive minification as ASCII', () => {
    const allowed = new Set(['amp', 'lt', 'gt', 'quot', 'nbsp']);
    const used = [...html.matchAll(/&([a-z]+);/g)].map((m) => m[1]);
    expect(used.filter((e) => !allowed.has(e))).toEqual([]);
  });

  test('declares charset with http-equiv, which NS4 reads', () => {
    expect(html).toContain('<meta http-equiv="Content-Type" content="text/html; charset=UTF-8">');
  });

  test('splits CSS into an NS4-safe screen sheet and a modern all sheet', () => {
    const sheets = [...html.matchAll(/<style type="text\/css" media="([^"]+)">([\s\S]*?)<\/style>/g)];
    expect(sheets.map((m) => m[1])).toEqual(['screen', 'all']);

    const [, safe] = sheets[0].slice(1);
    // features NS4 mis-parses must stay out of the screen sheet
    expect(safe).not.toMatch(/@media|@keyframes|::|box-sizing|clamp\(|max-width|border/);
  });

  test('every in-page anchor has a matching <a name> for NS4', () => {
    const targets = [...html.matchAll(/<a href="#([a-z-]+)">/g)].map((m) => m[1]);
    for (const id of targets) expect(html).toContain(`<a name="${id}"></a>`);
  });

  test('core colours are set with HTML attributes', () => {
    expect(html).toMatch(/<body bgcolor="#C0C0C0"[^>]*link="#0000FF"/);
    expect(html).toMatch(/<table class="container box" width="800"[^>]*bgcolor="#FFFFFF"/);
    expect(html).toMatch(/<table class="header-box box"[^>]*bgcolor="#000080"/);
  });

  test('the bundled entry imports no CSS (Parcel would emit a media-less <link>)', () => {
    expect(read('app.ts')).not.toMatch(/\.css['"]/);
  });
});

describe('crawler files', () => {
  test('robots.txt allows everyone and points to the sitemap', () => {
    expect(robots).toMatch(/User-agent: \*\nAllow: \//);
    expect(robots).not.toMatch(/Disallow: \/\s*$/m);
    expect(robots).toContain(`Sitemap: ${SITE}sitemap.xml`);
  });

  test.each(['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended'])(
    'robots.txt explicitly allows %s',
    (bot) => {
      expect(robots).toMatch(new RegExp(`User-agent: ${bot}\\nAllow: /`));
    },
  );

  test('llms.txt follows the llms.txt format', () => {
    expect(llms).toMatch(/^# Ian Owira\n\n> /);
    expect(llms).toContain(`(${SITE})`);
  });

  test('sitemap lists the canonical URL with a valid lastmod', () => {
    expect(sitemap).toContain(`<loc>${SITE}</loc>`);
    expect(sitemap).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  });

  test('build copies robots.txt, llms.txt and sitemap.xml into dist', () => {
    const copy = pkg.scripts.ncp;
    for (const file of ['public/sitemap.xml', 'public/robots.txt', 'public/llms.txt']) {
      expect(copy).toContain(file);
    }
    expect(copy).toMatch(/copyfiles -f .* dist$/);
    expect(pkg.scripts.build).toContain('pnpm run ncp');
  });
});
