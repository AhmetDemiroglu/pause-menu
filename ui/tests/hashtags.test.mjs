import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Module } from "node:module";
import ts from "typescript";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const webFile = join(here, "..", "src/core/lib/hashtags.ts");
const mobileFile = join(repo, "mobile-ui/src/utils/hashtags.ts");
const backendFile = join(repo, "backend/GGHub.Core/Specifications/HashtagTokens.cs");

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

const tags = load(webFile);

test("Mobile copy is byte-identical to the web copy", () => {
    assert.ok(readFileSync(webFile).equals(readFileSync(mobileFile)), "mobile-ui/src/utils/hashtags.ts drifted");
});

test("Pattern and per-post cap match the backend source of truth", () => {
    const cs = readFileSync(backendFile, "utf8");
    const pattern = /PatternSource = @"([^"]+)"/.exec(cs)?.[1];
    const cap = Number(/MaxHashtagsPerPost = (\d+)/.exec(cs)?.[1]);
    assert.equal(tags.HASHTAG_PATTERN_SOURCE, pattern);
    assert.equal(tags.HASHTAG_MAX_PER_POST, cap);
    // Hermes: lookbehind kullanilmaz.
    assert.ok(!tags.HASHTAG_PATTERN_SOURCE.includes("(?<"));
});

// Backend HashtagTests ile AYNI tablo: biri degisirse digeri de degismeli.
test("Finds tags the backend finds", () => {
    const cases = [
        ["bugun #soulslike gunu", "soulslike"],
        ["#indie ile basla", "indie"],
        ["(#co_op) parantez", "co_op"],
        ["satir\n#yeni satir basi", "yeni"],
        ["#Şövalye2 oynadim", "şövalye2"],
    ];
    for (const [text, key] of cases) assert.deepEqual(tags.parseHashtags(text), [key], text);
});

test("Ignores what the backend ignores", () => {
    const cases = [
        "C# ogreniyorum",
        "a#b bitisik",
        "#2026 yalniz rakam",
        "#a tek harf",
        "https://site.test/#bolum baglanti",
        "&#39; html varligi",
        "##cift isaret",
        "selam @[g:12] etiket",
    ];
    for (const text of cases) assert.deepEqual(tags.parseHashtags(text), [], text);
});

test("Turkish casing collapses to one key and the cap is five", () => {
    assert.equal(tags.hashtagKey("İstanbul"), "istanbul");
    assert.equal(tags.hashtagKey("ISTANBUL"), "istanbul");
    assert.equal(tags.hashtagKey("#istanbul"), "istanbul");
    assert.deepEqual(tags.parseHashtags("#İstanbul #istanbul #ISTANBUL"), ["istanbul"]);
    assert.equal(tags.parseHashtags("#aa #bb #cc #dd #ee #ff #gg").length, 5);
});

test("Segments keep every character and leave the sixth tag as plain text", () => {
    const text = "selam (#Indie) ve #roguelike!";
    const segments = tags.splitHashtags(text);
    assert.equal(segments.map((s) => s.value).join(""), text);
    assert.deepEqual(
        segments.filter((s) => s.kind === "hashtag").map((s) => [s.value, s.key]),
        [["#Indie", "indie"], ["#roguelike", "roguelike"]],
    );

    const many = "#aa #bb #cc #dd #ee #ff #aa";
    const parts = tags.splitHashtags(many);
    assert.equal(parts.map((s) => s.value).join(""), many);
    assert.deepEqual(parts.filter((s) => s.kind === "hashtag").map((s) => s.key), ["aa", "bb", "cc", "dd", "ee", "aa"]);
});

test("Active pattern opens on a half-typed tag only", () => {
    const active = new RegExp(tags.ACTIVE_HASHTAG_PATTERN_SOURCE, "u");
    assert.equal(active.exec("bak #so")?.[2], "so");
    assert.equal(active.exec("#")?.[2], "");
    assert.equal(active.exec("bak #so ")?.[2], undefined);
    assert.equal(active.exec("C#")?.[2], undefined);
    assert.equal(active.exec("@#DR")?.[2], undefined);
});
