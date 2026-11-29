/**
 * Acilis animasyonunun logosu: yatay logonun harf harf ayrilmis hali (kaynak
 * brand/logo/svg/logo-horizontal-on-dark.svg, logo degisirse yollar oradan yeniden alinir).
 *
 * Sira: tek bir cizgi belirir, cubuga kalinlasir, ikinci cubuk icinden ayrilir (pause isareti),
 * ardindan PAUSE soldaki, MENU sagdaki cubugun icinden disari acilir. Hareketin tamami CSS
 * (intro.css); bilesen yalniz sekilleri ve harf basina baslangic kaymasini (--dx) verir.
 *
 * Harf kaymasi: her harf, cubugun orta cizgisindeki kirpma sinirinin 6 birim arkasindan baslar (sinirda
 * birakilirsa kenar yumusatmasi ince bir cizgi olarak gorunur).
 */
const LEFT = [
    { d: "M48 248V48H100.84Q117.43 48 127.15 55.39Q136.86 62.77 141.07 76.41Q145.27 90.05 145.27 108.91Q145.27 127.09 141.75 140.56Q138.23 154.02 129.19 161.41Q120.16 168.8 103.57 168.8H87.32V248ZM87.32 132.89H89.59Q100.73 132.89 103.23 126.64Q105.73 120.39 105.73 108.23Q105.73 96.86 103.28 90.67Q100.84 84.48 91.75 84.48H87.32Z", dx: 629 },
    { d: "M155.22 248 174.54 48H242.38L261.36 248H223.52L220.68 215.73H196.59L194.09 248ZM199.43 183.8H217.61L208.86 82.09H207.04Z", dx: 522 },
    { d: "M322.68 249.82Q297.68 249.82 285.86 235.78Q274.04 221.75 274.04 194.48V48H312.9V192.89Q312.9 197.89 313.47 202.49Q314.04 207.09 316.09 210.05Q318.13 213 322.68 213Q327.34 213 329.38 210.1Q331.43 207.2 331.94 202.55Q332.45 197.89 332.45 192.89V48H371.31V194.48Q371.31 221.75 359.49 235.78Q347.68 249.82 322.68 249.82Z", dx: 403 },
    { d: "M436.95 249.82Q409.56 249.82 397.46 236.18Q385.36 222.55 385.36 192.77V173.23H424.9V198.23Q424.9 205.16 427 209.08Q429.11 213 434.33 213Q439.79 213 441.89 209.82Q443.99 206.64 443.99 199.36Q443.99 190.16 442.17 183.97Q440.36 177.77 435.87 172.15Q431.38 166.52 423.42 159.02L405.47 141.98Q385.36 123 385.36 98.57Q385.36 73 397.23 59.59Q409.11 46.18 431.61 46.18Q459.11 46.18 470.64 60.84Q482.17 75.5 482.17 105.39H441.49V91.64Q441.49 87.55 439.16 85.27Q436.83 83 432.86 83Q428.08 83 425.87 85.67Q423.65 88.34 423.65 92.55Q423.65 96.75 425.92 101.64Q428.2 106.52 434.9 112.89L457.97 135.05Q464.9 141.64 470.7 148.97Q476.49 156.3 480.01 166.01Q483.54 175.73 483.54 189.7Q483.54 217.89 473.14 233.85Q462.74 249.82 436.95 249.82Z", dx: 292 },
    { d: "M499.63 248V48H579.63V86.64H540.31V125.61H578.03V163.23H540.31V209.02H582.24V248Z", dx: 178 },
];

const RIGHT = [
    { d: "M848.24 248V48H909.15L925.97 169.93L942.67 48H1004.15V248H967.56V103.91L944.6 248H908.69L884.38 103.91V248Z", dx: -251 },
    { d: "M1024.67 248V48H1104.67V86.64H1065.35V125.61H1103.08V163.23H1065.35V209.02H1107.28V248Z", dx: -354 },
    { d: "M1123.26 248V48H1164.39L1182.8 143.8V48H1221.44V248H1182.35L1162.35 148V248Z", dx: -468 },
    { d: "M1288.21 249.82Q1263.21 249.82 1251.39 235.78Q1239.57 221.75 1239.57 194.48V48H1278.44V192.89Q1278.44 197.89 1279 202.49Q1279.57 207.09 1281.62 210.05Q1283.66 213 1288.21 213Q1292.87 213 1294.91 210.1Q1296.96 207.2 1297.47 202.55Q1297.98 197.89 1297.98 192.89V48H1336.84V194.48Q1336.84 221.75 1325.03 235.78Q1313.21 249.82 1288.21 249.82Z", dx: -584 },
];

/** `still`: hareketsiz ve bosluksuz kirpilmis hali (giris kartinin basligi, ucan logo buna oturur). */
export function IntroLogo({ id, className, still = false }: { id: string; className?: string; still?: boolean }) {
    const letterClass = still ? "il-letter-still" : "il-letter";

    return (
        <svg viewBox={still ? "48 45 1289 206" : "0 0 1385 296"} aria-hidden focusable="false" className={className}>
            <defs>
                <linearGradient id={`${id}-a`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#FF2E88" />
                    <stop offset="1" stopColor="#5B0FB0" />
                </linearGradient>
                <linearGradient id={`${id}-b`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#FF8A1F" />
                    <stop offset="0.55" stopColor="#C2187A" />
                    <stop offset="1" stopColor="#3A0CA3" />
                </linearGradient>
                <clipPath id={`${id}-l`}>
                    <rect x="0" y="0" width="671.24" height="296" />
                </clipPath>
                <clipPath id={`${id}-r`}>
                    <rect x="759.24" y="0" width="625.76" height="296" />
                </clipPath>
            </defs>
            <g clipPath={`url(#${id}-l)`}>
                {LEFT.map((letter, index) => (
                    <path key={index} d={letter.d} className={letterClass} style={{ "--dx": `${letter.dx}px`, "--i": index } as React.CSSProperties} />
                ))}
            </g>
            <g clipPath={`url(#${id}-r)`}>
                {RIGHT.map((letter, index) => (
                    <path
                        key={index}
                        d={letter.d}
                        className={letterClass}
                        style={{ "--dx": `${letter.dx}px`, "--i": RIGHT.length - 1 - index } as React.CSSProperties}
                    />
                ))}
            </g>
            <g className={still ? undefined : "il-bars"}>
                <rect className={still ? undefined : "il-bar il-bar-b"} x="730.24" y="45" width="58" height="206" rx="12.76" fill={`url(#${id}-b)`} />
                <rect className={still ? undefined : "il-bar il-bar-a"} x="642.24" y="45" width="58" height="206" rx="12.76" fill={`url(#${id}-a)`} />
            </g>
        </svg>
    );
}
