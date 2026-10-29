"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { MotionConfig, motion, type Variants } from "framer-motion";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  Activity,
  ArrowRight,
  CalendarCheck,
  Check,
  Database,
  Filter,
  Lock,
  Menu,
  Mail,
  Radar,
  Send,
  ShieldCheck,
  Server,
  Target,
  X,
  type LucideIcon,
} from "lucide-react";
import { checkoutEnabled } from "@/lib/checkout";
import { leadFormEnabled, type LeadFormState } from "@/lib/lead-form";
import { submitLead } from "./actions";

gsap.registerPlugin(ScrollTrigger);

type CheckoutStatus = "success" | "cancelled" | "error" | null;

// Section ids are kept as they were so existing links still work.
const nav = [
  { href: "#solutions", label: "What we do" },
  { href: "#engine", label: "How it works" },
  { href: "#pricing", label: "Pricing" },
  { href: "#audit", label: "Request a call" },
] as const;

// Pain points the service addresses. Deliberately free of statistics.
const painPoints = [
  {
    tag: "Referrals",
    title: "Most new clients come from referrals",
    body: "Referrals bring good clients, but you can't predict when the next one will arrive or plan growth around them.",
  },
  {
    tag: "Hiring",
    title: "A salesperson is a big commitment",
    body: "Hiring means a full salary, recruitment time and months of ramp-up before the first meeting appears in the diary.",
  },
  {
    tag: "Time",
    title: "Outbound falls to the founder",
    body: "You built an MSP to solve technical problems. Writing cold emails and chasing replies is the work that keeps slipping.",
  },
] as const;

// Process commitments only; no compliance certifications or integrations are claimed.
const ribbon: { icon: LucideIcon; label: string }[] = [
  { icon: Server, label: "Built for UK MSPs" },
  { icon: Mail, label: "Researched, plain-English emails" },
  { icon: ShieldCheck, label: "Every reply read by a person" },
  { icon: Radar, label: "Opt-out requests honoured" },
  { icon: CalendarCheck, label: "Calls booked into your diary" },
];

const pillars: { icon: LucideIcon; tag: string; title: string; body: string; points: string[] }[] = [
  {
    icon: Database,
    tag: "01 / Research",
    title: "Finding the right businesses",
    body: "We agree your ideal client with you, then build a list of UK businesses that match it by sector, region and size, and identify the person who signs off IT spend.",
    points: ["Ideal client profile agreed with you", "Decision-makers identified by role", "Email addresses checked before anyone is contacted"],
  },
  {
    icon: Send,
    tag: "02 / Outreach",
    title: "Relevant, researched outreach",
    body: "Short, plain-English emails that refer to something real about each business, sent from dedicated domains so your main email domain is never put at risk.",
    points: ["Dedicated, warmed-up sending domains", "A researched opening line for each prospect", "Follow-ups stop when someone replies or opts out"],
  },
  {
    icon: Filter,
    tag: "03 / Replies",
    title: "Replies handled, calls booked",
    body: "We read every reply, answer questions, screen out poor-fit enquiries and offer interested prospects a time in your diary. Anything sensitive is checked by a person before it is sent.",
    points: ["Poor-fit enquiries screened out", "Prompt, courteous replies in your tone", "Introductory calls arranged at times that suit you"],
  },
];

const engine = [
  { step: "Research", body: "We agree your ideal client, then build a list of UK businesses that match it." },
  { step: "Verify", body: "Contacts are checked and poor-fit businesses removed before anyone is emailed." },
  { step: "Contact", body: "Short, relevant emails go out from dedicated domains on a steady schedule." },
  { step: "Respond", body: "We read every reply, answer questions and stop follow-ups when someone responds." },
  { step: "Book", body: "Interested prospects choose a time in your diary, with notes on who they are." },
];

const setupFeatures = [
  "Dedicated sending domains & inbox warm-up",
  "Ideal client profile: UK decision-makers you want to reach",
  "Reply handling and booking process agreed with you",
  "Email copy and follow-ups written by us, approved by you",
  "First emails sent once domains are warmed up, usually within three weeks",
];

const retainerFeatures = [
  "Continuous prospecting & list refresh",
  "Campaigns run and monitored every working day",
  "Reply handling & prospect screening",
  "Regular testing of messaging and targeting",
  "Monthly report: businesses contacted, replies and calls booked",
];

