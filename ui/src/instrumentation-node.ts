import { readFileSync } from "node:fs";

/**
 * Bellek kaydi (yalniz Node sunucusunda, instrumentation.ts'den). Railway RAM'i GB-ay basina faturaliyor
 * ve web servisi faturanin en buyuk kalemi. Railway toplami gosterir, neyin tuttugunu gostermez:
 * anon = surec bellegi, dosya = sayfa onbellegi (sinira gelince bosalir), heap = JS yigini.
 * Yarim saatte bir tek satir; Railway loglarinda "[bellek]" ile aranir.
 */
const LOG_INTERVAL_MS = 30 * 60 * 1000;
const toMb = (bytes: number) => Math.round(bytes / 1e6);

function readCgroupStat(): { anon: number; file: number } | null {
    try {
        const lines = readFileSync("/sys/fs/cgroup/memory.stat", "utf8").split("\n");
        const value = (key: string) => Number(lines.find((line) => line.startsWith(`${key} `))?.split(" ")[1] ?? 0);
        return { anon: value("anon"), file: value("file") };
    } catch {
        // macOS'ta ve cgroup v2 olmayan ortamda dosya yok.
        return null;
    }
}

function logMemory() {
    const usage = process.memoryUsage();
    const cgroup = readCgroupStat();
    if (!cgroup) return;
    console.log(
        `[bellek] anon=${toMb(cgroup.anon)} dosya=${toMb(cgroup.file)} rss=${toMb(usage.rss)} ` +
            `heap=${toMb(usage.heapUsed)}/${toMb(usage.heapTotal)} dis=${toMb(usage.external)} MB`,
    );
}

if (process.env.NODE_ENV === "production") {
    setInterval(logMemory, LOG_INTERVAL_MS).unref();
}
