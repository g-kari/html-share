import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { contentFingerprint } from "./rss-feed.mjs";
import { routeFor, SITE_URL } from "./social-metadata.mjs";
import { isTechnologyArchive } from "./split-technology-updates.mjs";

const nonArticles = new Set([
  "404.html", "comment-prototype.html", "glossary.html", "test.html",
  "vulnerabilities.html", "technology-updates.html",
  "vulnerabilities/archive.html", "technology-updates/archive.html",
  "technology-updates/history.html",
]);
export function isArticle(file) {
  if (!file.startsWith("public/") || !file.endsWith(".html")) return false;
  const page = file.slice("public/".length);
  return !nonArticles.has(page) && !/(?:^|\/)index\.html$/.test(page)
    && !isTechnologyArchive(page)
    && !/^(?:assets\/|vulnerabilities\/archive\/)/.test(page);
}

const text = (value) => value?.trim() ?? "";
const ignored = "nav, footer, aside, template, noscript, [hidden], [inert], [aria-hidden='true'], [role='presentation'], [role='none']";
const placeholder = /^(?:image|picture|diagram|placeholder|photo|icon|logo|画像|写真|図|図解|挿絵|アイコン|ロゴ)[\s\d０-９.。:：-]*$/i;
const meaningful = (value) => Boolean(text(value) && !placeholder.test(text(value)));
function assetUrl(raw, base) {
  if (!text(raw)) return null;
  try {
    const url = new URL(raw, base);
    return url.protocol === "https:" && !url.username && !url.password ? url : null;
  } catch { return null; }
}
function assetIdentity(url) { return url ? url.origin + url.pathname : null; }

function localAssetPath(url, base) {
  if (!url || url.origin !== base.origin) return null;
  let relative;
  try { relative = decodeURIComponent(url.pathname.slice(1)); } catch { return null; }
  if (!relative || relative.split("/").some((part) => !part || part === "." || part === "..")) return null;
  return "public/" + relative;
}

const asciiWhitespace = (char) => /[\t\n\f\r ]/.test(char ?? "");

// An HTML srcset URL token can itself contain commas (for example a data URL).
// Only separate URLs at trailing separators or commas outside descriptors.
function srcsetUrls(value) {
  const urls = [];
  const raw = value ?? "";
  let i = 0;
  while (i < raw.length) {
    while (i < raw.length && (asciiWhitespace(raw[i]) || raw[i] === ",")) i++;
    const start = i;
    while (i < raw.length && !asciiWhitespace(raw[i])) i++;
    if (i === start) break;
    const token = raw.slice(start, i);
    urls.push(token.replace(/,+$/, ""));
    if (token.endsWith(",")) continue;
    let parens = 0;
    while (i < raw.length) {
      const char = raw[i++];
      if (char === "," && parens === 0) break;
      if (char === "(") parens++;
      else if (char === ")" && parens > 0) parens--;
    }
  }
  return urls;
}

function figureImages(body) {
  return [...body.querySelectorAll("figure img")].filter((el) => !el.closest(ignored)
    && el.style.display !== "none" && el.style.visibility !== "hidden");
}

function responsiveUrls(img) {
  const urls = srcsetUrls(img.getAttribute("srcset"));
  if (img.parentElement?.localName === "picture") {
    for (let node = img.previousElementSibling; node; node = node.previousElementSibling) {
      if (node.localName === "source") urls.push(...srcsetUrls(node.getAttribute("srcset")));
    }
  }
  return urls;
}

