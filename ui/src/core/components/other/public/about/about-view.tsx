"use client";

import "./about.css";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronDown, Heart, ListChecks, MessageCircle, Pause, Play, Sparkles, Star } from "lucide-react";

import { brandFont } from "@/core/assets/fonts/brand-font";
import { AiBadge } from "@/core/components/base/ai-badge";
import { BrandScriptLogo } from "@/core/components/base/brand-script-logo";
import { BrandTagline } from "@/core/components/base/brand-tagline";
import { PhoneShot } from "@/core/components/other/home/app-promo-phones";
import { PromoSlideBackdrop } from "@/core/components/other/home/promo-slide-backdrop";
import { StoreButtons } from "@/core/components/other/public/store-buttons";
import { Button } from "@/core/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/core/components/ui/collapsible";
import { useCurrentLocale } from "@/core/contexts/locale-context";
import { useAuth } from "@/core/hooks/use-auth";
import { useLocalizedHref } from "@/core/hooks/use-localized-href";
import { cn } from "@/core/lib/utils";
import { ABOUT_COPY, type AboutCopy } from "./about-copy";
import { AboutScene, BotAvatar } from "./about-scenes";

/** Koyu/acik zeminli, izgarali, iki isikli bolum kabugu: hero slaytlariyla ayni dil. */
const SURFACE =
    "relative isolate overflow-clip rounded-3xl bg-[#FFF6EE] text-[#14101F] ring-1 ring-black/5 [--promo-grid:rgba(20,16,31,0.06)] dark:bg-[#14101F] dark:text-white dark:ring-white/10 dark:[--promo-grid:rgba(255,255,255,0.05)]";

/** Kaydirmaya bagli kayma. Etkisi about.css'te; desteklenmeyen tarayicida yerinde durur. */
const drift = (from: number, to = -from) => ({ "--from": `${from}px`, "--to": `${to}px` }) as CSSProperties;

export function AboutView() {
    const locale = useCurrentLocale();
    const copy = ABOUT_COPY[locale] ?? ABOUT_COPY["en-US"];

    return (
        <div className="container mx-auto max-w-[1600px] space-y-16 p-4 md:space-y-28 md:p-6">
            <Hero copy={copy} />
            <Marquee words={copy.marquee} />
            <Story copy={copy} />
            <Features copy={copy} />
            <Steps copy={copy} />
            <AiSection copy={copy} />
            <AppSection copy={copy} locale={locale} />
            <Faq copy={copy} />
            <Closing copy={copy} />
        </div>
    );
}

function SectionTitle({ children, className }: { children: ReactNode; className?: string }) {
    return <h2 className={cn(brandFont.className, "ab-rise text-3xl leading-[1.2] md:text-5xl", className)}>{children}</h2>;
}

// ------------------------------------------------------------------ Hero

