import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, BookOpenText, Check, CheckCircle2, Clapperboard, Copy, Download, FileText, Image as ImageIcon, Lightbulb,
  ListChecks, Loader2, PenLine, Plus, RefreshCw, Save, Search, Share2, Sparkles, Trash2, XCircle,
} from 'lucide-react';
import { api, ApiError } from '../services/api';
import {
  LENGTHS, TONES, assembleMarkdown, jsonLd, markdownToHtml, seoChecks, slugify,
  type BlogLength, type BlogOutline, type BlogSource, type BlogTone,
} from '../../server/lib/blog-writer';

interface Props { nicheName: string; onMakeVideo: (prompt: string) => void; seed?: { topic: string; keyword: string; at: number } | null }
interface Settings { topic: string; keyword: string; audience: string; tone: BlogTone; length: BlogLength; language: string; brand: string; cta: string }
interface Finish { intro: string; takeaways: string[]; conclusion: string; faq: { q: string; a: string }[] }
interface Photo { src: string; thumb: string; credit: string; creditUrl: string; pageUrl: string; license: string; attribution: boolean; provider: string }
interface SavedPost { id: string; title: string; slug: string; keyword: string; status: string; score: number; words: number; updatedAt: string }
interface Social { twitterThread: string[]; linkedin: string; instagram: string; facebook: string; newsletter: string; videoScript: string }
type Stage = 'setup' | 'outline' | 'writing' | 'article';

