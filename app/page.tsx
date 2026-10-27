"use client";

import Image from "next/image";
import { useEffect, useState, type CSSProperties } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { submitLead, type LeadFormState } from "./actions";

type Lang = "sl" | "en";
type CheckoutStatus = "success" | "cancelled" | "error" | null;

const copy = {
  sl: {
    nav: { how: "Kako deluje", pricing: "Cenik", contact: "Kontakt", cta: "Brezplačen posvet" },
    hero: {
      eyebrow: "AI sistem za povpraševanja",
      title: "Vsako povpraševanje odgovorjeno v minuti. Vsak dober lead v vašem koledarju.",
      subtitle:
        "JKM Growth postavi AI agenta, ki 24/7 sprejema povpraševanja s spletne strani, jih oceni, odgovori in rezervira sestanke — vi pa se ukvarjate samo s strankami, ki so pripravljene kupiti.",
      primary: "Začnite zdaj",
      secondary: "Oglejte si cenik",
      stats: [
        { value: "< 60 s", label: "odzivni čas" },
        { value: "24/7", label: "brez dopustov" },
        { value: "SL / EN", label: "dvojezično" },
      ],
      card: {
        title: "Novo povpraševanje",
        lead: "Marko K. · Ljubljana",
        message: "Zanima me prenova kopalnice, rad bi termin naslednji teden.",
        score: "Ocena",
        hot: "Vroč lead",
        booked: "Sestanek predlagan: tor 10:00",
      },
    },
    how: {
      title: "Kako deluje",
      subtitle: "Od prvega klika do potrjenega sestanka — brez ročnega dela.",
      steps: [
        {
          title: "Zajem",
          body: "Obrazci, e-pošta in spletna stran se povežejo v en vhod. Nobeno povpraševanje se ne izgubi.",
        },
        {
          title: "Kvalifikacija z AI",
          body: "AI oceni namero, proračun in nujnost ter v trenutku pripravi oseben odgovor.",
        },
        {
          title: "Rezervacija in obvestila",
          body: "Vroči leadi sprožijo takojšnje obvestilo, termini pa pristanejo na vaši nadzorni plošči.",
        },
      ],
    },
    pricing: {
      title: "Preprost, pregleden cenik",
      subtitle: "Enkratna postavitev in mesečno vzdrževanje. Brez skritih stroškov.",
      setup: {
        name: "Postavitev",
        period: "enkratno",
        desc: "Vse, kar potrebujete za zagon v dveh tednih.",
        features: [
          "Prilagojen AI agent za vaše storitve",
          "Povezava obrazcev in spletne strani",
          "Nadzorna plošča za leade in sestanke",
          "E-poštna obvestila za vroče leade",
        ],
      },
      retainer: {
        name: "Mesečni paket",
        period: "/ mesec",
        badge: "Priporočeno",
        desc: "Neprekinjeno delovanje, optimizacija in podpora.",
        features: [
          "Gostovanje in AI stroški vključeni",
          "Mesečna optimizacija odgovorov",
          "Prednostna podpora",
          "Mesečno poročilo o konverzijah",
        ],
      },
      summary: "Danes plačate €1.200, nato €200 mesečno. Odpoved kadarkoli.",
      button: "Nadaljuj na plačilo",
      secure: "Varno plačilo prek Stripe",
    },
    contact: {
      title: "Pogovorimo se",
      subtitle:
        "Opišite svoje podjetje in izzive. Odgovorimo v nekaj minutah — preizkusite naš sistem kar na sebi.",
      name: "Ime in priimek",
      email: "E-pošta",
      phone: "Telefon (neobvezno)",
      company: "Podjetje (neobvezno)",
      message: "Kako vam lahko pomagamo?",
      messagePlaceholder: "Npr. dobimo 40 povpraševanj na mesec, a jih polovica ostane brez odgovora…",
      submit: "Pošlji povpraševanje",
      sending: "Pošiljam…",
      success: "Hvala! Vaše povpraševanje smo prejeli in se vam oglasimo v kratkem.",
      invalid: "Prosimo, izpolnite ime, veljaven e-naslov in sporočilo.",
      server: "Prišlo je do napake. Poskusite znova ali nam pišite po e-pošti.",
    },
    checkout: {
      success: "Plačilo uspešno! Hvala za zaupanje — v 24 urah vas kontaktiramo za začetek.",
      cancelled: "Plačilo je bilo preklicano. Ko boste pripravljeni, ste dobrodošli nazaj.",
      error: "Plačila trenutno ni bilo mogoče začeti. Poskusite znova ali nas kontaktirajte.",
    },
    footer: "Vse pravice pridržane.",
  },
  en: {
    nav: { how: "How it works", pricing: "Pricing", contact: "Contact", cta: "Free consultation" },
    hero: {
      eyebrow: "AI lead system",
      title: "Every inquiry answered in a minute. Every good lead in your calendar.",
      subtitle:
        "JKM Growth sets up an AI agent that captures website inquiries 24/7, scores them, replies and books meetings — so you only spend time on customers ready to buy.",
      primary: "Get started",
      secondary: "See pricing",
      stats: [
        { value: "< 60 s", label: "response time" },
        { value: "24/7", label: "never off" },
        { value: "SL / EN", label: "bilingual" },
      ],
      card: {
        title: "New inquiry",
        lead: "Marko K. · Ljubljana",
        message: "I'm interested in a bathroom renovation, ideally a meeting next week.",
        score: "Score",
        hot: "Hot lead",
        booked: "Meeting proposed: Tue 10:00",
      },
    },
    how: {
      title: "How it works",
      subtitle: "From first click to confirmed meeting — no manual work.",
      steps: [
        {
          title: "Capture",
          body: "Forms, email and your website feed one inbox. No inquiry slips through.",
        },
        {
          title: "AI qualification",
          body: "AI scores intent, budget and urgency and drafts a personal reply instantly.",
        },
        {
          title: "Booking & alerts",
          body: "Hot leads trigger instant alerts, and meetings land on your dashboard.",
        },
      ],
    },
    pricing: {
      title: "Simple, transparent pricing",
      subtitle: "One-time setup plus a monthly retainer. No hidden costs.",
      setup: {
        name: "Setup",
        period: "one-time",
        desc: "Everything you need to go live in two weeks.",
        features: [
          "AI agent tailored to your services",
          "Form and website integration",
          "Lead and meeting dashboard",
          "Email alerts for hot leads",
        ],
      },
      retainer: {
        name: "Monthly retainer",
        period: "/ month",
        badge: "Recommended",
        desc: "Continuous operation, optimization and support.",
        features: [
          "Hosting and AI costs included",
          "Monthly reply optimization",
          "Priority support",
          "Monthly conversion report",
        ],
      },
      summary: "€1,200 due today, then €200 per month. Cancel anytime.",
      button: "Continue to payment",
      secure: "Secure payment via Stripe",
    },
    contact: {
      title: "Let's talk",
      subtitle:
        "Tell us about your business and challenges. We'll reply within minutes — try our system on yourself.",
      name: "Full name",
      email: "Email",
      phone: "Phone (optional)",
      company: "Company (optional)",
      message: "How can we help?",
      messagePlaceholder: "E.g. we get 40 inquiries a month but half of them never get a reply…",
      submit: "Send inquiry",
      sending: "Sending…",
      success: "Thank you! We've received your inquiry and will be in touch shortly.",
      invalid: "Please fill in your name, a valid email and a message.",
      server: "Something went wrong. Please try again or email us.",
    },
    checkout: {
      success: "Payment successful! Thank you — we'll contact you within 24 hours to get started.",
      cancelled: "Payment was cancelled. Come back whenever you're ready.",
      error: "We couldn't start the payment right now. Please try again or contact us.",
    },
    footer: "All rights reserved.",
  },
} as const;