const checkoutMessages = {
  success: "Payment received. Thank you — we'll be in touch within 24 hours to begin onboarding.",
  cancelled: "Payment was cancelled. Come back whenever you're ready.",
  error: "We couldn't start the payment just now. Please try again, or request a call below.",
} as const;

const legal = [
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms of Service" },
  { href: "/cookies", label: "Cookie Policy" },
] as const;

/* ---------- Motion ---------- */

const ease = [0.22, 1, 0.36, 1] as const;

const stagger: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.12 } },
};

const rise: Variants = {
  hidden: { opacity: 0, y: 32 },
  show: { opacity: 1, y: 0, transition: { duration: 0.8, ease } },
};

/** Grid that staggers its <Rise> children in once it scrolls into view. */
function RevealGrid({ className, children, as = "div" }: { className?: string; children: ReactNode; as?: "div" | "ol" }) {
  const Comp = as === "ol" ? motion.ol : motion.div;
  return (
    <Comp className={className} variants={stagger} initial="hidden" whileInView="show" viewport={{ once: true, margin: "-80px" }}>
      {children}
    </Comp>
  );
}

/* ---------- Primitives ---------- */

function Logo({ src, priority = false }: { src: "/logo.png" | "/logo-white.png"; priority?: boolean }) {
  // The artwork is 3:1 with the "JKM Growth Systems" wordmark baked in, so no text label is needed.
  return (
    <a
      href="#top"
      className="-my-1 flex shrink-0 items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
    >
      <Image src={src} alt="JKM Growth Systems" width={2172} height={724} priority={priority} className="h-10 w-auto sm:h-11" />
    </a>
  );
}

function MonoTag({ children }: { children: ReactNode }) {
  return <span className="font-mono text-xs font-medium uppercase tracking-[0.2em] text-teal-300">{children}</span>;
}

function SectionHeading({ tag, title, subtitle }: { tag: string; title: string; subtitle: string }) {
  return (
    <div data-reveal className="mx-auto max-w-2xl text-center">
      <MonoTag>[ {tag} ]</MonoTag>
      <h2 className="mt-4 text-balance text-3xl font-semibold tracking-tight text-zinc-50 sm:text-4xl">{title}</h2>
      <p className="mt-4 text-pretty text-zinc-400">{subtitle}</p>
    </div>
  );
}

function CheckItem({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <Check className="mt-0.5 h-4 w-4 shrink-0 text-teal-400" strokeWidth={2.5} aria-hidden="true" />
      {children}
    </li>
  );
}

/* ---------- Hero widget ---------- */

// Illustrative only: shows how a campaign is structured, not live data or client results.
function OpsWidget() {
  const rows = [
    { icon: Target, label: "Prospects", value: <>UK businesses · 10–100 staff</> },
    { icon: Mail, label: "Channel", value: <span className="text-teal-300">Researched email</span> },
    { icon: ShieldCheck, label: "Replies", value: <span className="text-emerald-300">Read by a person</span> },
  ];
  const stages = ["Research", "Outreach", "Replies", "Booked"];

  return (
    <div data-hero-widget className="relative">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-6 rounded-[2rem] bg-gradient-to-tr from-cyan-500/20 via-teal-400/10 to-blue-500/20 blur-3xl"
      />
      <div className="relative overflow-hidden rounded-2xl border border-zinc-800/60 bg-zinc-900/50 shadow-[0_0_60px_-15px_rgba(20,184,166,0.25)] backdrop-blur-xl">
        <div className="flex items-center justify-between border-b border-zinc-800/60 px-5 py-3">
          <span className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-zinc-400">
            <Activity className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
            Example campaign
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-500/10 px-2 py-0.5 font-mono text-[11px] text-zinc-300 ring-1 ring-inset ring-zinc-500/30">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-400" aria-hidden="true" />
            ILLUSTRATIVE
          </span>
        </div>

        <dl className="divide-y divide-zinc-800/60">
          {rows.map(({ icon: Icon, label, value }) => (
            <div key={label} data-metric className="flex items-center justify-between gap-4 px-5 py-4">
              <dt className="flex items-center gap-2.5 text-sm text-zinc-400">
                <Icon className="h-4 w-4 text-zinc-500" aria-hidden="true" />
                {label}
              </dt>
              <dd className="text-right font-mono text-sm font-semibold text-zinc-100">{value}</dd>
            </div>
          ))}
        </dl>

        <div className="border-t border-zinc-800/60 px-5 py-4">
          <p className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">Campaign stages</p>
          <ol className="mt-3 grid grid-cols-4 gap-2">
            {stages.map((s) => (
              <li key={s} data-metric>
                <div className="h-1 overflow-hidden rounded-full bg-zinc-800">
                  <div data-bar className="h-full origin-left rounded-full bg-gradient-to-r from-cyan-500 via-teal-500 to-blue-500" />
                </div>
                <p className="mt-2 truncate text-[11px] text-zinc-400">{s}</p>
              </li>
            ))}
          </ol>
        </div>

        <div className="border-t border-zinc-800/60 bg-zinc-950/60 px-5 py-3 font-mono text-[11px] leading-relaxed text-zinc-400">
          <p data-metric>
            <span className="text-teal-400">›</span> Reply reviewed · Operations Director, 40-staff firm, Leeds
          </p>
          <p data-metric>
            <span className="text-teal-400">›</span> Introductory call booked · Thu 10:00 UK time
          </p>
          <p data-metric className="mt-2 text-zinc-300">Illustrative example, not live data or client results.</p>
        </div>
      </div>
    </div>
  );
}

