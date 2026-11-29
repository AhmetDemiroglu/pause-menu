import { Bot, CalendarDays, Check, Heart, MessageCircle, Play, Search, Star, Trophy } from "lucide-react";

/**
 * Ozellik sahneleri: her biri tek basina calisan kucuk bir canlandirma. Hareket about.css'te,
 * sahne gorunur degilken durur (data-active). Metin tasimazlar, bu yuzden dilden bagimsizdirlar.
 */
const TILES = [
    "from-[#FF2E88] to-[#7A1FD0]",
    "from-[#FF8A1F] to-[#FF2E88]",
    "from-[#3B82F6] to-[#7A1FD0]",
    "from-[#10B981] to-[#0E7490]",
    "from-[#F59E0B] to-[#B91C1C]",
    "from-[#A855F7] to-[#1E1B4B]",
];

const tile = (i: number) => `rounded-xl bg-gradient-to-br ${TILES[i % TILES.length]}`;

function DiscoverScene() {
    return (
        <div className="relative grid w-[78%] grid-cols-3 gap-3">
            {TILES.map((_, i) => (
                <span key={i} className={`${tile(i)} ab-tile aspect-[3/4]`} style={{ "--i": i } as React.CSSProperties} />
            ))}
            <span className="ab-lens absolute top-0 left-0 flex size-20 items-center justify-center rounded-full border-4 border-white bg-white/15 text-white shadow-2xl backdrop-blur-[2px]">
                <Search className="size-7" />
            </span>
        </div>
    );
}

function ReviewScene() {
    return (
        <div className="flex w-[74%] flex-col items-center gap-6 rounded-3xl bg-white/[0.06] p-8 ring-1 ring-white/10">
            <div className="ab-score text-7xl font-black tabular-nums text-white">9</div>
            <div className="flex gap-2">
                {[0, 1, 2, 3, 4].map((i) => (
                    <Star key={i} className="ab-star size-8 fill-[#FF8A1F] text-[#FF8A1F]" style={{ "--i": i } as React.CSSProperties} />
                ))}
            </div>
            <div className="w-full space-y-2.5">
                {[100, 86, 62].map((w, i) => (
                    <span key={w} className="ab-line block h-2.5 rounded-full bg-white/25" style={{ width: `${w}%`, "--i": i } as React.CSSProperties} />
                ))}
            </div>
        </div>
    );
}

function ListsScene() {
    return (
        <div className="w-[76%] space-y-3">
            {[0, 1, 2, 3].map((i) => (
                <div key={i} className="ab-row flex items-center gap-4 rounded-2xl bg-white/[0.07] p-3 ring-1 ring-white/10" style={{ "--i": i } as React.CSSProperties}>
                    <span className={`${tile(i + 1)} size-12 shrink-0`} />
                    <span className="flex-1 space-y-2">
                        <span className="block h-2.5 w-3/4 rounded-full bg-white/35" />
                        <span className="block h-2 w-1/2 rounded-full bg-white/15" />
                    </span>
                    <span className="ab-check flex size-8 items-center justify-center rounded-full bg-emerald-500 text-white" style={{ "--i": i } as React.CSSProperties}>
                        <Check className="size-4" />
                    </span>
                </div>
            ))}
        </div>
    );
}

function PostsScene() {
    return (
        <div className="w-[74%] space-y-4 rounded-3xl bg-white/[0.06] p-5 ring-1 ring-white/10">
            <div className={`${tile(0)} relative flex aspect-video items-center justify-center`}>
                <span className="ab-play flex size-16 items-center justify-center rounded-full bg-white/90 text-[#14101F]">
                    <Play className="ml-1 size-7 fill-current" />
                </span>
                <span className="absolute inset-x-3 bottom-3 h-1.5 overflow-hidden rounded-full bg-white/25">
                    <span className="ab-progress block h-full rounded-full bg-white" />
                </span>
            </div>
            <div className="space-y-2">
                {[72, 44].map((w, i) => (
                    <span key={w} className="relative block h-8 overflow-hidden rounded-lg bg-white/10">
                        <span className="ab-poll absolute inset-y-0 left-0 rounded-lg bg-gradient-to-r from-[#FF2E88] to-[#FF8A1F]" style={{ width: `${w}%`, "--i": i } as React.CSSProperties} />
                    </span>
                ))}
            </div>
            <div className="flex items-center gap-5 text-white/70">
                <Heart className="ab-heart size-6 fill-[#FF2E88] text-[#FF2E88]" />
                <MessageCircle className="size-6" />
            </div>
        </div>
    );
}

