import React, { useEffect, useState } from 'react';
import {
  ArrowRight, ArrowUpRight, BookOpenText, Building2, Captions, Check, ChevronDown, Clapperboard, Flame, Lightbulb,
  MessageSquareQuote, Mic, Radar, Scissors, Send, ShieldCheck, SlidersHorizontal, Sparkles, Split, Sun, Video, Wand2,
} from 'lucide-react';
import { Auth, PlanInfo } from '../services/authService';
import { COMPANY, SUPPORT_EMAIL, LegalLinks } from './Legal';
import { formatMoney, annualSavingPct } from '../services/money';
import { SHOWCASE } from '../data/showcase';

const AUTO_EDIT_STEPS = [
  { icon: MessageSquareQuote, title: 'Reads the message', text: 'Transcribes every word, then works out what your video is actually saying, who it is for and where the payoff is.' },
  { icon: Scissors, title: 'Cuts the fumbles', text: 'Removes “um”s, stutters, repeated phrases, flubbed retakes and dead air — with a little breathing room left in.' },
  { icon: Flame, title: 'Directs the story', text: 'Adds a hook title, key-point callouts, zooms on punchlines and a suspense build — letterbox, push-in, riser — before the reveal.' },
  { icon: Captions, title: 'Captions that move', text: 'Word-by-word animated captions in your highlight colour, with the strongest words picked out.' },
  { icon: Mic, title: 'Studio voice', text: 'Denoise, EQ, de-ess, compression and loudness for clean, punchy, platform-ready sound.' },
  { icon: Sun, title: 'Colour & skin', text: 'Corrects exposure and white balance, applies a look, and smooths skin while keeping eyes and edges sharp.' },
];

const USE_CASES = [
  {
    id: 'creators', label: 'Creators', icon: Video,
    title: 'Film one take on your phone. Post a finished short.',
    text: 'No more evenings in an editing app. Drop the raw clip, review the plan, render, post.',
    points: ['Auto-Edit cuts fumbles and adds captions, hook and suspense', 'Idea Lab tells you what to film next — hooks and beats included', 'Trend Radar finds hashtags and rising topics in your niche', 'Schedule to TikTok, YouTube, Instagram and more, then A/B test hooks'],
  },
  {
    id: 'filmmakers', label: 'Filmmakers', icon: Clapperboard,
    title: 'From logline to a cut with tension.',
    text: 'Write, direct and finish stories in parts — with the pacing tools editors use to keep audiences hooked.',
    points: ['Series & Films writes multi-part stories that remember earlier episodes', 'AI Video Studio directs scenes, characters and voices', 'Auto-Edit builds suspense before reveals and grades with a cinematic look', 'Timeline Editor for frame-level finishing and trailers'],
  },
  {
    id: 'bloggers', label: 'Bloggers', icon: BookOpenText,
    title: 'Never stare at a blank page again.',
    text: 'Ideas grounded in what people are reading today, and every video you make can become a post.',
    points: ['Idea Lab: specific post ideas with outlines and search keywords', 'Turn any edited video into a blog post, thread or newsletter in your voice', 'Copy-ready titles, descriptions and captions', 'Save drafts straight into your publishing schedule'],
  },
  {
    id: 'brands', label: 'Brands & teams', icon: Building2,
    title: 'Campaign content without a production crew.',
    text: 'Product ads from photos, founder videos cleaned up in minutes, and one place to publish and measure.',
    points: ['Ad Studio turns product photos into campaign videos', 'Auto-Edit polishes founder, testimonial and how-to videos', 'A/B Lab tests two hooks against each other', 'Analytics shows how every published post performs'],
  },
];

const ROOMS = [
  { name: 'Create', icon: Sparkles, tools: ['AI Video Studio', 'Series & Films', 'Ad Studio'] },
  { name: 'Edit', icon: Scissors, tools: ['Auto-Edit', 'Timeline Editor', 'Media Library'] },
  { name: 'Grow', icon: Lightbulb, tools: ['Idea Lab', 'Trend Radar', 'A/B Lab'] },
  { name: 'Publish', icon: Send, tools: ['Scheduler', 'Channels', 'Analytics'] },
];