const STORE = 'op-blog-writer-v1';
const LANGUAGES = ['English', 'French', 'Spanish', 'Portuguese', 'German', 'Arabic', 'Hindi', 'Indonesian', 'Swahili', 'Yoruba', 'Hausa', 'Igbo'];
const blank: Settings = { topic: '', keyword: '', audience: '', tone: 'friendly', length: 'standard', language: 'English', brand: '', cta: '' };
const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function download(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

export const BlogWriter: React.FC<Props> = ({ nicheName, onMakeVideo, seed }) => {
  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { return null; } })();
  const [settings, setSettings] = useState<Settings>({ ...blank, topic: nicheName || '', ...(saved?.settings || {}) });
  const [fresh, setFresh] = useState(true);
  const [stage, setStage] = useState<Stage>(saved?.markdown ? 'article' : saved?.outline ? 'outline' : 'setup');
  const [outline, setOutline] = useState<BlogOutline | null>(saved?.outline || null);
  const [sources, setSources] = useState<BlogSource[]>(saved?.sources || []);
  const [markdown, setMarkdown] = useState<string>(saved?.markdown || '');
  const [faq, setFaq] = useState<{ q: string; a: string }[]>(saved?.faq || []);
  const [photo, setPhoto] = useState<Photo | null>(saved?.photo || null);
  const [postId, setPostId] = useState<string>(saved?.postId || '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number; label: string }>({ done: 0, total: 0, label: '' });
  const [view, setView] = useState<'preview' | 'edit'>('preview');
  const [ideas, setIdeas] = useState<{ title: string; keywords: string[] }[]>([]);
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [photoQuery, setPhotoQuery] = useState('');
  const [posts, setPosts] = useState<SavedPost[]>([]);
  const [social, setSocial] = useState<Social | null>(null);
  const [siteUrl, setSiteUrl] = useState<string>(saved?.siteUrl || '');
  const [flash, setFlash] = useState('');
  const cancelled = useRef(false);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setSettings((s) => ({ ...s, [k]: v }));
  const note = (m: string) => { setFlash(m); setTimeout(() => setFlash(''), 1800); };
  const copy = (text: string, label: string) => { void navigator.clipboard?.writeText(text).then(() => note(`${label} copied`)); };

  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify({ settings, outline, sources, markdown, faq, photo, postId, siteUrl })); } catch { /* storage full or blocked */ }
  }, [settings, outline, sources, markdown, faq, photo, postId, siteUrl]);
  useEffect(() => { void loadPosts(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // An idea picked in the Idea Lab starts a new article with that topic.
  useEffect(() => {
    if (!seed) return;
    setStage('setup'); setOutline(null); setMarkdown(''); setFaq([]); setPhoto(null); setPostId(''); setSources([]); setSocial(null); setError('');
    setSettings((s) => ({ ...s, topic: seed.topic, keyword: seed.keyword || s.keyword }));
  }, [seed?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadPosts = async () => {
    try { setPosts((await api.get<{ posts: SavedPost[] }>('/blog/posts')).posts); } catch { /* list is optional */ }
  };

  // ----------------------------------------------------------- topic ideas (trending, for bloggers)
  const findIdeas = async () => {
    const topic = settings.topic.trim() || nicheName;
    if (topic.length < 2) { setError('Type your niche first, then ask for ideas.'); return; }
    setBusy('ideas'); setError('');
    try {
      const r = await api.post<{ ideas: { title: string; keywords: string[] }[] }>('/ai/idea-lab', { audience: 'blogger', topic, platform: 'Blog (SEO)', fresh: true, count: 6 });
      setIdeas(r.ideas);
    } catch (e) { setError(errText(e, 'Could not find ideas right now.')); }
    finally { setBusy(''); }
  };

  // ----------------------------------------------------------- 1. outline
  const makeOutline = async () => {
    if (settings.topic.trim().length < 3) { setError('Tell us what the article is about.'); return; }
    setBusy('outline'); setError(''); setSocial(null);
    try {
      const r = await api.post<{ outline: BlogOutline; sources: BlogSource[] }>('/blog/outline', { ...settings, fresh });
      setOutline(r.outline); setSources(r.sources); setPhotoQuery(r.outline.imageQuery); setStage('outline');
    } catch (e) { setError(errText(e, 'Could not plan the article.')); }
    finally { setBusy(''); }
  };
  const editSection = (i: number, heading: string) => setOutline((o) => o && ({ ...o, sections: o.sections.map((s, n) => (n === i ? { ...s, heading } : s)) }));
  const moveSection = (i: number, d: -1 | 1) => setOutline((o) => {
    if (!o) return o;
    const j = i + d; if (j < 0 || j >= o.sections.length) return o;
    const sections = [...o.sections]; [sections[i], sections[j]] = [sections[j], sections[i]];
    return { ...o, sections };
  });
  const removeSection = (i: number) => setOutline((o) => o && o.sections.length > 1 ? ({ ...o, sections: o.sections.filter((_, n) => n !== i) }) : o);
  const addSection = () => setOutline((o) => o && ({ ...o, sections: [...o.sections, { heading: 'New section', points: [], subheadings: [] }] }));

  // ----------------------------------------------------------- 2. write, section by section
  const callWithRetry = async <T,>(fn: () => Promise<T>, tries = 3): Promise<T> => {
    let last: unknown;
    for (let i = 0; i < tries; i++) {
      if (cancelled.current) throw new Error('Stopped.');
      try { return await fn(); } catch (e) {
        last = e;
        // Only retry what can heal by itself: lost connections, AI hiccups (424) and server errors.
        const st = e instanceof ApiError ? e.status : 0;
        if (st && st !== 424 && st < 500) throw e;
        await sleep(2000 * (i + 1));
      }
    }
    throw last;
  };
  const write = async () => {
    if (!outline) return;
    cancelled.current = false;
    setBusy('write'); setError(''); setStage('writing');
    const total = outline.sections.length + 1;
    const sections: string[] = [];
    try {
      for (let i = 0; i < outline.sections.length; i++) {
        setProgress({ done: i, total, label: `Writing “${outline.sections[i].heading}”` });
        const r = await callWithRetry(() => api.post<{ markdown: string }>('/blog/section', { settings, outline, index: i, sources }));
        sections.push(r.markdown);
      }
      setProgress({ done: outline.sections.length, total, label: 'Writing the introduction, FAQ and conclusion' });
      const summary = sections.map((s) => s.replace(/[#*>`|]/g, ' ').replace(/\s+/g, ' ').slice(0, 260)).join(' … ').slice(0, 2400);
      const fin = await callWithRetry(() => api.post<Finish>('/blog/finish', { settings, outline, sources, summary }));
      const md = assembleMarkdown(
        { title: outline.title, intro: fin.intro, takeaways: fin.takeaways, sections, conclusion: fin.conclusion, faq: fin.faq, sources },
        { image: photo ? { url: photo.src, alt: outline.title, credit: creditLine(photo) } : undefined },
      );
      setFaq(fin.faq); setMarkdown(md); setPostId(''); setStage('article'); setView('preview');
      setProgress({ done: total, total, label: 'Done' });
    } catch (e) {
      setError(`${errText(e, 'Writing stopped.')} ${sections.length ? `${sections.length} of ${outline.sections.length} sections were written; press Write again to retry.` : ''}`);
      setStage('outline');
    } finally { setBusy(''); }
  };

  // ----------------------------------------------------------- featured image (free stock photos)
  const creditLine = (p: Photo) => `Photo: ${p.credit || p.provider}${p.license ? ` (${p.license})` : ''}`;
  const searchPhotos = async () => {
    const q = (photoQuery || outline?.imageQuery || settings.keyword || settings.topic).trim();
    if (!q) return;
    setBusy('photos'); setError('');
    try {
      const r = await api.get<{ items: Photo[] }>(`/auto-edit/stock?kind=photo&orientation=landscape&short=720&q=${encodeURIComponent(q)}`);
      setPhotos(r.items);
    } catch (e) { setError(errText(e, 'Could not search photos.')); }
    finally { setBusy(''); }
  };
  const choosePhoto = (p: Photo) => {
    setPhoto(p); setPhotos(null);
    if (markdown && outline) {
      const line = `![${outline.title.replace(/[[\]]/g, '')}](${p.src})\n*${creditLine(p)}*`;
      setMarkdown((md) => /^!\[[^\]]*\]\([^)]+\)(\n\*[^\n]*\*)?/m.test(md) ? md.replace(/^!\[[^\]]*\]\([^)]+\)(\n\*[^\n]*\*)?/m, line) : md.replace(/^(#\s+.*)$/m, `$1\n\n${line}`));
    }
  };

  // ----------------------------------------------------------- SEO, HTML and exports
  const meta = outline ? { title: outline.title, metaTitle: outline.metaTitle, metaDescription: outline.metaDescription, keyword: outline.primaryKeyword, slug: outline.slug } : null;
  const seo = useMemo(() => meta && markdown ? seoChecks({ markdown, metaTitle: meta.metaTitle, metaDescription: meta.metaDescription, keyword: meta.keyword, slug: meta.slug, targetWords: LENGTHS[settings.length].words }) : null, [markdown, meta?.metaTitle, meta?.metaDescription, meta?.keyword, meta?.slug, settings.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const bodyHtml = useMemo(() => markdownToHtml(markdown.replace(/^#\s+.*\n?/, '')), [markdown]);
  const postUrl = siteUrl && meta ? `${siteUrl.replace(/\/+$/, '')}/${meta.slug}` : '';
  const schema = meta ? jsonLd({ title: meta.title, description: meta.metaDescription, url: postUrl, image: photo?.src, faq, date: new Date().toISOString().slice(0, 10) }) : '';
  const fullPage = () => {
    if (!meta) return '';
    const e = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    return `<!DOCTYPE html>\n<html lang="${settings.language.toLowerCase().startsWith('en') ? 'en' : 'und'}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>${e(meta.metaTitle)}</title>\n<meta name="description" content="${e(meta.metaDescription)}">\n${postUrl ? `<link rel="canonical" href="${e(postUrl)}">\n` : ''}<meta property="og:type" content="article">\n<meta property="og:title" content="${e(meta.metaTitle)}">\n<meta property="og:description" content="${e(meta.metaDescription)}">\n${photo ? `<meta property="og:image" content="${e(photo.src)}">\n` : ''}${schema}\n<style>body{max-width:760px;margin:40px auto;padding:0 20px;font:18px/1.7 Georgia,serif;color:#1f2933}h1,h2,h3{font-family:system-ui,sans-serif;line-height:1.25}img{max-width:100%;border-radius:12px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:8px}blockquote{border-left:4px solid #8b5cf6;margin:0;padding-left:16px;color:#52606d}</style>\n</head>\n<body>\n<article>\n<h1>${e(meta.title)}</h1>\n${bodyHtml}\n</article>\n</body>\n</html>\n`;
  };

  // ----------------------------------------------------------- save / open / delete drafts
  const save = async (status: 'draft' | 'published' = 'draft') => {
    if (!meta || !markdown) return;
    setBusy('save'); setError('');
    try {
      const r = await api.put<{ id: string }>('/blog/post', { id: postId || undefined, title: meta.title, slug: meta.slug, keyword: meta.keyword, status, markdown, meta: { outline, sources, faq, photo, settings, score: seo?.score || 0, words: seo?.words || 0 } });
      setPostId(r.id); note(status === 'published' ? 'Marked as published' : 'Draft saved'); void loadPosts();
    } catch (e) { setError(errText(e, 'Could not save the article.')); }
    finally { setBusy(''); }
  };
  const open = async (id: string) => {
    setBusy('open'); setError('');
    try {
      const { post } = await api.get<{ post: { id: string; markdown: string; meta: any } }>(`/blog/post?id=${encodeURIComponent(id)}`);
      setPostId(post.id); setMarkdown(post.markdown); setOutline(post.meta.outline || null); setSources(post.meta.sources || []); setFaq(post.meta.faq || []);
      setPhoto(post.meta.photo || null); if (post.meta.settings) setSettings({ ...blank, ...post.meta.settings }); setSocial(null);
      setStage('article'); setView('preview');
    } catch (e) { setError(errText(e, 'Could not open the article.')); }
    finally { setBusy(''); }
  };
  const remove = async (id: string) => {
    if (!window.confirm('Delete this saved article?')) return;
    try { await api.post('/blog/post/delete', { id }); if (id === postId) setPostId(''); void loadPosts(); } catch (e) { setError(errText(e, 'Could not delete.')); }
  };
  const startOver = () => { setStage('setup'); setOutline(null); setMarkdown(''); setFaq([]); setPhoto(null); setPostId(''); setSources([]); setSocial(null); setError(''); };

  // ----------------------------------------------------------- repurpose into social posts / video
  const repurpose = async () => {
    if (!meta) return;
    setBusy('social'); setError('');
    try {
      const summary = markdown.replace(/[#*>`|![\]()]/g, ' ').replace(/\s+/g, ' ').slice(0, 2800);
      setSocial(await api.post<Social>('/blog/repurpose', { title: meta.title, keyword: meta.keyword, summary, url: postUrl, language: settings.language }));
    } catch (e) { setError(errText(e, 'Could not create social posts.')); }
    finally { setBusy(''); }
  };

  return (
    <div className="space-y-6">
      <section className="ui-hero p-6 sm:p-9 ui-rise">
        <span className="ui-chip ui-chip-violet"><PenLine />Blog Writer</span>
        <h1 className="mt-4 text-[32px] sm:text-[46px] font-semibold leading-[1.03] text-white">Complete blog posts,<br /><span className="ui-serif ui-grad-text">ready to publish.</span></h1>
        <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-slate-300">Research, outline, write, optimise and export a full SEO article in minutes: headings, FAQ, meta tags, a free featured photo and schema markup that paste straight into WordPress, Blogger, Ghost or Medium.</p>
      </section>

      {error && <div className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm text-rose-100 flex gap-2"><XCircle className="h-4 w-4 shrink-0 mt-0.5" />{error}</div>}
      {flash && <div className="fixed bottom-6 right-6 z-50 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-black shadow-xl">{flash}</div>}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-6 min-w-0">
          {/* ------------------------------------------------ setup */}
          <section className="ui-card p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-white flex items-center gap-2"><Sparkles className="h-5 w-5 text-violet-300" />1. What are you writing?</h2>
              {stage !== 'setup' && <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={startOver}><Plus />New article</button>}
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="block text-xs font-medium text-slate-400 md:col-span-2">Topic or working title
                <input value={settings.topic} onChange={(e) => set('topic', e.target.value)} maxLength={200} className="ui-input mt-1.5" placeholder="e.g. How to start a profitable poultry farm in Nigeria" />
              </label>
              <label className="block text-xs font-medium text-slate-400">Focus keyword (what people type into Google)
                <input value={settings.keyword} onChange={(e) => set('keyword', e.target.value)} maxLength={80} className="ui-input mt-1.5" placeholder="e.g. poultry farming business plan" />
              </label>
              <label className="block text-xs font-medium text-slate-400">Who is it for?
                <input value={settings.audience} onChange={(e) => set('audience', e.target.value)} maxLength={160} className="ui-input mt-1.5" placeholder="e.g. beginners with a small budget" />
              </label>
              <label className="block text-xs font-medium text-slate-400">Tone
                <select value={settings.tone} onChange={(e) => set('tone', e.target.value as BlogTone)} className="ui-input mt-1.5">{TONES.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}</select>
              </label>
              <label className="block text-xs font-medium text-slate-400">Length
                <select value={settings.length} onChange={(e) => set('length', e.target.value as BlogLength)} className="ui-input mt-1.5">{(Object.keys(LENGTHS) as BlogLength[]).map((l) => <option key={l} value={l}>{LENGTHS[l].label}</option>)}</select>
              </label>
              <label className="block text-xs font-medium text-slate-400">Language
                <select value={settings.language} onChange={(e) => set('language', e.target.value)} className="ui-input mt-1.5">{LANGUAGES.map((l) => <option key={l}>{l}</option>)}</select>
              </label>
              <label className="block text-xs font-medium text-slate-400">Your blog or brand name (optional)
                <input value={settings.brand} onChange={(e) => set('brand', e.target.value)} maxLength={80} className="ui-input mt-1.5" />
              </label>
              <label className="block text-xs font-medium text-slate-400 md:col-span-2">Call to action at the end (optional)
                <input value={settings.cta} onChange={(e) => set('cta', e.target.value)} maxLength={200} className="ui-input mt-1.5" placeholder="e.g. Download our free feed-cost calculator" />
              </label>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={fresh} onChange={(e) => setFresh(e.target.checked)} />Research the web for fresh facts and sources</label>
              <div className="ml-auto flex flex-wrap gap-2">
                <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={findIdeas} disabled={!!busy}>{busy === 'ideas' ? <Loader2 className="animate-spin" /> : <Lightbulb />}Trending blog ideas</button>
                <button type="button" className="ui-btn ui-btn-primary" onClick={makeOutline} disabled={!!busy}>{busy === 'outline' ? <Loader2 className="animate-spin" /> : <ListChecks />}{outline ? 'Re-plan outline' : 'Plan the article'}</button>
              </div>
            </div>
            {ideas.length > 0 && (
              <div className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2">
                {ideas.map((i) => (
                  <button key={i.title} type="button" className="rounded-xl border border-white/[.08] bg-black/20 p-3 text-left text-sm text-slate-200 hover:border-violet-400/40"
                    onClick={() => { setSettings((s) => ({ ...s, topic: i.title, keyword: i.keywords[0] || s.keyword })); setIdeas([]); }}>
                    <span className="font-semibold text-white">{i.title}</span>
                    {i.keywords.length > 0 && <span className="block mt-1 text-xs text-slate-400">{i.keywords.slice(0, 4).join(' · ')}</span>}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* ------------------------------------------------ outline */}
          {outline && (stage === 'outline' || stage === 'writing') && (
            <section className="ui-card p-5 sm:p-6">
              <h2 className="text-lg font-semibold text-white flex items-center gap-2"><ListChecks className="h-5 w-5 text-violet-300" />2. Check the plan</h2>
              <p className="mt-1 text-sm text-slate-400">Pick a title, adjust the headings and SEO details, then write. {sources.length ? `${sources.length} fresh sources found.` : 'No web sources were used.'}</p>
              <div className="mt-4 space-y-2">
                {outline.titles.map((t) => (
                  <label key={t} className="flex items-center gap-2 text-sm text-slate-200"><input type="radio" name="blog-title" checked={outline.title === t} onChange={() => setOutline({ ...outline, title: t, slug: slugify(t) })} />{t}</label>
                ))}
                <input value={outline.title} onChange={(e) => setOutline({ ...outline, title: e.target.value })} className="ui-input" aria-label="Title" />
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="block text-xs font-medium text-slate-400">SEO title ({outline.metaTitle.length}/60)
                  <input value={outline.metaTitle} onChange={(e) => setOutline({ ...outline, metaTitle: e.target.value })} maxLength={70} className="ui-input mt-1.5" />
                </label>
                <label className="block text-xs font-medium text-slate-400">URL slug
                  <input value={outline.slug} onChange={(e) => setOutline({ ...outline, slug: slugify(e.target.value) })} className="ui-input mt-1.5" />
                </label>
                <label className="block text-xs font-medium text-slate-400 md:col-span-2">Meta description ({outline.metaDescription.length}/160)
                  <textarea value={outline.metaDescription} onChange={(e) => setOutline({ ...outline, metaDescription: e.target.value })} maxLength={170} rows={2} className="ui-input mt-1.5 !h-auto py-2" />
                </label>
              </div>
              <div className="mt-4 space-y-2">
                {outline.sections.map((s, i) => (
                  <div key={i} className="rounded-xl border border-white/[.08] bg-black/20 p-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-violet-300">H2</span>
                      <input value={s.heading} onChange={(e) => editSection(i, e.target.value)} className="ui-input !h-9 flex-1" aria-label={`Section ${i + 1} heading`} />
                      <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => moveSection(i, -1)} aria-label="Move up"><ArrowUp /></button>
                      <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => moveSection(i, 1)} aria-label="Move down"><ArrowDown /></button>
                      <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => removeSection(i)} aria-label="Remove section"><Trash2 /></button>
                    </div>
                    {s.points.length > 0 && <ul className="mt-2 ml-8 list-disc text-xs text-slate-400 space-y-0.5">{s.points.map((p) => <li key={p}>{p}</li>)}</ul>}
                  </div>
                ))}
                <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={addSection}><Plus />Add section</button>
              </div>
              {outline.faq.length > 0 && <p className="mt-3 text-xs text-slate-400"><b className="text-slate-300">FAQ:</b> {outline.faq.join(' · ')}</p>}
              <div className="mt-5 flex flex-wrap items-center gap-3">
                {stage === 'writing' ? (
                  <div className="flex-1 min-w-[240px]">
                    <div className="flex items-center gap-2 text-sm text-slate-200"><Loader2 className="h-4 w-4 animate-spin" />{progress.label} ({progress.done}/{progress.total})</div>
                    <div className="mt-2 h-2 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-violet-400 transition-all" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} /></div>
                    <button type="button" className="mt-2 text-xs text-slate-400 underline" onClick={() => { cancelled.current = true; }}>Stop</button>
                  </div>
                ) : (
                  <button type="button" className="ui-btn ui-btn-primary ui-btn-lg" onClick={write} disabled={!!busy}><PenLine />Write the full article</button>
                )}
              </div>
            </section>
          )}

          {/* ------------------------------------------------ article */}
          {stage === 'article' && meta && (
            <section className="ui-card p-5 sm:p-6">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-white flex items-center gap-2 mr-auto"><FileText className="h-5 w-5 text-violet-300" />3. Your article</h2>
                <button type="button" className={`ui-btn ui-btn-sm ${view === 'preview' ? 'ui-btn-secondary' : 'ui-btn-ghost'}`} onClick={() => setView('preview')}>Preview</button>
                <button type="button" className={`ui-btn ui-btn-sm ${view === 'edit' ? 'ui-btn-secondary' : 'ui-btn-ghost'}`} onClick={() => setView('edit')}>Edit</button>
              </div>

              <div className="mt-4 rounded-xl border border-white/[.08] bg-black/20 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <ImageIcon className="h-4 w-4 text-slate-400" />
                  <span className="text-sm text-slate-300 mr-auto">{photo ? creditLine(photo) : 'Featured image (free stock photos)'}</span>
                  <input value={photoQuery} onChange={(e) => setPhotoQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void searchPhotos(); }} placeholder={outline?.imageQuery || 'search photos'} className="ui-input !h-9 w-48" />
                  <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={searchPhotos} disabled={!!busy}>{busy === 'photos' ? <Loader2 className="animate-spin" /> : <Search />}Find photo</button>
                </div>
                {photos && (
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {photos.length === 0 && <p className="text-sm text-slate-400 col-span-full">No photos found. Try other words.</p>}
                    {photos.slice(0, 12).map((p) => (
                      <button key={p.src} type="button" onClick={() => choosePhoto(p)} className="overflow-hidden rounded-lg border border-white/10 hover:border-violet-400/60">
                        <img src={p.thumb} alt="" loading="lazy" className="aspect-video w-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {view === 'edit' ? (
                <textarea value={markdown} onChange={(e) => setMarkdown(e.target.value)} className="mt-4 w-full min-h-[520px] rounded-xl border border-white/10 bg-black/30 p-4 font-mono text-[13px] leading-relaxed text-slate-100" spellCheck />
              ) : (
                <article className="op-article mt-4 rounded-xl bg-white p-6 sm:p-10 text-[#1f2933]">
                  <h1>{meta.title}</h1>
                  <div dangerouslySetInnerHTML={{ __html: bodyHtml }} />
                </article>
              )}

              <div className="mt-5 flex flex-wrap gap-2">
                <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" onClick={() => save('draft')} disabled={!!busy}>{busy === 'save' ? <Loader2 className="animate-spin" /> : <Save />}Save draft</button>
                <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => copy(`<h1>${meta.title}</h1>\n${bodyHtml}`, 'HTML')}><Copy />Copy HTML (WordPress)</button>
                <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => copy(markdown, 'Markdown')}><Copy />Copy Markdown</button>
                <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => download(`${meta.slug}.html`, fullPage(), 'text/html')}><Download />Download .html</button>
                <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => download(`${meta.slug}.md`, markdown, 'text/markdown')}><Download />Download .md</button>
                <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => save('published')} disabled={!!busy}><CheckCircle2 />Mark as published</button>
              </div>

              <div className="mt-6 rounded-xl border border-white/[.08] bg-black/20 p-4">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2"><Share2 className="h-4 w-4 text-violet-300" />Promote it</h3>
                <p className="mt-1 text-xs text-slate-400">Turn the article into posts for every network, or a short video that sends people to it.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={repurpose} disabled={!!busy}>{busy === 'social' ? <Loader2 className="animate-spin" /> : <Share2 />}Create social posts</button>
                  <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => onMakeVideo(`A short video promoting the blog post "${meta.title}". Key points: ${markdown.match(/^##\s+.*$/gm)?.slice(0, 5).map((h) => h.replace(/^##\s+/, '')).join('; ') || meta.metaDescription}`)}><Clapperboard />Make a video about it</button>
                </div>
                {social && (
                  <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {([
                      ['X / Twitter thread', social.twitterThread.join('\n\n')], ['LinkedIn', social.linkedin], ['Instagram', social.instagram],
                      ['Facebook', social.facebook], ['Newsletter', social.newsletter], ['Short-video script', social.videoScript],
                    ] as [string, string][]).filter(([, t]) => t).map(([label, text]) => (
                      <div key={label} className="rounded-lg border border-white/10 bg-black/30 p-3">
                        <div className="flex items-center justify-between"><span className="text-xs font-semibold text-slate-200">{label}</span><button type="button" className="text-xs text-violet-300" onClick={() => copy(text, label)}><Copy className="inline h-3 w-3" /> Copy</button></div>
                        <p className="mt-2 whitespace-pre-wrap text-xs text-slate-300 max-h-48 overflow-auto">{text}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}
        </div>

        {/* ------------------------------------------------ side panel: SEO + saved */}
        <aside className="space-y-6">
          {seo && meta && (
            <section className="ui-card p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">SEO score</h3>
                <span className={`text-2xl font-bold ${seo.score >= 80 ? 'text-emerald-300' : seo.score >= 60 ? 'text-amber-300' : 'text-rose-300'}`}>{seo.score}</span>
              </div>
              <p className="mt-1 text-xs text-slate-400">{seo.words.toLocaleString()} words · {seo.readMinutes} min read</p>
              <ul className="mt-3 space-y-1.5">
                {seo.checks.map((c) => (
                  <li key={c.id} className="flex gap-2 text-xs" title={c.ok ? '' : c.tip}>
                    {c.ok ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" /> : <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-300" />}
                    <span className={c.ok ? 'text-slate-300' : 'text-slate-200'}>{c.label}{!c.ok && <span className="block text-slate-500">{c.tip}</span>}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-4 space-y-2 text-xs">
                <label className="block text-slate-400">Your blog address (for links and schema)
                  <input value={siteUrl} onChange={(e) => setSiteUrl(e.target.value.trim())} placeholder="https://yourblog.com" className="ui-input !h-9 mt-1" />
                </label>
                <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm w-full" onClick={() => copy(`SEO title: ${meta.metaTitle}\nMeta description: ${meta.metaDescription}\nSlug: ${meta.slug}\nFocus keyword: ${meta.keyword}\nTags: ${outline?.secondaryKeywords.join(', ') || ''}`, 'SEO details')}><Copy />Copy SEO details</button>
                <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm w-full" onClick={() => copy(schema, 'Schema markup')}><Copy />Copy schema (JSON-LD)</button>
              </div>
            </section>
          )}
          <section className="ui-card p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2"><BookOpenText className="h-4 w-4 text-violet-300" />Saved articles</h3>
              <button type="button" className="text-slate-400 hover:text-white" onClick={() => void loadPosts()} aria-label="Refresh"><RefreshCw className="h-4 w-4" /></button>
            </div>
            {posts.length === 0 ? <p className="mt-3 text-xs text-slate-400">Articles you save appear here.</p> : (
              <ul className="mt-3 space-y-2">
                {posts.map((p) => (
                  <li key={p.id} className={`rounded-lg border p-2.5 ${p.id === postId ? 'border-violet-400/50 bg-violet-500/10' : 'border-white/[.08] bg-black/20'}`}>
                    <button type="button" className="block w-full text-left" onClick={() => void open(p.id)}>
                      <span className="block text-xs font-semibold text-white line-clamp-2">{p.title}</span>
                      <span className="block mt-0.5 text-[11px] text-slate-400">{p.status === 'published' ? 'Published' : 'Draft'} · {p.words.toLocaleString()} words · SEO {p.score}</span>
                    </button>
                    <button type="button" className="mt-1 text-[11px] text-rose-300" onClick={() => void remove(p.id)}>Delete</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
};