const NODES = [
    [50, 50],
    [18, 24],
    [82, 20],
    [14, 76],
    [84, 78],
] as const;

function PeopleScene() {
    return (
        <div className="relative aspect-square w-[70%]">
            <svg viewBox="0 0 100 100" className="absolute inset-0 size-full" aria-hidden>
                {NODES.slice(1).map(([x, y], i) => (
                    <line key={i} x1="50" y1="50" x2={x} y2={y} pathLength="1" className="ab-link" stroke="#FF2E88" strokeWidth="0.9" strokeLinecap="round" style={{ "--i": i } as React.CSSProperties} />
                ))}
            </svg>
            {NODES.map(([x, y], i) => (
                <span
                    key={i}
                    className={`ab-node absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-gradient-to-br text-white ring-4 ring-[#14101F] ${TILES[i]} ${i === 0 ? "size-20" : "size-14"}`}
                    style={{ left: `${x}%`, top: `${y}%`, "--i": i } as React.CSSProperties}
                >
                    <span className="text-lg font-black">{["P", "A", "E", "M", "K"][i]}</span>
                </span>
            ))}
            <span className="ab-bubble absolute top-[30%] left-[54%] flex gap-1 rounded-2xl rounded-bl-sm bg-white px-4 py-3">
                {[0, 1, 2].map((i) => (
                    <i key={i} className="ab-typing size-2 rounded-full bg-[#14101F]" style={{ "--i": i } as React.CSSProperties} />
                ))}
            </span>
        </div>
    );
}

function AgendaScene() {
    return (
        <div className="w-[74%] rounded-3xl bg-white/[0.06] p-5 ring-1 ring-white/10">
            <div className="mb-4 flex items-center gap-3 text-white">
                <CalendarDays className="size-6 text-[#FF8A1F]" />
                <span className="h-3 w-28 rounded-full bg-white/35" />
            </div>
            <div className="grid grid-cols-7 gap-2">
                {Array.from({ length: 28 }, (_, i) => (
                    <span
                        key={i}
                        className={`ab-day flex aspect-square items-center justify-center rounded-lg text-xs font-bold ${[4, 11, 17, 24].includes(i) ? `ab-day-hot bg-gradient-to-br text-white ${TILES[i % 6]}` : "bg-white/[0.07] text-white/40"}`}
                        style={{ "--i": i } as React.CSSProperties}
                    >
                        {i + 1}
                    </span>
                ))}
            </div>
        </div>
    );
}

function LevelsScene() {
    return (
        <div className="relative flex aspect-square w-[62%] items-center justify-center">
            <svg viewBox="0 0 120 120" className="absolute inset-0 size-full -rotate-90" aria-hidden>
                <defs>
                    <linearGradient id="ab-xp" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0" stopColor="#FF2E88" />
                        <stop offset="1" stopColor="#FF8A1F" />
                    </linearGradient>
                </defs>
                <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="9" />
                <circle cx="60" cy="60" r="52" fill="none" stroke="url(#ab-xp)" strokeWidth="9" strokeLinecap="round" pathLength="1" className="ab-ring" />
            </svg>
            <Trophy className="ab-trophy size-20 text-[#FF8A1F]" />
            {[0, 1, 2, 3, 4, 5].map((i) => (
                <span key={i} className="ab-spark absolute size-2.5 rounded-full" style={{ "--a": `${i * 60}deg`, "--i": i, background: ["#FF2E88", "#FF8A1F", "#A855F7"][i % 3] } as React.CSSProperties} />
            ))}
        </div>
    );
}

const SCENES: Record<string, () => React.ReactNode> = {
    discover: DiscoverScene,
    review: ReviewScene,
    lists: ListsScene,
    posts: PostsScene,
    people: PeopleScene,
    agenda: AgendaScene,
    levels: LevelsScene,
};

export function AboutScene({ name, active }: { name: string; active: boolean }) {
    const Scene = SCENES[name];
    return (
        <div aria-hidden data-active={active} className="ab-scene flex size-full items-center justify-center">
            {active ? <Scene /> : null}
        </div>
    );
}

export function BotAvatar({ className }: { className?: string }) {
    return (
        <span className={`flex items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-[#FF2E88] text-white ${className ?? ""}`}>
            <Bot className="size-1/2" />
        </span>
    );
}