const FAQ: [string, string][] = [
  ['What exactly does Auto-Edit change?', 'It cuts filler words, stutters, repeated phrases, flubbed retakes and long pauses; adds a hook title, callouts, animated captions, zooms, a suspense build and a closing call to action; and enhances voice, colour and skin. You see and can change every decision before anything is rendered.'],
  ['Does Auto-Edit use my AI video seconds?', 'No. Editing your own footage does not use the AI video seconds in your plan. Those are only used when OmniPulse generates new video with AI.'],
  ['How long can my video be, and which formats work?', 'Up to 8 minutes per video. Upload MP4, MOV, WebM or MKV. You can keep the original shape or export as 9:16, 1:1 or 16:9.'],
  ['Which languages does it understand?', 'Speech is transcribed in many languages and you can set the language yourself. Filler-word removal is tuned for English; cuts for pauses and repeats work in any language.'],
  ['Do I need to review AI-generated content?', 'Yes. AI can make mistakes in transcripts, scripts and suggestions. Review everything before you publish — you are responsible for what you share.'],
  ['How do I connect my accounts?', 'Choose Connect next to a network and sign in on that network’s own page. OmniPulse never asks for your social passwords, and you can disconnect at any time.'],
  ['Is there a free trial?', 'A 7-day trial is available with a one-time card check. It does not renew automatically.'],
  ['Can I cancel anytime?', 'Yes. Cancel from Plans & billing and keep access until the end of the period you paid for.'],
  ['Who owns the content I create?', 'You do. We only process your media to provide the service, and your uploads stay private to your account.'],
  ['How are payments handled?', 'Payments are handled by Flutterwave. OmniPulse does not store your card details.'],
];

const DEMO_WORDS = ['THE', 'BIGGEST', 'MISTAKE', 'NEW', 'CREATORS', 'MAKE'];

