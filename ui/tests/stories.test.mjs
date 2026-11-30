import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Module } from "node:module";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const webFile = join(here, "..", "src/core/lib/story-logic.ts");
const mobileFile = join(repo, "mobile-ui/src/utils/story-logic.ts");
const backendFile = join(repo, "backend/GGHub.Infrastructure/Services/StoryService.cs");

function load(file) {
    const loaded = new Module(file);
    loaded.filename = file;
    loaded.paths = Module._nodeModulePaths(dirname(file));
    loaded._compile(
        ts.transpileModule(readFileSync(file, "utf8"), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
        }).outputText,
        file,
    );
    return loaded.exports;
}

const logic = load(webFile);

/** Turkiye saatiyle verilen an (UTC+3) icin epoch. */
const tr = (y, mo, d, h = 0, mi = 0, s = 0) => Date.UTC(y, mo - 1, d, h - 3, mi, s);
const shape = (state) => state.parts.map((part) => `${part.value}${part.unit[0]}${part.unit === "months" ? "o" : ""}`).join(" ");

test("Mobile copy is byte-identical to the web copy", { skip: !existsSync(mobileFile) }, () => {
    assert.ok(readFileSync(webFile).equals(readFileSync(mobileFile)), "mobile-ui/src/utils/story-logic.ts drifted");
});