function Hero({ copy }: { copy: AboutCopy }) {
    const localizeHref = useLocalizedHref();
    const ref = useRef<HTMLElement>(null);
    const [paused, setPaused] = useState(false);
    const h = copy.hero;

    // Imlec derinligi: katmanlar --mx/--my ile farkli olcude kayar (yalniz fare; dokunmatikte calismaz).
    const onPointerMove = (event: React.PointerEvent) => {
        if (event.pointerType !== "mouse" || !ref.current) return;
        const box = ref.current.getBoundingClientRect();
        ref.current.style.setProperty("--mx", ((event.clientX - box.left) / box.width - 0.5).toFixed(3));
        ref.current.style.setProperty("--my", ((event.clientY - box.top) / box.height - 0.5).toFixed(3));
    };

    return (
        <section ref={ref} onPointerMove={onPointerMove} data-paused={paused} className={cn(SURFACE, "ab-hero")}>
            <PromoSlideBackdrop tone="app" />
            <div className="relative z-10 grid items-center gap-4 px-6 py-12 md:px-12 lg:min-h-[38rem] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:py-16">
                <div className="max-w-2xl">
                    <BrandScriptLogo priority className="h-12 md:h-16" />
                    <h1 className={cn(brandFont.className, "mt-6 text-5xl leading-[1.15] tracking-[0.01em] sm:text-6xl xl:text-7xl")}>
                        {h.titleLead} <span className="text-[#FF2E88]">{h.titleHighlight}</span>
                    </h1>
                    <p className="mt-5 max-w-xl text-base leading-relaxed text-[#14101F]/75 md:text-lg dark:text-white/75">{h.subtitle}</p>
                    <div className="mt-8 flex flex-wrap gap-3">
                        <Button asChild size="lg" className="rounded-full px-7">
                            <Link href={localizeHref("/discover")}>
                                {h.primary}
                                <ArrowRight className="size-4" />
                            </Link>
                        </Button>
                        <Button asChild size="lg" variant="outline" className="rounded-full bg-transparent px-7">
                            <Link href={localizeHref("/")}>{h.secondary}</Link>
                        </Button>
                    </div>
                </div>

                <div className="relative mx-auto h-[22rem] w-full max-w-[34rem] sm:h-[26rem] lg:h-[32rem]">
                    <div className="ab-depth absolute inset-0 flex items-center justify-center" style={{ "--d": 10 } as CSSProperties}>
                        <button
                            type="button"
                            onClick={() => setPaused((p) => !p)}
                            aria-pressed={paused}
                            aria-label={paused ? h.play : h.pause}
                            className="ab-pause group relative flex cursor-pointer items-center justify-center gap-5 rounded-3xl p-6 outline-none focus-visible:ring-4 focus-visible:ring-[#FF2E88]/50"
                        >
                            <span className="ab-bar ab-bar-a" />
                            <span className="ab-bar ab-bar-b" />
                            <span className="absolute -bottom-6 flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#14101F] px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg dark:bg-white dark:text-[#14101F]">
                                {paused ? <Play className="size-3 fill-current" /> : <Pause className="size-3 fill-current" />}
                                {paused ? h.paused : h.running}
                            </span>
                        </button>
                    </div>

                    <Chip className="top-[4%] left-[2%]" depth={46} drift={60} delay={0}>
                        <Star className="size-5 fill-[#FF8A1F] text-[#FF8A1F]" />
                        <span className="text-lg font-black">{h.chips.rating}</span>
                    </Chip>
                    <Chip className="top-[10%] right-[2%]" depth={-34} drift={110} delay={0.8}>
                        <ListChecks className="size-5 text-emerald-500" />
                        {h.chips.list}
                    </Chip>
                    <Chip className="bottom-[24%] left-0" depth={-52} drift={150} delay={1.5}>
                        <MessageCircle className="size-5 text-[#7A1FD0] dark:text-violet-400" />
                        {h.chips.reply}
                    </Chip>
                    <Chip className="right-0 bottom-[30%]" depth={38} drift={40} delay={0.4}>
                        <Sparkles className="size-5 text-[#FF2E88]" />
                        <span className="font-black">{h.chips.xp}</span>
                    </Chip>
                    <Chip className="right-[16%] bottom-[2%]" depth={-24} drift={90} delay={2.1}>
                        <Heart className="size-5 fill-[#FF2E88] text-[#FF2E88]" />
                        {h.chips.like}
                    </Chip>
                </div>
            </div>
        </section>
    );
}

function Chip({ children, className, depth, drift: amount, delay }: { children: ReactNode; className: string; depth: number; drift: number; delay: number }) {
    return (
        <div aria-hidden className={cn("ab-drift absolute", className)} style={drift(amount)}>
            <div className="ab-depth" style={{ "--d": depth } as CSSProperties}>
                <div
                    className="ab-float flex items-center gap-2 rounded-2xl border border-black/5 bg-white/85 px-4 py-3 text-sm font-semibold text-[#14101F] shadow-[0_18px_40px_-18px_rgba(20,16,31,0.45)] backdrop-blur-sm dark:border-white/10 dark:bg-white/10 dark:text-white"
                    style={{ animationDelay: `${-delay}s` }}
                >
                    {children}
                </div>
            </div>
        </div>
    );
}

// ------------------------------------------------------------------ Kayan serit

