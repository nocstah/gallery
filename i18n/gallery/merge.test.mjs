import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  checkOverlay,
  enTag,
  hasEnglishDefinition,
  mergeLocale,
  orphanedKeyProblem,
  parseOverrides,
  translationOnlyProblem,
  unpinnedTranslationProblem,
} from "./merge.mjs";

const upstream = {
  a: "up a",
  admin: { b: "up b", c: "up c" },
  d: "up d",
  e: "up e",
};

test("upstream wins unless listed; exclusive drops untranslated upstream", () => {
  const overlay = {
    a: "fork a",
    admin: { b: "fork b", x: "fork x" },
    z: "fork z",
  };
  const overrides = new Map([
    ["admin.b", "override"],
    ["d", "exclusive"],
    ["e", "override"],
  ]);
  assert.deepEqual(mergeLocale(upstream, overlay, overrides), {
    a: "up a",
    admin: { b: "fork b", c: "up c", x: "fork x" },
    e: "up e",
    z: "fork z",
  });
});

test("an exclusive key keeps the overlay translation where there is one", () => {
  assert.equal(
    mergeLocale(upstream, { d: "fork d" }, new Map([["d", "exclusive"]])).d,
    "fork d",
  );
});

test("overrides.txt lines parse mode and en tag in any order", () => {
  assert.deepEqual(
    parseOverrides(
      "# c\na\nb exclusive\nc en:0123abcd\nd en:0123abcd exclusive\n",
    ),
    [
      { key: "a", mode: "override", en: undefined },
      { key: "b", mode: "exclusive", en: undefined },
      { key: "c", mode: "override", en: "0123abcd" },
      { key: "d", mode: "exclusive", en: "0123abcd" },
    ],
  );
  assert.throws(() => parseOverrides("a en:xyz"), /cannot parse/);
});

test("a translation-only override fails when upstream rewords its English", () => {
  const tag = enTag("Old text");
  assert.equal(translationOnlyProblem("k", tag, "Old text"), undefined);
  assert.match(
    translationOnlyProblem("k", tag, "New text"),
    /upstream reworded/,
  );
  assert.match(
    translationOnlyProblem("k", undefined, "Old text"),
    /without en:/,
  );
});

test("a translation of an upstream key the locale lacks must be pinned", () => {
  assert.match(
    unpinnedTranslationProblem("zh_Hant.json", "k", "Old text"),
    new RegExp(`"k en:${enTag("Old text")}"`),
  );
});

test("hasEnglishDefinition accepts upstream keys, fork keys, and CLDR plural categories only", () => {
  const en = { up_key: "Up", admin: { existing: "Admin" } };
  const galleryEn = {
    fork_key: "Fork",
    photo_count: { one: "{count} photo", other: "{count} photos" },
  };
  assert.equal(hasEnglishDefinition(en, galleryEn, ["up_key"]), true);
  assert.equal(hasEnglishDefinition(en, galleryEn, ["fork_key"]), true);
  assert.equal(
    hasEnglishDefinition(en, galleryEn, ["photo_count", "few"]),
    true,
  );
  assert.equal(
    hasEnglishDefinition(en, galleryEn, ["photo_count", "many"]),
    true,
  );
  assert.equal(
    hasEnglishDefinition(en, galleryEn, ["photo_count", "bogus"]),
    false,
  );
  assert.equal(hasEnglishDefinition(en, galleryEn, ["admin", "few"]), false);
  assert.equal(hasEnglishDefinition(en, galleryEn, ["orphan_key"]), false);
});

test("checkOverlay flags orphaned keys while keeping translation-only overrides and CLDR plurals", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "i18n-merge-test-"));
  const gallery = path.join(root, "gallery");
  fs.mkdirSync(gallery);
  try {
    const upEn = { up_key: "Upstream text" };
    const galEn = {
      fork_key: "Fork text",
      photo_count: { one: "{count} photo", other: "{count} photos" },
    };
    fs.writeFileSync(path.join(root, "en.json"), JSON.stringify(upEn));
    fs.writeFileSync(path.join(root, "pl.json"), JSON.stringify({}));
    fs.writeFileSync(path.join(gallery, "en.json"), JSON.stringify(galEn));
    fs.writeFileSync(
      path.join(gallery, "overrides.txt"),
      `up_key en:${enTag(upEn.up_key)}\n`,
    );
    fs.writeFileSync(
      path.join(gallery, "pl.json"),
      JSON.stringify({
        up_key: "Tekst z nadpisania",
        fork_key: "Tekst forka",
        photo_count: {
          one: "{count} zdjęcie",
          few: "{count} zdjęcia",
          many: "{count} zdjęć",
          other: "{count} zdjęć",
        },
        dead_key: "Sierota",
        admin: { dead_nested: "Sierota" },
      }),
    );

    const problems = checkOverlay({ gallery, upstream: root });
    assert.deepEqual(problems, [
      orphanedKeyProblem("pl.json", "dead_key"),
      orphanedKeyProblem("pl.json", "admin.dead_nested"),
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