test("Countdown styles and accents match the backend list", () => {
    const cs = readFileSync(backendFile, "utf8");
    const list = (name) => [...new RegExp(`${name} = \\{([^}]+)\\}`).exec(cs)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(logic.STORY_COUNTDOWN_STYLES, list("Styles"));
    assert.deepEqual(logic.STORY_COUNTDOWN_ACCENTS, list("Accents"));
});

test("Full countdown lists every unit from years down", () => {
    const state = logic.storyCountdown(tr(2028, 3, 15, 12, 30, 10), tr(2026, 11, 30, 10, 0, 0));
    assert.equal(state.done, false);
    assert.deepEqual(
        state.parts.map((p) => p.unit),
        ["years", "months", "days", "hours", "minutes", "seconds"],
    );
    assert.equal(shape(state), "1y 3mo 15d 2h 30m 10s");
});

test("Leading zero units are dropped one by one", () => {
    const now = tr(2026, 11, 30, 10, 0, 0);
    assert.equal(shape(logic.storyCountdown(tr(2027, 2, 14, 10, 0, 0), now)), "2mo 15d 0h 0m 0s");
    assert.equal(shape(logic.storyCountdown(tr(2026, 12, 5, 10, 0, 5), now)), "5d 0h 0m 5s");
    assert.equal(shape(logic.storyCountdown(tr(2026, 11, 30, 13, 5, 0), now)), "3h 5m 0s");
    assert.equal(shape(logic.storyCountdown(tr(2026, 11, 30, 10, 7, 9), now)), "7m 9s");
    assert.equal(shape(logic.storyCountdown(tr(2026, 11, 30, 10, 0, 42), now)), "42s");
});

test("Middle zero units stay so the layout does not jump", () => {
    const state = logic.storyCountdown(tr(2027, 1, 30, 10, 0, 30), tr(2026, 11, 30, 10, 0, 0));
    assert.equal(shape(state), "2mo 0d 0h 0m 30s");
});

test("Month arithmetic clamps to the month end", () => {
    // 31 Ocak'tan 1 Mart'a: 1 ay (28 Subat) + 1 gun.
    assert.equal(shape(logic.storyCountdown(tr(2027, 3, 1), tr(2027, 1, 31))), "1mo 1d 0h 0m 0s");
    // Artik yil: 2028 Subat 29 gun.
    assert.equal(shape(logic.storyCountdown(tr(2028, 3, 1), tr(2028, 1, 31))), "1mo 1d 0h 0m 0s");
    assert.equal(shape(logic.storyCountdown(tr(2027, 12, 31), tr(2026, 12, 31))), "1y 0mo 0d 0h 0m 0s");
});

test("Month boundary uses Turkey time, not UTC", () => {
    // UTC'de 30 Kasim 22:00, Turkiye'de 1 Aralik 01:00. 1 Ocak 01:00'e tam 1 ay var.
    const now = Date.UTC(2026, 10, 30, 22, 0, 0);
    assert.equal(shape(logic.storyCountdown(tr(2027, 1, 1, 1), now)), "1mo 0d 0h 0m 0s");
});

test("Seconds round up and the target itself is done", () => {
    const target = tr(2026, 12, 1);
    assert.equal(shape(logic.storyCountdown(target, target - 1)), "1s");
    assert.equal(shape(logic.storyCountdown(target, target - 1001)), "2s");
    assert.deepEqual(logic.storyCountdown(target, target), { done: true, parts: [] });
    assert.deepEqual(logic.storyCountdown(target, target + 5000), { done: true, parts: [] });
    assert.deepEqual(logic.storyCountdown(Number.NaN, target), { done: true, parts: [] });
});

test("Parts always add back up to the remaining time", () => {
    const now = tr(2026, 11, 30, 10, 0, 0);
    for (const offset of [1, 59, 60, 3599, 3600, 86399, 86400, 2_000_000, 40_000_000, 90_000_000]) {
        const state = logic.storyCountdown(now + offset * 1000, now);
        const get = (unit) => state.parts.find((p) => p.unit === unit)?.value ?? 0;
        const months = get("years") * 12 + get("months");
        const start = new Date(now + 3 * 3600_000);
        const total = start.getUTCFullYear() * 12 + start.getUTCMonth() + months;
        const year = Math.floor(total / 12);
        const month = total - year * 12;
        const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
        const moved = Date.UTC(year, month, Math.min(start.getUTCDate(), lastDay), start.getUTCHours(), start.getUTCMinutes(), start.getUTCSeconds());
        const rebuilt = moved + ((get("days") * 24 + get("hours")) * 60 + get("minutes")) * 60_000 + get("seconds") * 1000;
        assert.equal(rebuilt - 3 * 3600_000, now + offset * 1000, `offset ${offset}`);
    }
});

test("Pad keeps two digits", () => {
    assert.equal(logic.storyPad(0), "00");
    assert.equal(logic.storyPad(7), "07");
    assert.equal(logic.storyPad(42), "42");
    assert.equal(logic.storyPad(120), "120");
});

test("Ring badge picks the largest whole unit", () => {
    const now = tr(2026, 11, 30, 10, 0, 0);
    assert.deepEqual(logic.storyBadge(now + 23 * 86400_000 + 5000, now), { unit: "days", value: 23 });
    assert.deepEqual(logic.storyBadge(now + 86400_000 - 1, now), { unit: "hours", value: 23 });
    assert.deepEqual(logic.storyBadge(now + 40 * 60_000, now), { unit: "minutes", value: 40 });
    assert.deepEqual(logic.storyBadge(now + 20_000, now), { unit: "minutes", value: 1 });
    assert.deepEqual(logic.storyBadge(now, now), { unit: "done", value: 0 });
});

test("Unknown styles fall back to the default", () => {
    assert.equal(logic.storyCountdownStyle("neon"), "neon");
    assert.equal(logic.storyCountdownStyle("hologram"), "glass");
    assert.equal(logic.storyCountdownStyle(null), "glass");
    assert.equal(logic.storyCountdownAccent("white"), "white");
    assert.equal(logic.storyCountdownAccent("teal"), "pink");
});

test("Unknown item kinds and media types are skipped, empty rings dropped", () => {
    const item = (id, extra = {}) => ({ id, kind: "free", mediaType: "image", mediaUrl: "https://x/a.webp", ...extra });
    const rings = logic.storySanitizeRings([
        { id: "official", items: [item(1), item(2, { mediaType: "video" }), item(3, { kind: "poll" })] },
        { id: "game-5", items: [item(4, { mediaType: "video" })] },
        { id: "game-6", items: [item(5, { kind: "countdown" }), item(6, { mediaUrl: "" })] },
        { id: 7, items: [item(8)] },
        null,
    ]);
    assert.deepEqual(
        rings.map((r) => [r.id, r.items.map((i) => i.id)]),
        [
            ["official", [1]],
            ["game-6", [5]],
        ],
    );
    assert.deepEqual(logic.storySanitizeRings(null), []);
    assert.deepEqual(logic.storySanitizeRings({}), []);
});

test("Unseen rings come first and keep server order", () => {
    const ring = (id, ...ids) => ({ id, items: ids.map((n) => ({ id: n, kind: "free", mediaType: "image", mediaUrl: "u" })) });
    const rings = [ring("a", 1, 2), ring("b", 3), ring("c", 4), ring("d", 5, 6)];
    const seen = new Set([1, 2, 4, 5]);

    assert.deepEqual(
        logic.storyOrderRings(rings, seen).map((r) => r.id),
        ["b", "d", "a", "c"],
    );
    assert.equal(logic.storyRingSeen(rings[0], seen), true);
    assert.equal(logic.storyRingSeen(rings[3], seen), false);
    assert.equal(logic.storyStartIndex(rings[3], seen), 1);
    assert.equal(logic.storyStartIndex(rings[0], seen), 0);
});