type Copy = (typeof copy)[Lang];

function Logo({ src, priority = false }: { src: "/logo.png" | "/logo-white.png"; priority?: boolean }) {
  // The artwork is 3:1 with the "JKM Growth Systems" wordmark baked in, so no text label is needed.
  return (
    <a
      href="#top"
      className="-my-1 flex shrink-0 items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
    >
      <Image src={src} alt="JKM Growth Systems" width={2172} height={724} priority={priority} className="h-11 w-auto sm:h-12" />
    </a>
  );
}

function LangToggle({ lang, onChange }: { lang: Lang; onChange: (lang: Lang) => void }) {
  return (
    <div className="inline-flex rounded-full bg-zinc-900 p-0.5 ring-1 ring-zinc-800" role="group" aria-label="Language">
      {(["sl", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => onChange(l)}
          aria-pressed={lang === l}
          className={`rounded-full px-3 py-1 text-xs font-semibold uppercase transition-colors ${
            lang === l ? "bg-emerald-500 text-zinc-950" : "text-zinc-400 hover:text-zinc-100"
          }`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

function SectionHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <h2 className="text-balance text-3xl font-semibold tracking-tight text-zinc-50 sm:text-4xl">{title}</h2>
      <p className="mt-3 text-pretty text-zinc-400">{subtitle}</p>
    </div>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M16.7 5.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4L8 12.6l7.3-7.3a1 1 0 0 1 1.4 0Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

/** Staggers a `motion-safe:animate-fade-up` entrance; reduced-motion users see content immediately. */
const delay = (ms: number): CSSProperties => ({ animationDelay: `${ms}ms` });

function HeroCard({ t }: { t: Copy["hero"]["card"] }) {
  return (
    <div className="relative motion-safe:animate-fade-up" style={delay(200)}>
      {/* Ambient halo behind the glass */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-6 rounded-[2rem] bg-gradient-to-tr from-cyan-500/20 via-teal-400/10 to-blue-500/20 blur-3xl motion-safe:animate-glow"
      />
      <div className="relative motion-safe:animate-float">
        <div className="group/card transition-transform duration-300 ease-out hover:-translate-y-1 hover:scale-[1.01] motion-reduce:transition-none motion-reduce:hover:transform-none">
          <div className="relative overflow-hidden rounded-2xl border border-zinc-800/60 bg-zinc-900/40 p-5 shadow-[0_0_50px_-12px_rgba(6,182,212,0.15)] backdrop-blur-xl transition-[border-color,box-shadow] duration-300 group-hover/card:border-cyan-500/30 group-hover/card:shadow-[0_0_60px_-10px_rgba(6,182,212,0.3)] sm:p-6">
            {/* Top sheen */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-white/[0.07] to-transparent"
            />
            <div className="relative flex items-center justify-between motion-safe:animate-fade-up" style={delay(450)}>
              <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">{t.title}</span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/10 px-2 py-0.5 text-xs font-medium text-orange-300 ring-1 ring-inset ring-orange-500/30">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75 motion-safe:animate-ping" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-orange-400" />
                </span>
                {t.hot}
              </span>
            </div>
            <div className="relative mt-4 flex items-center gap-3 motion-safe:animate-fade-up" style={delay(600)}>
              <span
                aria-hidden="true"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-emerald-400 text-sm font-semibold text-zinc-950"
              >
                MK
              </span>
              <p className="text-sm font-medium text-zinc-100">{t.lead}</p>
            </div>
            <p
              className="relative mt-3 rounded-xl bg-white/[0.04] p-3 text-sm text-zinc-300 ring-1 ring-inset ring-white/10 motion-safe:animate-fade-up"
              style={delay(750)}
            >
              “{t.message}”
            </p>
            <div className="relative mt-4 motion-safe:animate-fade-up" style={delay(900)}>
              <div className="flex justify-between text-xs text-zinc-400">
                <span>{t.score}</span>
                <span className="font-mono text-zinc-200">92 / 100</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className="relative h-full w-[92%] origin-left overflow-hidden rounded-full bg-gradient-to-r from-blue-500 via-cyan-400 to-emerald-400 shadow-[0_0_12px_rgba(34,211,238,0.6)] motion-safe:animate-grow">
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-r from-transparent via-white/50 to-transparent motion-safe:animate-shimmer motion-reduce:hidden"
                  />
                </div>
              </div>
            </div>
            <div
              className="relative mt-4 flex items-center gap-2 rounded-xl bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300 ring-1 ring-inset ring-emerald-500/25 motion-safe:animate-fade-up"
              style={delay(1100)}
            >
              <CheckIcon />
              {t.booked}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function PriceCard({
  name,
  price,
  period,
  desc,
  features,
  badge,
}: {
  name: string;
  price: string;
  period: string;
  desc: string;
  features: readonly string[];
  badge?: string;
}) {
  const body = (
    <>
      <h3 className="text-lg font-semibold text-zinc-50">{name}</h3>
      <p className="mt-1 text-sm text-zinc-400">{desc}</p>
      <p className="mt-6 flex items-baseline gap-2">
        <span
          className={`text-4xl font-semibold tracking-tight ${
            badge ? "bg-gradient-to-r from-cyan-300 via-teal-300 to-blue-400 bg-clip-text text-transparent" : "text-zinc-50"
          }`}
        >
          {price}
        </span>
        <span className="text-sm text-zinc-400">{period}</span>
      </p>
      <ul className="mt-6 space-y-3 text-sm text-zinc-300">
        {features.map((f) => (
          <li key={f} className="flex gap-2.5">
            <CheckIcon />
            {f}
          </li>
        ))}
      </ul>
    </>
  );

  if (!badge) {
    return (
      <div className="relative flex flex-col rounded-2xl border border-zinc-800/60 bg-zinc-900/40 p-6 backdrop-blur-xl transition-all duration-300 ease-out hover:-translate-y-1 hover:border-zinc-700/80 motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:p-8">
        {body}
      </div>
    );
  }

  return (
    <div className="group relative transition-all duration-300 ease-out hover:-translate-y-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
      {/* Ambient gradient glow, brightens on hover */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-3 rounded-[1.75rem] bg-gradient-to-r from-cyan-500 via-teal-500 to-blue-500 opacity-20 blur-2xl transition-opacity duration-300 ease-out group-hover:opacity-40"
      />
      {/* Active 1px gradient border: the gradient pans and the glow breathes */}
      <div className="relative h-full rounded-2xl bg-gradient-to-r from-cyan-500 via-teal-500 to-blue-500 bg-[length:200%_200%] p-[1px] shadow-[0_0_30px_-5px_rgba(20,184,166,0.3)] motion-safe:animate-[gradient-pan_8s_ease_infinite,border-glow_4s_ease-in-out_infinite]">
        <div className="relative flex h-full flex-col rounded-[15px] bg-zinc-950/95 p-6 backdrop-blur-xl sm:p-8">
          <span className="absolute -top-3 left-6 rounded-full bg-gradient-to-r from-cyan-400 via-teal-400 to-blue-400 px-3 py-0.5 text-xs font-semibold text-zinc-950 shadow-[0_0_20px_rgba(20,184,166,0.5)]">
            {badge}
          </span>
          {body}
        </div>
      </div>
    </div>
  );
}

const inputClass =
  "mt-1.5 block w-full rounded-lg border-0 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-100 ring-1 ring-inset ring-zinc-800 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-emerald-500";

function SubmitButton({ t }: { t: Copy["contact"] }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded-lg bg-emerald-500 px-4 py-3 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:cursor-wait disabled:opacity-60"
    >
      {pending ? t.sending : t.submit}
    </button>
  );
}

function LeadForm({ t, lang }: { t: Copy["contact"]; lang: Lang }) {
  const [state, formAction] = useFormState<LeadFormState, FormData>(submitLead, { status: "idle" });

  if (state.status === "success") {
    return (
      <div className="flex items-start gap-3 rounded-2xl bg-emerald-500/10 p-6 text-emerald-200 ring-1 ring-inset ring-emerald-500/30">
        <CheckIcon />
        <p>{t.success}</p>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4 rounded-2xl bg-zinc-900/60 p-6 ring-1 ring-zinc-800 sm:p-8">
      <input type="hidden" name="lang" value={lang} />
      {/* Honeypot for bots; hidden from people and assistive tech. */}
      <div className="hidden" aria-hidden="true">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium text-zinc-300">
          {t.name}
          <input name="name" required autoComplete="name" className={inputClass} />
        </label>
        <label className="block text-sm font-medium text-zinc-300">
          {t.email}
          <input name="email" type="email" required autoComplete="email" className={inputClass} />
        </label>
        <label className="block text-sm font-medium text-zinc-300">
          {t.phone}
          <input name="phone" type="tel" autoComplete="tel" className={inputClass} />
        </label>
        <label className="block text-sm font-medium text-zinc-300">
          {t.company}
          <input name="company" autoComplete="organization" className={inputClass} />
        </label>
      </div>
      <label className="block text-sm font-medium text-zinc-300">
        {t.message}
        <textarea
          name="message"
          required
          rows={5}
          maxLength={5000}
          placeholder={t.messagePlaceholder}
          className={inputClass}
        />
      </label>
      {state.status === "error" && (
        <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-300 ring-1 ring-inset ring-rose-500/30">
          {state.error === "invalid" ? t.invalid : t.server}
        </p>
      )}
      <SubmitButton t={t} />
    </form>
  );
}

export default function Home() {
  const [lang, setLang] = useState<Lang>("sl");
  const [checkout, setCheckout] = useState<CheckoutStatus>(null);
  const t = copy[lang];

  useEffect(() => {
    try {
      const saved = localStorage.getItem("lang");
      if (saved === "sl" || saved === "en") setLang(saved);
    } catch {}
    const status = new URLSearchParams(window.location.search).get("checkout");
    if (status === "success" || status === "cancelled" || status === "error") setCheckout(status);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const changeLang = (l: Lang) => {
    setLang(l);
    try {
      localStorage.setItem("lang", l);
    } catch {}
  };

  return (
    <div id="top" className="relative isolate min-h-screen overflow-x-hidden bg-obsidian text-zinc-100">
      {/* Fixed ambient glow that stays put while the page scrolls */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-cyan-900/30 via-zinc-950/80 to-zinc-950" />
        <div className="absolute -bottom-40 -right-40 h-[32rem] w-[32rem] rounded-full bg-[radial-gradient(circle,_var(--tw-gradient-stops))] from-teal-900/20 to-transparent blur-3xl" />
      </div>

      <header className="sticky top-0 z-30 border-b border-zinc-800/40 bg-zinc-950/70 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
          <Logo src="/logo.png" priority />
          <nav className="hidden items-center gap-1 text-sm text-zinc-400 md:flex">
            {(["how", "pricing", "contact"] as const).map((id) => (
              <a
                key={id}
                href={`#${id}`}
                className="group relative rounded-md px-3 py-1.5 transition-colors duration-200 hover:text-zinc-50"
              >
                {t.nav[id]}
                <span
                  aria-hidden="true"
                  className="absolute inset-x-3 -bottom-px h-px origin-left scale-x-0 bg-gradient-to-r from-cyan-400 to-teal-400 transition-transform duration-300 ease-out group-hover:scale-x-100"
                />
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-3">
            <LangToggle lang={lang} onChange={changeLang} />
            <a
              href="#contact"
              className="hidden rounded-full bg-zinc-100 px-4 py-1.5 text-sm font-semibold text-zinc-950 shadow-[0_0_0_0_rgba(6,182,212,0)] transition-all duration-300 ease-out hover:bg-white hover:shadow-[0_0_24px_-4px_rgba(6,182,212,0.6)] sm:inline-block"
            >
              {t.nav.cta}
            </a>
          </div>
        </div>
      </header>

      {checkout && (
        <div
          role="status"
          className={`border-b px-4 py-3 text-center text-sm ${
            checkout === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : checkout === "cancelled"
                ? "border-zinc-800 bg-zinc-900 text-zinc-300"
                : "border-rose-500/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          {t.checkout[checkout]}
        </div>
      )}

      <main>
        {/* Hero */}
        <section className="relative">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute -top-40 left-1/2 h-[480px] w-[min(56rem,100%)] -translate-x-1/2 rounded-full bg-gradient-to-tr from-cyan-600/20 via-teal-500/10 to-blue-600/20 blur-3xl motion-safe:animate-glow" />
            <div className="absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_70%)]" />
          </div>
          <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[1.2fr_1fr] lg:py-28">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-white/5 px-3 py-1 text-xs font-medium text-emerald-300 ring-1 ring-inset ring-white/10 backdrop-blur motion-safe:animate-fade-up">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 motion-safe:animate-pulse" />
                {t.hero.eyebrow}
              </span>
              <h1
                className="mt-6 text-balance bg-gradient-to-b from-white via-zinc-100 to-zinc-400 bg-clip-text text-4xl font-semibold tracking-tight text-transparent motion-safe:animate-fade-up sm:text-5xl lg:text-6xl"
                style={delay(100)}
              >
                {t.hero.title}
              </h1>
              <p className="mt-6 max-w-xl text-pretty text-lg text-zinc-400 motion-safe:animate-fade-up" style={delay(200)}>
                {t.hero.subtitle}
              </p>
              <div className="mt-8 flex flex-wrap gap-3 motion-safe:animate-fade-up" style={delay(300)}>
                <a
                  href="#contact"
                  className="group relative inline-flex items-center gap-2 overflow-hidden rounded-lg bg-gradient-to-r from-blue-500 via-cyan-400 to-emerald-400 px-5 py-3 text-sm font-semibold text-zinc-950 shadow-[0_0_30px_-6px_rgba(34,211,238,0.6)] transition-shadow duration-300 hover:shadow-[0_0_40px_-4px_rgba(34,211,238,0.8)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
                >
                  {t.hero.primary}
                  <span aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none">
                    →
                  </span>
                </a>
                <a
                  href="#pricing"
                  className="rounded-lg bg-white/5 px-5 py-3 text-sm font-semibold text-zinc-100 ring-1 ring-inset ring-white/15 backdrop-blur transition-colors duration-200 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                >
                  {t.hero.secondary}
                </a>
              </div>
              <dl
                className="mt-10 grid max-w-md grid-cols-3 divide-x divide-white/10 rounded-xl bg-white/[0.03] py-3 ring-1 ring-inset ring-white/10 backdrop-blur motion-safe:animate-fade-up"
                style={delay(400)}
              >
                {t.hero.stats.map((s) => (
                  <div key={s.label} className="flex flex-col-reverse px-4">
                    <dt className="text-xs text-zinc-400">{s.label}</dt>
                    <dd className="mb-1 font-mono text-lg font-semibold text-zinc-100">{s.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <HeroCard t={t.hero.card} />
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-16 border-t border-zinc-800/40 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionHeading title={t.how.title} subtitle={t.how.subtitle} />
            <ol className="mt-12 grid gap-6 md:grid-cols-3">
              {t.how.steps.map((step, i) => (
                <li key={step.title} className="rounded-2xl bg-zinc-900/60 p-6 ring-1 ring-zinc-800">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 font-mono text-sm font-semibold text-emerald-300 ring-1 ring-inset ring-emerald-500/30">
                    {i + 1}
                  </span>
                  <h3 className="mt-4 font-semibold text-zinc-50">{step.title}</h3>
                  <p className="mt-2 text-sm text-zinc-400">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="scroll-mt-16 border-t border-zinc-800/40 py-20 sm:py-24">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <SectionHeading title={t.pricing.title} subtitle={t.pricing.subtitle} />
            <div className="mt-12 grid gap-8 md:grid-cols-2 md:gap-6">
              <PriceCard
                name={t.pricing.setup.name}
                price="€1.000"
                period={t.pricing.setup.period}
                desc={t.pricing.setup.desc}
                features={t.pricing.setup.features}
              />
              <PriceCard
                name={t.pricing.retainer.name}
                price="€200"
                period={t.pricing.retainer.period}
                desc={t.pricing.retainer.desc}
                features={t.pricing.retainer.features}
                badge={t.pricing.retainer.badge}
              />
            </div>
            <form
              action="/api/checkout"
              method="POST"
              className="mt-6 flex flex-col items-center justify-between gap-4 rounded-2xl bg-zinc-900/60 p-6 ring-1 ring-zinc-800 sm:flex-row"
            >
              <input type="hidden" name="lang" value={lang} />
              <div>
                <p className="text-sm text-zinc-200">{t.pricing.summary}</p>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-zinc-500">
                  <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
                    <path
                      fillRule="evenodd"
                      d="M10 1a4.5 4.5 0 0 0-4.5 4.5V8H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-.5V5.5A4.5 4.5 0 0 0 10 1Zm3 7V5.5a3 3 0 1 0-6 0V8h6Z"
                      clipRule="evenodd"
                    />
                  </svg>
                  {t.pricing.secure}
                </p>
              </div>
              <button
                type="submit"
                className="w-full shrink-0 rounded-lg bg-emerald-500 px-6 py-3 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 sm:w-auto"
              >
                {t.pricing.button} →
              </button>
            </form>
          </div>
        </section>

        {/* Contact / lead form */}
        <section id="contact" className="scroll-mt-16 border-t border-zinc-800/40 py-20 sm:py-24">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <SectionHeading title={t.contact.title} subtitle={t.contact.subtitle} />
            <div className="mt-12">
              <LeadForm t={t.contact} lang={lang} />
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-800/40 bg-zinc-950/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 px-4 py-10 text-sm sm:flex-row sm:px-6">
          <Logo src="/logo-white.png" />
          <nav className="flex gap-6 text-zinc-300">
            <a href="#how" className="transition-colors hover:text-white">{t.nav.how}</a>
            <a href="#pricing" className="transition-colors hover:text-white">{t.nav.pricing}</a>
            <a href="#contact" className="transition-colors hover:text-white">{t.nav.contact}</a>
          </nav>
          <p className="text-zinc-300">
            © {new Date().getFullYear()} <span className="font-medium text-white">JKM Growth</span>. {t.footer}
          </p>
        </div>
      </footer>
    </div>
  );
}