function referencedRemovedImages(file, html, removed) {
  const { window } = new JSDOM(html);
  try {
    const expected = new URL(routeFor(file.slice("public/".length)), SITE_URL);
    const { head, body } = window.document;
    const social = [...head.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"]')]
      .map((el) => el.getAttribute("content"));
    const figures = figureImages(body).flatMap((el) => [el.getAttribute("src"), ...responsiveUrls(el)]);
    return new Set([...social, ...figures].map((src) => localAssetPath(assetUrl(src, expected), expected))
      .filter((asset) => removed.has(asset)));
  } finally { window.close(); }
}

export function articleProblems(file, html, hasFile) {
  const errors = [];
  const fail = (message) => errors.push(message);
  const doc = new JSDOM(html).window.document;
  const expected = new URL(routeFor(file.slice("public/".length)), SITE_URL);
  const head = doc.head;
  const metas = (field, key = "name") => head.querySelectorAll('meta[' + key + '="' + field + '"]');
  if (doc.doctype?.name !== "html") fail("HTML5 の <!doctype html> を記載してください。");
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(text(doc.documentElement.lang))) {
    fail("html の lang を指定してください。日本語の記事は lang=\"ja\" です。");
  }
  if (head.querySelector("meta[charset]")?.getAttribute("charset")?.toLowerCase() !== "utf-8") {
    fail("head に <meta charset=\"utf-8\"> を記載してください。");
  }
  if (!/width\s*=\s*device-width/i.test(metas("viewport")[0]?.content ?? "")) {
    fail("head の meta viewport に width=device-width を指定してください。");
  }
  if (!text(head.querySelector("title")?.textContent)) fail("head の title を記載してください。");
  if (!text(metas("description")[0]?.content)) fail("head の meta description を記載してください。");
  const canonical = head.querySelectorAll('link[rel~="canonical"]');
  if (canonical.length !== 1 || canonical[0].getAttribute("href") !== expected.href) {
    fail("head の canonical を一つにし、" + expected.href + " を指定してください。");
  }
  if (!Array.from(doc.body.querySelectorAll("h1")).some((h) => !h.closest(ignored) && text(h.textContent))) {
    fail("読者に表示される h1 を本文に置いてください。");
  }
  const og = metas("og:image", "property")[0]?.content;
  const twitter = metas("twitter:image")[0]?.content;
  const social = assetUrl(og, expected);
  if (!/^https:\/\//i.test(og ?? "") || !social || twitter !== og
      || social.origin === expected.origin && social.pathname === "/assets/html-share-card-v1.png") {
    fail("記事専用の公開HTTPS画像を og:image と twitter:image に同じURLで指定してください。");
  }
  const socialFile = localAssetPath(social, expected);
  if (social?.origin === expected.origin && (!socialFile || !hasFile(socialFile))) {
    fail("OGP画像のファイルがコミット対象にない: " + social.pathname);
  }
  if (!meaningful(metas("og:image:alt", "property")[0]?.content)
      || !meaningful(metas("twitter:image:alt")[0]?.content)) {
    fail("OGPとSNSカードに内容を説明する画像の代替文を指定してください。");
  }

  const roots = Array.from(doc.body.querySelectorAll("main, article")).filter((node) => !node.closest(ignored));
  const scope = roots.length > 0 ? roots : [doc.body];
  const candidates = new Set(scope.flatMap((root) => Array.from(root.querySelectorAll("img, svg[role='img']"))));
  const bad = [];
  const valid = [...candidates].some((el) => {
    if (el.closest(ignored) || el.style.display === "none" || el.style.visibility === "hidden") return false;
    // An opening hero is separate from explanatory figures in the article body.
    if (el.closest("header")) return false;
    const figure = el.closest("figure");
    const alt = el.localName === "img"
      ? el.getAttribute("alt")
      : el.getAttribute("aria-label") || el.querySelector("title")?.textContent;
    if (!meaningful(alt)) { bad.push("図の内容が分かる代替文がない"); return false; }
    if (!meaningful(figure?.querySelector(":scope > figcaption")?.textContent)) {
      bad.push("figure の説明キャプションがない"); return false;
    }
    if (el.localName === "svg") {
      // Referenced SVG icons and empty placeholders do not count as diagrams.
      if (!el.querySelector("path, rect, circle, ellipse, line, polyline, polygon, text, image")) {
        bad.push("インラインSVGに図形やラベルがない"); return false;
      }
      return true;
    }
    const image = assetUrl(el.getAttribute("src"), expected);
    if (!image) { bad.push("img に有効な src がない"); return false; }
    if (assetIdentity(image) === assetIdentity(social) || assetIdentity(image) === assetIdentity(assetUrl(twitter, expected))
        || /(?:^|[/_.-])(?:icon|favicon|logo|ogp|placeholder|spacer)(?:[/_.-]|$)/i.test(image.pathname)
        || [el.getAttribute("width"), el.getAttribute("height")].some((n) => /^[12]$/.test(n ?? ""))) {
      bad.push("OGP・アイコン・プレースホルダーは本文の説明図に数えない"); return false;
    }
    if (image.origin === expected.origin) {
      const imageFile = localAssetPath(image, expected);
      if (!imageFile || !hasFile(imageFile)) {
        bad.push("本文画像のファイルがコミット対象にない: " + image.pathname); return false;
      }
    }
    return true;
  });
  if (!valid) fail("本文に説明図を1点以上入れてください。figure 内の画像に代替文と figcaption を付けます。"
    + ([...new Set(bad)].length ? " 確認結果: " + [...new Set(bad)].slice(0,4).join("／") : " OGPのみでは通りません。"));
  // A valid fallback or a second figure does not keep a missing selected source
  // from breaking the image on a narrow or high-density screen.
  const responsive = new Map();
  for (const img of figureImages(doc.body)) {
    for (const source of responsiveUrls(img)) {
      const url = assetUrl(source, expected);
      const path = localAssetPath(url, expected);
      if (path && !hasFile(path)) responsive.set(path, url.pathname);
    }
  }
  for (const path of responsive.values()) fail("本文画像の切替候補がコミット対象にない: " + path);
  doc.defaultView?.close();
  return errors;
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
const optional = (spec) => {
  try { return git("show", spec); } catch (error) {
    // Called only after listing changed paths. A new article has no base blob.
    if (error.status === 128) return null;
    throw error;
  }
};
const paths = (output) => output.split("\0").filter(Boolean);
export function main(args = process.argv.slice(2)) {
  const staged = args.length === 1 && args[0] === "--staged";
  if (!staged && !(args.length === 3 && args[0] === "--base"
      && args.slice(1).every((value) => /^[0-9a-f]{40}$/.test(value)))) {
    throw new Error("使い方: node scripts/check-article-quality.mjs --staged / --base <base-sha> <head-sha>");
  }
  const [base, head] = staged ? ["HEAD", ""] : [git("merge-base", args[1], args[2]).trim(), args[2]];
  const diff = staged ? ["--cached"] : [base, head];
  const changed = paths(git("diff", "--name-only", "-z", "--no-renames", "--diff-filter=AMT", ...diff, "--", "public/"));
  const tracked = new Set(staged
    ? paths(git("ls-files", "--cached", "-z", "--", "public/"))
    : paths(git("ls-tree", "-r", "--name-only", "-z", head, "--", "public/")));
  const modes = new Map((staged ? paths(git("ls-files", "--stage", "-z", "--", "public/"))
    : paths(git("ls-tree", "-r", "-z", head, "--", "public/"))).map((entry) =>
    [entry.slice(entry.indexOf("\t") + 1), entry.split(" ",1)[0]]));
  const hasFile = (file) => tracked.has(file) && /^100[67]/.test(modes.get(file) ?? "");
  let articles = 0;
  let failures = 0;
  for (const file of changed.filter(isArticle)) {
    if (!hasFile(file)) { console.error(file + ": 通常のHTMLファイルをコミットしてください。"); failures++; continue; }
    const html = git("show", head + ":" + file);
    const previous = optional(base + ":" + file);
    const relative = file.slice("public/".length);
    if (previous !== null && contentFingerprint(previous, relative) === contentFingerprint(html, relative)) continue;
    articles++;
    for (const message of articleProblems(file, html, hasFile)) {
      console.error(file + ": " + message);
      failures++;
    }
  }
  // An asset-only change can break an otherwise unchanged article. Check the
  // selected commit/index (never the working tree) even when another figure survives.
  const removed = new Set(paths(git("diff", "--name-only", "-z", "--no-renames",
    "--diff-filter=DT", ...diff, "--", "public/")).filter((file) => !hasFile(file)));
  if (removed.size) {
    for (const file of [...tracked].filter(isArticle).filter(hasFile)) {
      const html = git("show", head + ":" + file);
      for (const asset of referencedRemovedImages(file, html, removed)) {
        console.error(file + ": 参照したまま削除または置換された画像: " + asset);
        failures++;
      }
    }
  }
  console.log("記事品質: 対象 " + articles + " 件、指摘 " + failures + " 件");
  return failures ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = main(); }
  catch (error) { console.error(error.message); process.exitCode = 2; }
}