export const Landing: React.FC<{ onGetStarted: (mode: 'signup' | 'signin') => void }> = ({ onGetStarted }) => {
  const [plans, setPlans] = useState<PlanInfo[]>([]);
  const [annual, setAnnual] = useState(false);
  const [open, setOpen] = useState<number | null>(0);
  const [useCase, setUseCase] = useState(USE_CASES[0].id);
  const [word, setWord] = useState(0);
  useEffect(() => { Auth.plans().then(setPlans).catch(() => undefined); }, []);
  useEffect(() => { const t = window.setInterval(() => setWord((w) => (w + 1) % DEMO_WORDS.length), 520); return () => window.clearInterval(t); }, []);
  const referencePlan = plans.find((plan) => plan.id === 'pro' && plan.available) || plans.find((plan) => plan.available);
  const saving = referencePlan ? annualSavingPct(referencePlan.monthly, referencePlan.annual) : 0;
  const uc = USE_CASES.find((u) => u.id === useCase) || USE_CASES[0];
  const line = DEMO_WORDS.slice(Math.floor(word / 3) * 3, Math.floor(word / 3) * 3 + 3);

  return (
    <div className="min-h-screen bg-[#09090b] text-white">
      <header className="ui-topbar sticky top-0 z-40">
        <div className="mx-auto flex h-[68px] max-w-[1320px] items-center justify-between gap-4 px-4 sm:px-7">
          <a href="#top" className="flex shrink-0 items-center gap-2.5">
            <img src="/omnipulse-mark.svg" alt="" className="h-9 w-9 rounded-xl shadow-lg shadow-violet-500/20" />
            <span className="hidden text-[16px] font-semibold tracking-tight min-[420px]:inline">OmniPulse <span className="ui-grad-text">AI</span></span>
          </a>
          <nav className="hidden items-center gap-7 text-[13.5px] font-medium text-slate-300 md:flex" aria-label="Main navigation">
            <a href="#auto-edit" className="hover:text-white">Auto-Edit</a>
            <a href="#use-cases" className="hover:text-white">Use cases</a>
            <a href="#studio" className="hover:text-white">The studio</a>
            <a href="#pricing" className="hover:text-white">Pricing</a>
            <a href="#faq" className="hover:text-white">FAQ</a>
          </nav>
          <div className="flex shrink-0 items-center gap-2">
            <button onClick={() => onGetStarted('signin')} className="ui-btn ui-btn-ghost ui-btn-sm">Sign in</button>
            <button onClick={() => onGetStarted('signup')} className="ui-btn ui-btn-primary ui-btn-sm"><span className="sm:hidden">Start free</span><span className="hidden sm:inline">Start creating</span><ArrowUpRight className="hidden sm:block" /></button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero */}
        <section className="relative isolate overflow-hidden">
          <div className="lp-glow lp-glow-a" /><div className="lp-glow lp-glow-b" /><div className="lp-grid" />
          <div className="relative mx-auto grid grid-cols-1 max-w-[1320px] items-center gap-14 px-4 pb-20 pt-14 sm:px-7 sm:pt-20 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,.95fr)] lg:pb-28">
            <div className="max-w-[640px] ui-rise">
              <span className="ui-chip ui-chip-signal"><Wand2 />New · Auto-Edit</span>
              <h1 className="mt-6 text-[46px] font-semibold leading-[.98] tracking-[-.045em] sm:text-[64px] xl:text-[76px]">
                Shoot it raw.<br /><span className="ui-serif ui-grad-text tracking-[-.02em]">Post it finished.</span>
              </h1>
              <p className="mt-6 max-w-xl text-[16px] leading-[1.7] text-slate-300 sm:text-[17px]">
                OmniPulse watches your footage, understands what you are saying and edits it like a pro — cutting the stutters and dead air, adding the hook, suspense and captions, polishing your voice, colour and skin. Then it tells you what to post next and publishes it everywhere.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <button onClick={() => onGetStarted('signup')} className="ui-btn ui-btn-signal ui-btn-lg"><Wand2 />Auto-edit your first video</button>
                <a href="#auto-edit" className="ui-btn ui-btn-secondary ui-btn-lg">See what it does<ArrowRight /></a>
              </div>
              <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-[12.5px] text-slate-400">
                <span><Check className="mr-1.5 inline h-4 w-4 text-emerald-400" />You approve every cut</span>
                <span><Check className="mr-1.5 inline h-4 w-4 text-emerald-400" />Editing your footage doesn't use AI seconds</span>
                <span><Check className="mr-1.5 inline h-4 w-4 text-emerald-400" />Private by default</span>
              </div>
              <p className="mt-4 text-[12px] text-slate-500">7-day trial · one-time card check · no automatic renewal</p>
            </div>

            {/* Illustration of an edit in progress (not real user data) */}
            <div className="relative mx-auto w-full max-w-[520px] ui-rise ui-rise-2" aria-label="Illustration of Auto-Edit at work">
              <div className="lp-stage">
                <div className="lp-phone">
                  <div className="lp-footage" />
                  <div className="lp-hook">THE MISTAKE NOBODY TALKS ABOUT</div>
                  <div className="lp-caption">{line.map((w, i) => <span key={`${w}-${i}`} className={DEMO_WORDS[word] === w ? 'on' : ''}>{w}</span>)}</div>
                  <div className="lp-progress"><i /></div>
                </div>
                <div className="lp-panel lp-panel-a">
                  <p className="ui-eyebrow !text-[9px]">The message</p>
                  <p className="mt-1.5 ui-serif text-[16px] leading-snug text-white">“Consistency beats talent.”</p>
                </div>
                <div className="lp-panel lp-panel-b">
                  <p className="text-[11px] font-semibold text-white">Cut list</p>
                  <ul className="mt-2 space-y-1.5 text-[11px]">
                    <li className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-amber-300" />“um, so…”<span className="ml-auto text-slate-500">filler</span></li>
                    <li className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-rose-400" />“I I want”<span className="ml-auto text-slate-500">stutter</span></li>
                    <li className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-slate-500" />1.8 s silence<span className="ml-auto text-slate-500">dead air</span></li>
                  </ul>
                </div>
                <div className="lp-timeline">
                  <div className="flex items-center justify-between text-[10px] text-slate-400"><span>Raw take</span><span className="text-amber-200">→ finished edit</span></div>
                  <div className="lp-track mt-2"><b /><s /><b /><s className="lp-s2" /><b /><s className="lp-s3" /><b /></div>
                </div>
              </div>
              <p className="mt-3 text-center text-[11px] text-slate-600">Illustration</p>
            </div>
          </div>
        </section>

        {/* What Auto-Edit does */}
        <section id="auto-edit" className="mx-auto max-w-[1320px] scroll-mt-20 px-4 py-20 sm:px-7 sm:py-28">
          <div className="max-w-3xl">
            <p className="ui-eyebrow">Auto-Edit</p>
            <h2 className="mt-4 text-[34px] font-semibold leading-[1.06] tracking-[-.03em] sm:text-[48px]">The editor that <span className="ui-serif ui-grad-text">listens first.</span></h2>
            <p className="mt-5 max-w-2xl text-[16px] leading-relaxed text-slate-400">Most auto-editors just chop silence. OmniPulse reads what your video is trying to say, then edits for that — so the hook, the cuts and the suspense all serve the message.</p>
          </div>
          <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {AUTO_EDIT_STEPS.map((s, i) => (
              <article key={s.title} className="ui-card ui-card-interactive p-6">
                <div className="flex items-center justify-between"><span className="grid grid-cols-1 h-11 w-11 place-items-center rounded-xl border border-white/10 bg-white/[.04]"><s.icon className="h-5 w-5 text-violet-200" /></span><span className="font-mono text-[11px] text-slate-600">0{i + 1}</span></div>
                <h3 className="mt-6 text-[18px] font-semibold text-white">{s.title}</h3>
                <p className="mt-2 text-[14px] leading-relaxed text-slate-400">{s.text}</p>
              </article>
            ))}
          </div>
          <div className="mt-6 ui-card flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              <span className="grid grid-cols-1 h-11 w-11 shrink-0 place-items-center rounded-xl bg-amber-300 text-black"><SlidersHorizontal className="h-5 w-5" /></span>
              <div><p className="text-[16px] font-semibold text-white">You stay the director.</p><p className="mt-1 text-[14px] text-slate-400">Preview the edit live, rewrite the hook, drop a callout, switch the look, change the pace — then render. Want more control? Open the result in the Timeline Editor.</p></div>
            </div>
            <button onClick={() => onGetStarted('signup')} className="ui-btn ui-btn-signal shrink-0"><Wand2 />Try Auto-Edit</button>
          </div>
        </section>

        {/* Use cases */}
        <section id="use-cases" className="scroll-mt-20 border-y border-white/[.06] bg-white/[.015]">
          <div className="mx-auto max-w-[1320px] px-4 py-20 sm:px-7 sm:py-28">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div className="max-w-2xl"><p className="ui-eyebrow">Built for how you publish</p><h2 className="mt-4 text-[34px] font-semibold leading-[1.06] tracking-[-.03em] sm:text-[48px]">One studio. <span className="ui-serif ui-grad-text">Every kind of storyteller.</span></h2></div>
              <div className="ui-seg" role="tablist" aria-label="Use cases">
                {USE_CASES.map((u) => <button key={u.id} type="button" role="tab" aria-selected={useCase === u.id} aria-pressed={useCase === u.id} onClick={() => setUseCase(u.id)}>{u.label}</button>)}
              </div>
            </div>
            <div key={uc.id} className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] ui-rise">
              <div className="ui-hero p-7 sm:p-9">
                <uc.icon className="h-7 w-7 text-violet-200" />
                <h3 className="mt-6 text-[28px] font-semibold leading-tight text-white sm:text-[34px]">{uc.title}</h3>
                <p className="mt-3 text-[15px] leading-relaxed text-slate-300">{uc.text}</p>
                <button onClick={() => onGetStarted('signup')} className="mt-7 ui-btn ui-btn-primary">Start as a {uc.label.toLowerCase().replace(/s$/, '').replace(' & team', '')}<ArrowRight /></button>
              </div>
              <ul className="grid grid-cols-1 gap-3">
                {uc.points.map((p) => <li key={p} className="ui-card flex items-start gap-3 p-5 text-[15px] text-slate-200"><Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />{p}</li>)}
              </ul>
            </div>
          </div>
        </section>

        {/* The studio */}
        <section id="studio" className="mx-auto max-w-[1320px] scroll-mt-20 px-4 py-20 sm:px-7 sm:py-28">
          <div className="max-w-3xl"><p className="ui-eyebrow">The studio</p><h2 className="mt-4 text-[34px] font-semibold leading-[1.06] tracking-[-.03em] sm:text-[48px]">Four rooms. <span className="ui-serif ui-grad-text">Nothing duplicated.</span></h2><p className="mt-5 text-[16px] leading-relaxed text-slate-400">Instead of juggling an editing app, a captions app, a trends tool, a writing assistant and a scheduler, every step lives in one place — each tool exactly where you'd look for it.</p></div>
          <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ROOMS.map((r) => (
              <div key={r.name} className="ui-card p-6">
                <span className="grid grid-cols-1 h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-violet-500/30 to-orange-400/20 ring-1 ring-white/10"><r.icon className="h-5 w-5 text-white" /></span>
                <h3 className="mt-5 text-[20px] font-semibold text-white">{r.name}</h3>
                <ul className="mt-3 space-y-2 text-[14px] text-slate-300">{r.tools.map((t) => <li key={t} className="flex items-center gap-2"><span className="h-1 w-1 rounded-full bg-violet-300" />{t}</li>)}</ul>
              </div>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[{ icon: Radar, t: 'Trend-aware', d: 'Ideas and hashtags grounded in what is moving in your niche now.' }, { icon: Split, t: 'Test, don’t guess', d: 'Publish two hooks and keep the winner.' }, { icon: ShieldCheck, t: 'Private by default', d: 'Your uploads stay in your own private storage. Passwords are never shared with us.' }].map((x) => (
              <div key={x.t} className="ui-well flex items-start gap-3 p-5"><x.icon className="mt-0.5 h-5 w-5 shrink-0 text-violet-200" /><div><p className="text-[15px] font-semibold text-white">{x.t}</p><p className="mt-1 text-[13.5px] text-slate-400">{x.d}</p></div></div>
            ))}
          </div>
        </section>

        {SHOWCASE.length > 0 && (
          <section id="showcase" className="mx-auto max-w-[1320px] px-4 pb-20 sm:px-7 sm:pb-28">
            <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="ui-eyebrow">Showcase</p><h2 className="mt-3 text-[34px] font-semibold tracking-[-.03em]">Made with OmniPulse.</h2></div></div>
            <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{SHOWCASE.map((item) => <figure key={item.src} className="ui-card overflow-hidden"><video className="aspect-[9/14] w-full bg-black object-cover" src={item.src} poster={item.poster} controls playsInline preload="none" aria-label={item.title} /><figcaption className="flex items-center justify-between gap-2 p-4"><span className="text-sm font-semibold text-white">{item.title}</span><span className="ui-chip">{item.tag}</span></figcaption></figure>)}</div>
          </section>
        )}

        {/* Pricing */}
        <section id="pricing" className="mx-auto max-w-[1320px] scroll-mt-20 px-4 pb-20 sm:px-7 sm:pb-28">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div><p className="ui-eyebrow">Plans</p><h2 className="mt-3 text-[34px] font-semibold tracking-[-.03em] sm:text-[44px]">Pick your <span className="ui-serif ui-grad-text">studio size.</span></h2></div>
            <div className="ui-seg">{[false, true].map((value) => <button key={String(value)} type="button" onClick={() => setAnnual(value)} aria-pressed={annual === value}>{value ? `Yearly${saving > 0 ? ` · save ${saving}%` : ''}` : 'Monthly'}</button>)}</div>
          </div>
          <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-3">
            {plans.map((plan) => {
              const featured = plan.id === 'pro';
              return (
                <article key={plan.id} className={`ui-card flex flex-col p-7 ${featured ? '!border-violet-400/40 shadow-[0_30px_80px_-30px_rgba(155,107,255,.45)]' : ''}`}>
                  <div className="flex items-center justify-between gap-2"><h3 className="text-[18px] font-semibold text-white">{plan.name}</h3>{featured && <span className="ui-chip ui-chip-violet">Most chosen</span>}</div>
                  <p className="mt-6"><span className="text-[42px] font-semibold tracking-[-.03em] text-white ui-tabular">{plan.available ? formatMoney(annual ? plan.annual : plan.monthly, plan.currency) : 'Unavailable'}</span><span className="ml-1 text-sm text-slate-500">/month</span></p>
                  {annual && plan.available && <p className="mt-1 text-xs text-slate-500">Billed yearly</p>}
                  <ul className="my-7 space-y-3 text-[14px] text-slate-300">
                    <li className="flex gap-2"><Check className="h-5 w-5 shrink-0 text-emerald-400" />Auto-Edit for your own footage</li>
                    <li className="flex gap-2"><Check className="h-5 w-5 shrink-0 text-emerald-400" />{plan.secondsPerMonth || plan.videosPerMonth * 5} seconds of AI-generated video a month</li>
                    {plan.quality && <li className="flex gap-2"><Check className="h-5 w-5 shrink-0 text-emerald-400" />{plan.quality} AI video</li>}
                    <li className="flex gap-2"><Check className="h-5 w-5 shrink-0 text-emerald-400" />Up to {plan.channels} connected channels</li>
                    <li className="flex gap-2"><Check className="h-5 w-5 shrink-0 text-emerald-400" />Idea Lab, Trend Radar, scheduler and A/B Lab</li>
                  </ul>
                  <button onClick={() => onGetStarted('signup')} className={`mt-auto w-full ui-btn ${featured ? 'ui-btn-primary' : 'ui-btn-secondary'}`}>Choose {plan.name}<ArrowUpRight /></button>
                </article>
              );
            })}
            {!plans.length && <div className="col-span-full ui-card p-6 text-sm text-slate-400">Loading current plans…</div>}
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-4 pb-20 sm:px-7 sm:pb-28">
          <p className="ui-eyebrow">Good to know</p>
          <h2 className="mt-3 mb-8 text-[34px] font-semibold tracking-[-.03em]">Questions, answered.</h2>
          {FAQ.map(([question, answer], index) => (
            <div key={question} className="border-b border-white/[.08]">
              <button onClick={() => setOpen(open === index ? null : index)} aria-expanded={open === index} className="flex w-full items-center justify-between gap-4 py-5 text-left text-[15px] font-semibold text-white">{question}<ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open === index ? 'rotate-180 text-violet-300' : 'text-slate-500'}`} /></button>
              {open === index && <p className="max-w-2xl pb-5 text-[14.5px] leading-relaxed text-slate-400">{answer}</p>}
            </div>
          ))}
        </section>

        {/* Final CTA */}
        <section className="mx-auto max-w-[1320px] px-4 pb-16 sm:px-7 sm:pb-24">
          <div className="ui-hero flex flex-col items-start justify-between gap-6 p-8 sm:p-12 md:flex-row md:items-center">
            <div><h2 className="text-[32px] font-semibold leading-tight tracking-[-.03em] sm:text-[44px]">Your next post is already <span className="ui-serif ui-grad-text">on your phone.</span></h2><p className="mt-3 text-[15px] text-slate-300">Upload the take. Let OmniPulse do the rest. Approve, render, publish.</p></div>
            <button onClick={() => onGetStarted('signup')} className="ui-btn ui-btn-signal ui-btn-lg shrink-0"><Wand2 />Start creating</button>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[.06] px-4 py-10">
        <div className="mx-auto flex max-w-[1320px] flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div><div className="flex items-center gap-2.5"><img src="/omnipulse-mark.svg" alt="" className="h-8 w-8 rounded-lg" /><span className="font-semibold">OmniPulse AI</span></div><p className="mt-2 text-[13px] text-slate-500">Shoot it raw. Post it finished.</p></div>
          <div className="grid grid-cols-2 gap-x-12 gap-y-2 text-[13px] text-slate-400 sm:grid-cols-3">
            <a href="#auto-edit" className="hover:text-white">Auto-Edit</a><a href="#use-cases" className="hover:text-white">Use cases</a><a href="#pricing" className="hover:text-white">Pricing</a>
            <a href="/blog" className="hover:text-white">Blog</a><a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-white">Support</a><a href="#faq" className="hover:text-white">FAQ</a>
          </div>
        </div>
        <div className="mx-auto mt-8 flex max-w-[1320px] flex-wrap items-center justify-between gap-3 border-t border-white/[.06] pt-6 text-[12px] text-slate-500">
          <span>© {new Date().getFullYear()} {COMPANY}. All rights reserved.</span>
          <span><LegalLinks /></span>
        </div>
      </footer>
    </div>
  );
};
