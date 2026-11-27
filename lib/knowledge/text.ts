import { KNOWLEDGE_LIMITS } from "./types";

// Language-aware text helpers for the knowledge library.
// tokenize() turns text into search terms that match across small spelling differences:
// accents (café = cafe), Arabic letter forms (أ/إ/آ = ا, ة = ه, ى = ي), Arabic prefixes (والكتاب ≈ كتاب),
// simple English endings (booking = book), and Chinese/Japanese/Thai written without spaces (character pairs).

const EN_STOP = new Set(
  "a an and are as at be but by can do does for from has have how i if in is it its me my no not of on or our so than that the their them then there these they this to us was we were what when where which who why will with you your".split(
    " ",
  ),
);
// Stored in normalized form (see normalizeArabic).
const AR_STOP = new Set(["في", "من", "علي", "الي", "عن", "مع", "هذا", "هذه", "ذلك", "التي", "الذي", "ان", "او", "ما", "هل", "كم", "هو", "هي", "انا", "نحن", "لا", "نعم", "كان", "قد", "ثم", "كل"]);

const NO_SPACE_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const SEGMENTS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]+|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]+/gu;
const ARABIC = /\p{Script=Arabic}/u;

/** Accents and Arabic diacritics/hamza marks go away (NFKD splits أ into ا + mark). */
function fold(word: string) {
  return word
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ـ/g, "") // tatweel
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)) // Arabic-Indic digits
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)) // Persian digits
    .toLowerCase();
}

function normalizeArabic(w: string) {
  return w.replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
}

function stemArabic(w: string) {
  if (w.length > 3 && /^[وفبل]/.test(w) && w.length - 1 >= 3) w = w.slice(1);
  if (w.startsWith("ال") && w.length - 2 >= 3) w = w.slice(2);
  return w;
}

function stemLatin(w: string) {
  const undouble = (s: string) => (/([b-df-hj-np-tv-z])\1$/.test(s) ? s.slice(0, -1) : s);
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (w.endsWith("ing") && w.length - 3 >= 3) return undouble(w.slice(0, -3));
  if (w.endsWith("ed") && w.length - 2 >= 3) return undouble(w.slice(0, -2));
  if (w.endsWith("s") && !w.endsWith("ss") && w.length - 1 >= 3) return w.slice(0, -1);
  return w;
}

function bigrams(run: string): string[] {
  const chars = [...run];
  if (chars.length === 1) return chars;
  return chars.slice(0, -1).map((c, i) => c + chars[i + 1]);
}

export function tokenize(text: string): string[] {
  const out: string[] = [];
  // \p{M} keeps Arabic diacritics and combining accents inside the word; fold() removes them.
  for (const word of text.match(/[\p{L}\p{N}\p{M}]+/gu) ?? []) {
    for (const seg of word.match(SEGMENTS) ?? []) {
      if (NO_SPACE_SCRIPT.test(seg)) {
        out.push(...bigrams(seg));
        continue;
      }
      let w = fold(seg);
      if (!w) continue;
      if (ARABIC.test(w)) {
        w = normalizeArabic(w);
        if (AR_STOP.has(w)) continue;
        w = stemArabic(w);
        if (AR_STOP.has(w)) continue;
      } else {
        if (EN_STOP.has(w)) continue;
        w = stemLatin(w);
      }
      out.push(w);
    }
  }
  return out;
}

const LATIN_HINTS: Record<string, string[]> = {
  en: ["the", "and", "is", "are", "you", "with", "for", "our", "your", "to"],
  es: ["el", "la", "los", "las", "y", "es", "para", "con", "que", "nuestro"],
  fr: ["le", "la", "les", "et", "est", "pour", "avec", "vous", "nous", "des"],
  de: ["der", "die", "das", "und", "ist", "mit", "für", "sie", "wir", "nicht"],
};

/** Main language of a text, from its writing system and common words. */
export function detectLanguage(text: string): string {
  const sample = text.slice(0, 5000);
  const count = (re: RegExp) => (sample.match(re) ?? []).length;
  const scripts: [string, number][] = [
    ["ar", count(/\p{Script=Arabic}/gu)],
    ["ja", count(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu)],
    ["zh", count(/\p{Script=Han}/gu)],
    ["th", count(/\p{Script=Thai}/gu)],
    ["latin", count(/\p{Script=Latin}/gu)],
  ];
  // Japanese mixes Han with kana: any real amount of kana means Japanese.
  if (scripts[1][1] > 5) return "ja";
  const [top, n] = scripts.sort((a, b) => b[1] - a[1])[0];
  if (n === 0) return "other";
  if (top !== "latin") return top;
  const words = sample.toLowerCase().match(/\p{L}+/gu) ?? [];
  let best = "other";
  let bestHits = 0;
  for (const [lang, hints] of Object.entries(LATIN_HINTS)) {
    const hits = words.filter((w) => hints.includes(w)).length;
    if (hits > bestHits) [best, bestHits] = [lang, hits];
  }
  return best;
}

/** Splits text into ~1,000-char passages that overlap by ~150 chars; a heading always starts a new passage. */
export function chunkText(text: string, meta: { title: string; url?: string }): { title: string; url?: string; text: string }[] {
  const { chunkChars, overlapChars } = KNOWLEDGE_LIMITS;
  const out: string[] = [];

  const tail = (s: string) => {
    const space = s.indexOf(" ", Math.max(0, s.length - overlapChars));
    return space === -1 ? "" : s.slice(space + 1);
  };
  const pieces = (section: string) =>
    section
      .split(/\n+/)
      .flatMap((line) => line.split(/(?<=[.!?。！？؟])\s+/))
      .map((p) => p.trim())
      .filter(Boolean)
      .flatMap((p) => {
        // A single sentence longer than a passage is cut at spaces.
        const parts: string[] = [];
        while (p.length > chunkChars) {
          const cut = p.lastIndexOf(" ", chunkChars) > chunkChars / 2 ? p.lastIndexOf(" ", chunkChars) : chunkChars;
          parts.push(p.slice(0, cut).trim());
          p = p.slice(cut).trim();
        }
        return p ? [...parts, p] : parts;
      });

  for (const section of text.split(/\n(?=#{1,6} )/)) {
    let cur = "";
    for (const p of pieces(section)) {
      if (!cur) {
        cur = p;
      } else if (cur.length + 1 + p.length <= chunkChars) {
        cur += " " + p;
      } else {
        out.push(cur);
        const t = tail(cur);
        cur = t ? `${t} ${p}` : p;
      }
    }
    if (cur.trim()) out.push(cur);
  }
  return out.map((t) => ({ title: meta.title, ...(meta.url ? { url: meta.url } : {}), text: t }));
}
