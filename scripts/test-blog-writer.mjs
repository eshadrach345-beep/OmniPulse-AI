import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = fs.readFileSync(new URL('../server/lib/blog-writer.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { fileName: 'blog-writer.ts', compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const b = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));

// Settings are bounded and defaulted.
const s = b.sanitizeSettings({ topic: '  Poultry farming\n in Nigeria ', tone: 'nope', length: 'long', language: '' });
assert.equal(s.topic, 'Poultry farming in Nigeria');
assert.equal(s.tone, 'friendly');
assert.equal(s.length, 'long');
assert.equal(s.language, 'English');

assert.equal(b.slugify('How to Start a Poultry Farm — 2026 Guide!'), 'how-to-start-a-poultry-farm-2026-guide');
assert.equal(b.slugify('Café crème'), 'cafe-creme');

// The outline drops intro/conclusion sections and keeps a usable title, slug and keyword.
const o = b.sanitizeOutline({ titles: ['Poultry Farming in Nigeria: A Beginner Guide'], sections: [{ heading: 'Introduction' }, { heading: 'Costs', points: ['feed', 'housing'] }, { heading: 'Conclusion' }, { heading: 'Selling eggs' }], faq: ['How much to start?'] }, s);
assert.deepEqual(o.sections.map((x) => x.heading), ['Costs', 'Selling eggs']);
assert.equal(o.slug, 'poultry-farming-in-nigeria-a-beginner-guide');
assert.equal(o.primaryKeyword, 'Poultry farming in Nigeria');
assert.ok(b.outlinePrompt(s, [], '2026-12-11').includes('exactly 8 main sections') || b.outlinePrompt(s, [], '2026-12-11').includes('8 main sections'));
assert.match(b.outlinePrompt(s, [], '2026-12-11'), /Never invent statistics/);
assert.match(b.sectionPrompt(s, o, 1, [], ['Costs']), /## Selling eggs/);

// Markdown -> HTML: headings, lists, tables, links, images; unsafe links and HTML neutralised.
const html = b.markdownToHtml(`## Costs\n\nFeed is **expensive**.\n\n- one\n- two\n\n1. first\n2. second\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n[safe](https://example.com) [bad](javascript:alert(1)) <script>x</script>\n\n![Hens](https://img.example/hens.jpg)`);
assert.match(html, /<h2>Costs<\/h2>/);
assert.match(html, /<strong>expensive<\/strong>/);
assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
assert.match(html, /<ol><li>first<\/li><li>second<\/li><\/ol>/);
assert.match(html, /<table><thead><tr><th>A<\/th><th>B<\/th><\/tr><\/thead><tbody><tr><td>1<\/td><td>2<\/td><\/tr><\/tbody><\/table>/);
assert.match(html, /<a href="https:\/\/example.com" rel="noopener" target="_blank">safe<\/a>/);
assert.ok(!html.includes('javascript:'), 'javascript: links are dropped');
assert.ok(!html.includes('<script>'), 'raw HTML is escaped');
assert.match(html, /<img src="https:\/\/img.example\/hens.jpg" alt="Hens" loading="lazy">/);

// Assembly, word count and SEO checks.
const md = b.assembleMarkdown({ title: 'Poultry farming in Nigeria: costs and profit', intro: 'Poultry farming in Nigeria can be profitable when you plan feed costs.', takeaways: ['Plan feed'], sections: ['## Costs\n\nPoultry farming in Nigeria needs feed.', '## Housing\n\nBuild a clean pen.', '## Selling\n\nSell eggs weekly.'], conclusion: '## Final thoughts\n\nStart small.', faq: [{ q: 'How much?', a: 'It depends on flock size.' }], sources: [{ title: 'Guide', url: 'https://x.org', domain: 'x.org', snippet: '' }] });
assert.match(md, /^# Poultry farming in Nigeria/);
assert.match(md, /## Frequently asked questions/);
assert.match(md, /## Sources\n\n1\. \[Guide\]\(https:\/\/x.org\)/);
const seo = b.seoChecks({ markdown: md, metaTitle: 'Poultry farming in Nigeria: costs, profit and setup', metaDescription: 'Learn how poultry farming in Nigeria works: startup costs, housing, feed and how to sell eggs profitably, explained step by step for beginners.', keyword: 'poultry farming in Nigeria', slug: 'poultry-farming-nigeria', targetWords: 50 });
const byId = Object.fromEntries(seo.checks.map((c) => [c.id, c.ok]));
assert.equal(byId['kw-title'], true);
assert.equal(byId['kw-intro'], true);
assert.equal(byId['meta-title'], true);
assert.equal(byId['meta-desc'], true);
assert.equal(byId['faq'], true);
assert.ok(seo.score >= 80, 'a well-formed article scores well: ' + seo.score);
const thin = b.seoChecks({ markdown: '# Hi\n\nshort', metaTitle: 'x', metaDescription: '', keyword: 'poultry', slug: 'Bad Slug', targetWords: 1600 });
assert.ok(thin.score < 30);

// Schema markup is valid JSON and cannot break out of the script tag.
const ld = b.jsonLd({ title: 'T </script>', description: 'D', url: 'https://blog.example/t', faq: [{ q: 'Q?', a: 'A.' }], date: '2026-12-11' });
assert.ok(!ld.includes('</script><'), 'no early close');
assert.equal((ld.match(/<script type="application\/ld\+json">/g) || []).length, 2);
JSON.parse(ld.split('</script>')[0].replace('<script type="application/ld+json">', ''));

// Routes and the screen are wired up.
const handler = fs.readFileSync(new URL('../server/handler.ts', import.meta.url), 'utf8');
for (const r of ["'POST /blog/outline'", "'POST /blog/section'", "'POST /blog/finish'", "'POST /blog/repurpose'", "'GET /blog/posts'", "'PUT /blog/post'"]) assert.ok(handler.includes(r), r);
assert.match(fs.readFileSync(new URL('../server/lib/db.ts', import.meta.url), 'utf8'), /CREATE TABLE IF NOT EXISTS blog_posts/);
assert.match(fs.readFileSync(new URL('../src/components/AppShell.tsx', import.meta.url), 'utf8'), /id: 'blog-writer'/);
console.log('Blog Writer checks passed.');