function Marquee({ words }: { words: string[] }) {
    const row = (
        <span className="flex shrink-0 items-center">
            {words.map((word, i) => (
                <span key={word} className="flex items-center">
                    <span className={cn(brandFont.className, "px-5 text-4xl leading-[1.35] md:px-8 md:text-6xl", i % 2 ? "ab-outline" : "text-[#FF2E88]")}>{word}</span>
                    <span className="flex gap-1.5" aria-hidden>
                        <i className="h-7 w-2 rounded-full bg-gradient-to-b from-[#FF2E88] to-[#7A1FD0] md:h-10 md:w-2.5" />
                        <i className="h-7 w-2 rounded-full bg-gradient-to-b from-[#FF8A1F] to-[#FF2E88] md:h-10 md:w-2.5" />
                    </span>
                </span>
            ))}
        </span>
    );
    return (
        <div className="ab-marquee overflow-clip">
            <p className="sr-only">{words.join(", ")}</p>
            <div aria-hidden className="ab-marquee-track flex w-max">
                {row}
                {row}
                {row}
            </div>
        </div>
    );
}

// ------------------------------------------------------------------ Neden

function Story({ copy }: { copy: AboutCopy }) {
    const words = copy.story.text.split(" ");
    return (
        <section className="mx-auto max-w-5xl">
            <p className="text-sm font-semibold tracking-wide text-primary">{copy.story.kicker}</p>
            <p className="ab-story mt-4 text-2xl leading-snug font-bold tracking-tight text-balance md:text-4xl md:leading-[1.25] lg:text-5xl lg:leading-[1.2]">
                {words.map((word, i) => (
                    <span key={i} className="ab-word" style={{ "--p": i / words.length } as CSSProperties}>
                        {word}{" "}
                    </span>
                ))}
            </p>
        </section>
    );
}

// ------------------------------------------------------------------ Ozellikler

function Features({ copy }: { copy: AboutCopy }) {
    const [active, setActive] = useState(0);
    const refs = useRef<(HTMLLIElement | null)[]>([]);
    const items = copy.features.items;

    // Ekranin ortasindan gecen madde sahneyi belirler.
    useEffect(() => {
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (entry.isIntersecting) setActive(Number((entry.target as HTMLElement).dataset.index));
                }
            },
            { rootMargin: "-48% 0px -48% 0px" },
        );
        refs.current.forEach((el) => el && observer.observe(el));
        return () => observer.disconnect();
    }, [items.length]);

    return (
        <section>
            <SectionTitle className="text-center">{copy.features.title}</SectionTitle>
            <div className="mt-8 lg:mt-4 lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-16">
                <div className="hidden lg:block">
                    <div className="sticky top-6 flex h-[calc(100vh-var(--topbar-h)-3rem)] max-h-[44rem] items-center">
                        <div className="relative aspect-[5/4] max-h-full w-full overflow-hidden rounded-3xl bg-[#14101F] ring-1 ring-white/10">
                            <StageGlow />
                            {items.map((item, i) => (
                                <div key={item.key} className={cn("ab-stage absolute inset-0 p-6", i === active && "is-active")}>
                                    <AboutScene name={item.key} active={i === active} />
                                </div>
                            ))}
                            <div className="absolute inset-y-0 right-5 flex flex-col justify-center gap-2" aria-hidden>
                                {items.map((item, i) => (
                                    <span key={item.key} className={cn("w-1.5 rounded-full transition-all duration-500", i === active ? "h-8 bg-[#FF2E88]" : "h-1.5 bg-white/25")} />
                                ))}
                            </div>
                        </div>
                    </div>
                </div>

                <ol className="space-y-12 lg:space-y-0">
                    {items.map((item, i) => (
                        <li
                            key={item.key}
                            data-index={i}
                            ref={(el) => {
                                refs.current[i] = el;
                            }}
                            className="lg:flex lg:min-h-[62vh] lg:items-center"
                        >
                            <div className={cn("transition-opacity duration-500", i === active ? "lg:opacity-100" : "lg:opacity-30")}>
                                <div className="relative mb-5 aspect-square overflow-hidden sm:aspect-[4/3] rounded-2xl bg-[#14101F] lg:hidden">
                                    <StageGlow />
                                    <InlineScene name={item.key} />
                                </div>
                                <p className={cn(brandFont.className, "text-lg text-primary")}>{String(i + 1).padStart(2, "0")}</p>
                                <h3 className="mt-1 text-2xl font-bold tracking-tight md:text-3xl">{item.title}</h3>
                                <p className="mt-3 max-w-xl text-base leading-relaxed text-muted-foreground md:text-lg">{item.text}</p>
                            </div>
                        </li>
                    ))}
                </ol>
            </div>
        </section>
    );
}