/* ---------- Pricing ---------- */

function SetupCard() {
  return (
    <motion.div
      variants={rise}
      className="flex flex-col rounded-2xl border border-zinc-800/60 bg-zinc-900/40 p-6 backdrop-blur-xl transition-[transform,border-color] duration-300 ease-out hover:-translate-y-1 hover:border-zinc-700 motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:p-8"
    >
      <MonoTag>One-time</MonoTag>
      <h3 className="mt-3 text-lg font-semibold text-zinc-50">Setup</h3>
      <p className="mt-1 text-sm text-zinc-400">Turnkey infrastructure & campaign launch.</p>
      <p className="mt-6 flex items-baseline gap-2">
        <span className="text-4xl font-semibold tracking-tight text-zinc-50">€1,000</span>
        <span className="text-sm text-zinc-400">setup</span>
      </p>
      <ul className="mt-6 space-y-3 text-sm text-zinc-300">
        {setupFeatures.map((f) => (
          <CheckItem key={f}>{f}</CheckItem>
        ))}
      </ul>
    </motion.div>
  );
}

function RetainerCard() {
  return (
    <motion.div variants={rise} className="group relative">
      <div className="relative h-full transition-transform duration-300 ease-out group-hover:-translate-y-2 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-3 rounded-[1.75rem] bg-gradient-to-r from-cyan-500 via-teal-500 to-blue-500 opacity-20 blur-2xl transition-opacity duration-300 group-hover:opacity-40"
        />
        {/* Active 1px gradient border: pans and breathes */}
        <div className="relative h-full rounded-2xl bg-gradient-to-r from-cyan-500 via-teal-500 to-blue-500 bg-[length:200%_200%] p-px motion-safe:animate-[gradient-pan_8s_ease_infinite,border-glow_4s_ease-in-out_infinite]">
          <div className="relative flex h-full flex-col rounded-[15px] bg-zinc-950/95 p-6 sm:p-8">
            <span className="absolute -top-3 left-6 rounded-full bg-gradient-to-r from-cyan-400 via-teal-400 to-blue-400 px-3 py-0.5 text-xs font-semibold text-zinc-950">
              Recommended
            </span>
            <MonoTag>Monthly</MonoTag>
            <h3 className="mt-3 text-lg font-semibold text-zinc-50">Execution Retainer</h3>
            <p className="mt-1 text-sm text-zinc-400">We run, optimise and report on your engine every day.</p>
            <p className="mt-6 flex items-baseline gap-2">
              <span className="bg-gradient-to-r from-cyan-300 via-teal-300 to-blue-400 bg-clip-text text-4xl font-semibold tracking-tight text-transparent">
                €200
              </span>
              <span className="text-sm text-zinc-400">/ month</span>
            </p>
            <ul className="mt-6 space-y-3 text-sm text-zinc-300">
              {retainerFeatures.map((f) => (
                <CheckItem key={f}>{f}</CheckItem>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

/* ---------- Audit form ---------- */

const inputClass =
  "mt-1.5 block w-full rounded-lg border-0 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-100 ring-1 ring-inset ring-zinc-800 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-teal-500";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded-lg bg-gradient-to-r from-cyan-500 via-teal-500 to-blue-500 px-4 py-3 text-sm font-semibold text-zinc-950 transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
    >
      {pending ? "Sending…" : "Request a call"}
    </button>
  );
}

function AuditForm() {
  const [state, formAction] = useFormState<LeadFormState, FormData>(submitLead, { status: "idle" });

  if (state.status === "success") {
    return (
      <div className="flex items-start gap-3 rounded-2xl bg-teal-500/10 p-6 text-teal-100 ring-1 ring-inset ring-teal-500/30">
        <Check className="mt-0.5 h-5 w-5 shrink-0 text-teal-300" aria-hidden="true" />
        <p>Thank you. We&apos;ve received your request and will be in touch within one working day to arrange a call.</p>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4 rounded-2xl border border-zinc-800/60 bg-zinc-900/50 p-6 backdrop-blur-xl sm:p-8">
      <input type="hidden" name="lang" value="en" />
      {/* Honeypot for bots; hidden from people and assistive tech. */}
      <div className="hidden" aria-hidden="true">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium text-zinc-300">
          Full name
          <input name="name" required autoComplete="name" className={inputClass} />
        </label>
        <label className="block text-sm font-medium text-zinc-300">
          Work email
          <input name="email" type="email" required autoComplete="email" className={inputClass} />
        </label>
        <label className="block text-sm font-medium text-zinc-300">
          Phone (optional)
          <input name="phone" type="tel" autoComplete="tel" className={inputClass} />
        </label>
        <label className="block text-sm font-medium text-zinc-300">
          MSP name
          <input name="company" autoComplete="organization" className={inputClass} />
        </label>
      </div>
      <label className="block text-sm font-medium text-zinc-300">
        Where do new clients come from today, and who would you like to win?
        <textarea
          name="message"
          required
          rows={5}
          maxLength={5000}
          placeholder="E.g. 12 staff, most new clients come from referrals, keen to win more 20–100 seat businesses in the North West…"
          className={inputClass}
        />
      </label>
      {state.status === "error" && (
        <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-300 ring-1 ring-inset ring-rose-500/30">
          {state.error === "invalid"
            ? "Please add your name, a valid email and a short note about your business."
            : state.error === "rate_limited"
              ? "We've received several requests from you in a short time. Please wait a few minutes and try again."
              : state.error === "disabled"
                ? "Our enquiry form isn't open yet. Please check back shortly."
                : "Something went wrong. Please try again in a moment."}
        </p>
      )}
      <SubmitButton />
      <p className="text-center text-xs text-zinc-400">
        We&apos;ll use these details only to respond to your enquiry. See our{" "}
        <a href="/privacy" className="text-zinc-300 underline underline-offset-2 hover:text-white">
          Privacy Policy
        </a>
        .
      </p>
    </form>
  );
}

/* ---------- Mobile navigation ---------- */

function MobileNav() {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls="mobile-nav"
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((v) => !v)}
        className="grid h-9 w-9 place-items-center rounded-lg text-zinc-300 ring-1 ring-inset ring-white/10 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
      >
        {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
      </button>
      {open && (
        <nav
          id="mobile-nav"
          aria-label="Primary"
          // Closing on any link click; SmoothScroll still handles the scroll itself.
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a")) setOpen(false);
          }}
          className="absolute inset-x-0 top-full border-b border-zinc-800/60 bg-zinc-950/95 backdrop-blur-md"
        >
          <ul className="mx-auto max-w-6xl space-y-1 px-4 py-3 sm:px-6">
            {nav.map(({ href, label }) => (
              <li key={href}>
                <a
                  href={href}
                  className="block rounded-lg px-3 py-2.5 text-sm text-zinc-300 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}

/* ---------- Page ---------- */

export default function Home() {
  const [checkout, setCheckout] = useState<CheckoutStatus>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const status = new URLSearchParams(window.location.search).get("checkout");
    if (!checkoutEnabled()) return;
    if (status === "success" || status === "cancelled" || status === "error") setCheckout(status);
  }, []);

  // GSAP: hero entrance, widget metrics, and scroll-triggered section headers.
  useEffect(() => {
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        gsap
          .timeline({ defaults: { ease: "expo.out", duration: 1.1 } })
          .from("[data-hero] > *", { y: 40, opacity: 0, stagger: 0.1 })
          .from("[data-hero-widget]", { y: 48, opacity: 0, scale: 0.97 }, 0.25)
          .from("[data-metric]", { x: 16, opacity: 0, stagger: 0.07, duration: 0.7 }, 0.6)
          .from("[data-bar]", { scaleX: 0, stagger: 0.15, duration: 1.2 }, 0.8);

        gsap.utils.toArray<HTMLElement>("[data-count]").forEach((el) => {
          const counter = { v: 0 };
          gsap.to(counter, {
            v: Number(el.dataset.count),
            duration: 2,
            delay: 0.8,
            ease: "power3.out",
            onUpdate: () => (el.textContent = String(Math.round(counter.v))),
          });
        });

        gsap.utils.toArray<HTMLElement>("[data-reveal]").forEach((el) => {
          gsap.from(el, {
            y: 48,
            opacity: 0,
            duration: 1.1,
            ease: "expo.out",
            scrollTrigger: { trigger: el, start: "top 85%", once: true },
          });
        });
      }, root);
      return () => ctx.revert();
    });
    return () => mm.revert();
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <div ref={root} id="top" className="relative isolate min-h-screen overflow-x-clip bg-obsidian text-zinc-100">
        {/* Fixed ambient glow */}
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-cyan-900/25 via-zinc-950/80 to-zinc-950" />
          <div className="absolute -bottom-40 -right-40 h-[32rem] w-[32rem] rounded-full bg-[radial-gradient(circle,_var(--tw-gradient-stops))] from-teal-900/20 to-transparent blur-3xl" />
        </div>

        <header className="sticky top-0 z-30 border-b border-zinc-800/60 bg-zinc-950/80 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
            <Logo src="/logo.png" priority />
            <nav aria-label="Primary" className="hidden items-center gap-1 text-sm text-zinc-400 lg:flex">
              {nav.map(({ href, label }) => (
                <a
                  key={href}
                  href={href}
                  className="group relative rounded-md px-3 py-1.5 transition-colors duration-200 hover:text-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                >
                  {label}
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-3 -bottom-px h-px origin-left scale-x-0 bg-gradient-to-r from-cyan-400 to-teal-400 transition-transform duration-300 ease-out group-hover:scale-x-100"
                  />
                </a>
              ))}
            </nav>
            <div className="flex items-center gap-2">
              <a
                href="#audit"
                className="whitespace-nowrap rounded-full bg-zinc-100 px-4 py-1.5 text-sm font-semibold text-zinc-950 transition-all duration-300 ease-out hover:bg-white hover:shadow-[0_0_24px_-4px_rgba(20,184,166,0.6)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
              >
                Request a call
              </a>
              <MobileNav />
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
            {checkoutMessages[checkout]}
          </div>
        )}

        <main>
          {/* Hero */}
          <section className="relative">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              <div className="absolute -top-40 left-1/2 h-[480px] w-[min(56rem,100%)] -translate-x-1/2 rounded-full bg-gradient-to-tr from-cyan-600/20 via-teal-500/10 to-blue-600/20 blur-3xl" />
              <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.035)_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_70%)]" />
            </div>
            <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-4 py-20 sm:px-6 lg:grid-cols-[1.15fr_1fr] lg:py-28">
              <div data-hero>
                <MonoTag>[ Managed outbound for UK MSPs ]</MonoTag>
                <h1 className="mt-6 text-balance bg-gradient-to-b from-white via-zinc-100 to-zinc-400 bg-clip-text text-4xl font-semibold tracking-tight text-transparent sm:text-5xl lg:text-[3.4rem] lg:leading-[1.08]">
                  More qualified sales conversations for your MSP, without hiring a salesperson.
                </h1>
                <p className="mt-6 max-w-xl text-pretty text-lg text-zinc-400">
                  We find UK businesses that match your ideal client, contact the person who makes IT decisions with
                  short, well-researched emails, and arrange introductory calls in your diary. You run the sales
                  conversation; we handle the prospecting.
                </p>
                <div className="mt-8 flex flex-wrap gap-3">
                  <a
                    href="#audit"
                    className="group inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-cyan-500 via-teal-500 to-blue-500 px-5 py-3 text-sm font-semibold text-zinc-950 shadow-[0_0_30px_-6px_rgba(20,184,166,0.6)] transition-shadow duration-300 hover:shadow-[0_0_40px_-4px_rgba(20,184,166,0.85)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
                  >
                    Request an introductory call
                    <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
                  </a>
                  <a
                    href="#engine"
                    className="rounded-lg bg-white/5 px-5 py-3 text-sm font-semibold text-zinc-100 ring-1 ring-inset ring-white/15 backdrop-blur transition-colors duration-200 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
                  >
                    How it works
                  </a>
                </div>
              </div>
              <OpsWidget />
            </div>
          </section>

          {/* Proof & compliance ribbon */}
          <section aria-label="How we work" className="border-y border-zinc-800/60 bg-zinc-950/60 py-4 backdrop-blur-md">
            <div className="mask-fade-x overflow-hidden">
              <ul className="flex w-max animate-marquee">
                {[...ribbon, ...ribbon, ...ribbon, ...ribbon].map(({ icon: Icon, label }, i) => (
                  <li
                    key={i}
                    aria-hidden={i >= ribbon.length || undefined}
                    className="flex items-center gap-2.5 px-8 font-mono text-xs uppercase tracking-[0.18em] text-zinc-400"
                  >
                    <Icon className="h-4 w-4 text-teal-400" aria-hidden="true" />
                    {label}
                    <span className="ml-8 h-1 w-1 rounded-full bg-zinc-700" aria-hidden="true" />
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Pain points */}
          <section aria-labelledby="pain-heading" className="py-24 sm:py-28">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
              <div data-reveal className="mx-auto max-w-2xl text-center">
                <MonoTag>[ Sound familiar? ]</MonoTag>
                <h2 id="pain-heading" className="mt-4 text-balance text-3xl font-semibold tracking-tight text-zinc-50 sm:text-4xl">
                  Good MSPs often grow by word of mouth alone.
                </h2>
                <p className="mt-4 text-pretty text-zinc-400">
                  That works until you want growth you can plan for. These are the problems we hear most from UK MSP owners.
                </p>
              </div>
              <RevealGrid className="mt-14 grid gap-6 md:grid-cols-3">
                {painPoints.map(({ tag, title, body }) => (
                  <motion.article
                    key={title}
                    variants={rise}
                    className="rounded-2xl border border-zinc-800/60 bg-zinc-900/40 p-6 backdrop-blur-xl sm:p-7"
                  >
                    <span className="font-mono text-[11px] uppercase tracking-wider text-teal-300">{tag}</span>
                    <h3 className="mt-3 text-lg font-semibold text-zinc-50">{title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-400">{body}</p>
                  </motion.article>
                ))}
              </RevealGrid>
            </div>
          </section>

          {/* Core solutions */}
          <section id="solutions" className="border-t border-zinc-800/60 py-24 sm:py-28">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
              <SectionHeading
                tag="What we do"
                title="One prospecting service, three parts."
                subtitle="We run the outbound work end to end, so you can spend your time on clients and closing new business."
              />
              <RevealGrid className="mt-14 grid gap-6 md:grid-cols-3">
                {pillars.map(({ icon: Icon, tag, title, body, points }) => (
                  <motion.article
                    key={title}
                    variants={rise}
                    className="group relative flex flex-col overflow-hidden rounded-2xl border border-zinc-800/60 bg-zinc-900/40 p-6 backdrop-blur-xl transition-colors duration-300 hover:border-teal-500/30 sm:p-7"
                  >
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-teal-400/60 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                    />
                    <div className="flex items-center justify-between">
                      <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-500/10 ring-1 ring-inset ring-teal-500/30">
                        <Icon className="h-5 w-5 text-teal-300" aria-hidden="true" />
                      </span>
                      <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">{tag}</span>
                    </div>
                    <h3 className="mt-5 text-lg font-semibold text-zinc-50">{title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-400">{body}</p>
                    <ul className="mt-5 space-y-2.5 border-t border-zinc-800/60 pt-5 text-sm text-zinc-300">
                      {points.map((p) => (
                        <CheckItem key={p}>{p}</CheckItem>
                      ))}
                    </ul>
                  </motion.article>
                ))}
              </RevealGrid>
            </div>
          </section>

          {/* Engine architecture */}
          <section id="engine" className="border-t border-zinc-800/60 py-24 sm:py-28">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
              <SectionHeading
                tag="How it works"
                title="From the right list to a booked call."
                subtitle="We run every step. You receive introductory calls with notes on who each prospect is and why they replied."
              />
              <RevealGrid as="ol" className="relative mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                {engine.map(({ step, body }, i) => (
                  <motion.li
                    key={step}
                    variants={rise}
                    className="relative rounded-2xl border border-zinc-800/60 bg-zinc-900/40 p-5 backdrop-blur-xl"
                  >
                    <span className="font-mono text-xs text-teal-400">{String(i + 1).padStart(2, "0")}</span>
                    <h3 className="mt-3 font-semibold text-zinc-50">{step}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-400">{body}</p>
                    {i < engine.length - 1 && (
                      <ArrowRight
                        className="absolute -right-3.5 top-1/2 z-10 hidden h-5 w-5 -translate-y-1/2 rounded-full bg-zinc-950 p-0.5 text-zinc-600 lg:block"
                        aria-hidden="true"
                      />
                    )}
                  </motion.li>
                ))}
              </RevealGrid>
              <div data-reveal className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 font-mono text-xs text-zinc-400">
                <span className="flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" /> Dedicated sending domains
                </span>
                <span className="flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Opt-outs honoured promptly
                </span>
                <span className="flex items-center gap-1.5">
                  <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" /> Calls booked into your diary
                </span>
              </div>
            </div>
          </section>

          {/* Pricing */}
          <section id="pricing" className="border-t border-zinc-800/60 py-24 sm:py-28">
            <div className="mx-auto max-w-4xl px-4 sm:px-6">
              <SectionHeading
                tag="Pricing"
                title="Clear, fixed pricing."
                subtitle="A one-off setup, then a fixed monthly fee. No per-meeting charges, no lock-in."
              />
              <RevealGrid className="mt-14 grid gap-8 md:grid-cols-2 md:gap-6">
                <SetupCard />
                <RetainerCard />
              </RevealGrid>
              {checkoutEnabled() && (
                <form
                  data-reveal
                  action="/api/checkout"
                  method="POST"
                  className="mt-8 flex flex-col items-center justify-between gap-4 rounded-2xl border border-zinc-800/60 bg-zinc-900/50 p-6 backdrop-blur-xl sm:flex-row"
                >
                  <input type="hidden" name="lang" value="en" />
                  <div>
                    <p className="text-sm text-zinc-200">
                      Already agreed the details with us? €1,200 due today (setup + first month), then €200 per month.
                      Cancel anytime.
                    </p>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-zinc-400">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      Secure payment via Stripe
                    </p>
                  </div>
                  <button
                    type="submit"
                    className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-zinc-100 px-6 py-3 text-sm font-semibold text-zinc-950 transition-colors hover:bg-white sm:w-auto"
                  >
                    Start onboarding <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </form>
              )}
            </div>
          </section>

          {/* Book audit */}
          <section id="audit" className="border-t border-zinc-800/60 py-24 sm:py-28">
            <div className="mx-auto max-w-3xl px-4 sm:px-6">
              <SectionHeading
                tag="Introductory call"
                title="Request an introductory call."
                subtitle="Tell us about your MSP and the clients you'd like to win. We'll review your market and tell you honestly whether outbound is likely to work for you."
              />
              <div data-reveal className="mt-12">
                {leadFormEnabled() ? (
                  <AuditForm />
                ) : (
                  <p className="rounded-2xl border border-zinc-800/60 bg-zinc-900/50 p-6 text-center text-zinc-300 backdrop-blur-xl sm:p-8">
                    Our enquiry form will open shortly. Please check back soon.
                  </p>
                )}
              </div>
            </div>
          </section>
        </main>

        <footer className="border-t border-zinc-800/60 bg-zinc-950/80 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 px-4 py-10 text-sm sm:px-6 lg:flex-row">
            <Logo src="/logo-white.png" />
            <nav aria-label="Legal" className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-zinc-400">
              {legal.map(({ href, label }) => (
                <a key={href} href={href} className="transition-colors hover:text-white">
                  {label}
                </a>
              ))}
            </nav>
            <p className="text-zinc-400">
              © {new Date().getFullYear()} <span className="font-medium text-white">JKM Growth</span>. All rights reserved.
            </p>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