function StageGlow() {
    return (
        <>
            <span aria-hidden className="absolute -top-24 -left-16 size-72 rounded-full bg-[#FF2E88]/25 blur-3xl" />
            <span aria-hidden className="absolute -right-16 -bottom-24 size-80 rounded-full bg-[#7A1FD0]/35 blur-3xl" />
        </>
    );
}

/** Telefondaki sahne: ekrana girince kurulur, cikinca sokulur (arka planda animasyon donmesin). */
function InlineScene({ name }: { name: string }) {
    const ref = useRef<HTMLDivElement>(null);
    const [active, setActive] = useState(false);
    useEffect(() => {
        if (!ref.current) return;
        const observer = new IntersectionObserver(([entry]) => setActive(entry.isIntersecting), { threshold: 0.25 });
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, []);
    return (
        <div ref={ref} className="absolute inset-0 p-4">
            <AboutScene name={name} active={active} />
        </div>
    );
}

// ------------------------------------------------------------------ Adimlar

function Steps({ copy }: { copy: AboutCopy }) {
    return (
        <section>
            <SectionTitle className="text-center">{copy.steps.title}</SectionTitle>
            <div className="relative mt-10 grid gap-5 md:grid-cols-3">
                <svg aria-hidden viewBox="0 0 1000 60" preserveAspectRatio="none" className="absolute inset-x-[12%] top-6 hidden h-14 w-[76%] md:block">
                    <path d="M0 30 C 160 -10, 320 70, 500 30 S 840 -10, 1000 30" pathLength="1" fill="none" stroke="#FF2E88" strokeWidth="3" strokeLinecap="round" className="ab-path" vectorEffect="non-scaling-stroke" />
                </svg>
                {copy.steps.items.map((step, i) => (
                    <div key={step.title} className="ab-rise relative rounded-2xl border bg-card p-6 text-center" style={{ "--i": i } as CSSProperties}>
                        <span className={cn(brandFont.className, "mx-auto flex size-14 items-center justify-center rounded-full bg-gradient-to-br text-2xl text-white", ["from-[#FF2E88] to-[#7A1FD0]", "from-[#FF8A1F] to-[#FF2E88]", "from-[#7A1FD0] to-[#3B82F6]"][i])}>
                            {i + 1}
                        </span>
                        <h3 className="mt-4 text-lg font-semibold">{step.title}</h3>
                        <p className="mt-1.5 text-sm text-muted-foreground">{step.text}</p>
                    </div>
                ))}
            </div>
        </section>
    );
}

// ------------------------------------------------------------------ AI Kulubu

function AiSection({ copy }: { copy: AboutCopy }) {
    const localizeHref = useLocalizedHref();
    return (
        <section className={SURFACE}>
            <PromoSlideBackdrop tone="bots" />
            <div className="relative z-10 grid items-center gap-10 px-6 py-12 md:px-12 lg:grid-cols-2 lg:gap-16 lg:py-16">
                <div>
                    <p className="text-sm font-semibold tracking-wide text-violet-600 dark:text-violet-300">{copy.ai.kicker}</p>
                    <h2 className={cn(brandFont.className, "mt-2 text-3xl leading-[1.2] md:text-5xl")}>{copy.ai.title}</h2>
                    <p className="mt-4 text-base leading-relaxed text-[#14101F]/75 md:text-lg dark:text-white/75">{copy.ai.text}</p>
                    <ul className="mt-6 space-y-3">
                        {copy.ai.rules.map((rule, i) => (
                            <li key={rule} className="ab-rise flex items-start gap-3 text-sm md:text-base" style={{ "--i": i } as CSSProperties}>
                                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-violet-500 text-white">
                                    <Check className="size-3" />
                                </span>
                                {rule}
                            </li>
                        ))}
                    </ul>
                    <Button asChild variant="outline" className="mt-8 rounded-full bg-transparent px-6">
                        <Link href={localizeHref("/ai-bots")}>
                            {copy.ai.action}
                            <ArrowRight className="size-4" />
                        </Link>
                    </Button>
                </div>
                <div className="space-y-5">
                    {copy.ai.bubbles.map((bubble, i) => (
                        <div key={i} className={cn("ab-drift flex items-end gap-3", i % 2 && "flex-row-reverse")} style={drift(30 + i * 26, -10 - i * 14)}>
                            <BotAvatar className="size-11 shrink-0" />
                            <div className="ab-talk max-w-[80%] rounded-2xl bg-white px-5 py-3.5 text-[#14101F] shadow-[0_18px_40px_-20px_rgba(20,16,31,0.4)] dark:bg-white/10 dark:text-white" style={{ "--i": i } as CSSProperties}>
                                <p className="flex items-center gap-2 text-xs font-semibold">
                                    {bubble.name}
                                    <AiBadge />
                                </p>
                                <p className="mt-1 text-sm md:text-base">{bubble.text}</p>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}

// ------------------------------------------------------------------ Mobil uygulama

function AppSection({ copy, locale }: { copy: AboutCopy; locale: string }) {
    const lang = locale === "tr" ? "tr" : "en";
    return (
        <section className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
            <div className="order-2 lg:order-1">
                <p className="text-sm font-semibold tracking-wide text-primary">{copy.app.kicker}</p>
                <h2 className={cn(brandFont.className, "mt-2 text-3xl leading-[1.2] md:text-5xl")}>{copy.app.title}</h2>
                <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground md:text-lg">{copy.app.text}</p>
                <StoreButtons className="mt-7 max-w-md" opensDialog />
            </div>
            <div className="relative order-1 mx-auto flex h-[25rem] w-full max-w-[34rem] items-center justify-center md:h-[32rem] lg:order-2" aria-hidden>
                <div className="ab-drift absolute left-[2%] w-[30%] min-w-[7.5rem]" style={drift(90)}>
                    <PhoneShot screen="game" lang={lang} alt="" className="-rotate-6" />
                </div>
                <div className="ab-drift absolute right-[2%] w-[30%] min-w-[7.5rem]" style={drift(140)}>
                    <PhoneShot screen="aibots" lang={lang} alt="" className="rotate-6" />
                </div>
                <div className="ab-drift relative z-10 w-[40%] min-w-[9rem] max-w-[14rem]" style={drift(-30)}>
                    <PhoneShot screen="home" lang={lang} alt="" />
                </div>
            </div>
        </section>
    );
}

// ------------------------------------------------------------------ Sorular ve kapanis

function Faq({ copy }: { copy: AboutCopy }) {
    return (
        <section className="mx-auto max-w-3xl">
            <SectionTitle className="text-center">{copy.faq.title}</SectionTitle>
            <div className="mt-8 divide-y rounded-2xl border bg-card">
                {copy.faq.items.map((item) => (
                    <Collapsible key={item.q}>
                        <CollapsibleTrigger className="group flex w-full cursor-pointer items-center justify-between gap-4 px-5 py-4 text-left font-medium transition-colors hover:text-primary">
                            <h3 className="text-sm md:text-base">{item.q}</h3>
                            <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                            <p className="px-5 pb-5 text-sm leading-relaxed text-muted-foreground md:text-base">{item.a}</p>
                        </CollapsibleContent>
                    </Collapsible>
                ))}
            </div>
        </section>
    );
}

function Closing({ copy }: { copy: AboutCopy }) {
    const localizeHref = useLocalizedHref();
    const { isAuthenticated } = useAuth();
    return (
        <section className={cn(SURFACE, "text-center")}>
            <PromoSlideBackdrop tone="agenda" />
            <div aria-hidden className="ab-drift pointer-events-none absolute inset-0 z-0 flex items-center justify-center gap-10 opacity-[0.12] md:gap-16" style={drift(60)}>
                <span className="ab-bar ab-bar-a !h-[26rem] !w-28" />
                <span className="ab-bar ab-bar-b !h-[26rem] !w-28" />
            </div>
            <div className="relative z-10 px-6 py-16 md:py-24">
                <BrandTagline className="ab-rise text-4xl md:text-6xl" />
                <p className="mx-auto mt-4 max-w-xl text-base text-[#14101F]/75 md:text-lg dark:text-white/75">{copy.cta.text}</p>
                <Button asChild size="lg" className="mt-8 rounded-full px-8">
                    <Link href={localizeHref(isAuthenticated ? "/" : "/register")}>
                        {isAuthenticated ? copy.cta.actionSignedIn : copy.cta.action}
                        <ArrowRight className="size-4" />
                    </Link>
                </Button>
            </div>
        </section>
    );
}
