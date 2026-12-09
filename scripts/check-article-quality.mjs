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
function assetIdentity(url) {
  if (!url) return null;
  // Ignore query/fragment aliases and percent encoding of unreserved characters.
  const path = url.pathname.replace(/%[0-9a-f]{2}/gi, (encoded) => {
    const character = String.fromCharCode(Number.parseInt(encoded.slice(1), 16));
    return /^[A-Za-z0-9._~-]$/.test(character) ? character : encoded.toUpperCase();
  });
  return url.origin + path;
}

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

function visible(el) {
  if (el.closest(ignored)) return false;
  for (let node = el; node; node = node.parentElement) {
    if (node.style?.display === "none" || ["hidden", "collapse"].includes(node.style?.visibility)
        || node.style?.opacity === "0" || node.style?.contentVisibility === "hidden") return false;
    if (node.localName === "details" && !node.open) {
      const summary = node.querySelector(":scope > summary");
      if (!summary?.contains(el)) return false;
    }
  }
  return true;
}

function figureImages(body) {
  return [...body.querySelectorAll("figure img")].filter(visible);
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

const auxiliaryHeadings = new Map([
  ["sources", /^(?:出典(?:と確認範囲)?|参考(?:資料|文献)|(?:sources|references)(?: and (?:scope|limitations))?)$/iu],
  ["related", /^(?:関連(?:記事|資料|情報|リンク)|あわせて読みたい|related (?:articles|links|reading))$/iu],
]);

function sectionHeading(el) {
  return text(el.textContent).replace(/\s+/g, " ");
}

function auxiliaryKind(heading) {
  const section = heading.closest("section[data-article-section]");
  if (!section || section !== heading.closest("section")) return null;
  const kind = section.dataset.articleSection;
  if (!auxiliaryHeadings.get(kind)?.test(sectionHeading(heading))) return null;
  // A marked block must have the right heading, only one visible heading,
  // and at least one real reference link. Markup cannot exempt a whole chapter.
  const headings = [...section.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter(visible);
  if (headings.length !== 1 || headings[0] !== heading) return null;
  if (section.querySelector("table, pre, form, figure")) return null;
  if (![...section.querySelectorAll("a[href]")].some((a) => visible(a) && meaningful(a.textContent)
      && Boolean(assetUrl(a.getAttribute("href"), SITE_URL))
      && !a.getAttribute("href").trim().startsWith("#"))) return null;
  return kind;
}

function normalizedDrawingShape(node) {
  const attributes = [...node.attributes].filter((attr) => attr.name !== "id" && !attr.name.startsWith("aria-"))
    .map((attr) => [attr.name, attr.value.trim()]);
  attributes.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const children = [...node.childNodes].flatMap((child) => {
    if (child.nodeType === 1) return [normalizedDrawingShape(child)];
    if (child.nodeType === 3 && text(child.textContent)) return [text(child.textContent).replace(/\s+/g, " ")];
    return [];
  });
  return [node.localName, attributes, children];
}

function explanatoryAssets(el, expected, social, twitter, hasFile, fileIdentity, bad) {
  if (!visible(el) || el.closest("header")) return null;
  const figure = el.closest("figure");
  const alt = el.localName === "img"
    ? el.getAttribute("alt")
    : el.getAttribute("aria-label") || el.querySelector("title")?.textContent;
  if (!meaningful(alt)) { bad.add("図の内容が分かる代替文がない"); return null; }
  const caption = figure?.querySelector(":scope > figcaption");
  if (!caption || !visible(caption) || !meaningful(caption.textContent)) {
    bad.add("figure の説明キャプションがない"); return null;
  }
  if (el.localName === "svg") {
    // A role, wrapper ID or accessible name is not a visually distinct diagram.
    const shapes = [...el.querySelectorAll("path, rect, circle, ellipse, line, polyline, polygon, text, image")];
    if (!shapes.length) { bad.add("インラインSVGに図形やラベルがない"); return null; }
    return new Set(["svg:" + JSON.stringify(shapes.map(normalizedDrawingShape))]);
  }
  const image = assetUrl(el.getAttribute("src"), expected);
  if (!image) { bad.add("img に有効な src がない"); return null; }
  const images = [image, ...responsiveUrls(el).map((src) => assetUrl(src, expected)).filter(Boolean)];
  const blob = (url) => fileIdentity(localAssetPath(url, expected));
  const socialBlobs = new Set([blob(social), blob(twitter)].filter(Boolean));
  if (images.some((url) => assetIdentity(url) === assetIdentity(social) || assetIdentity(url) === assetIdentity(twitter)
      || socialBlobs.has(blob(url))
      || /(?:^|[/_.-])(?:icon|favicon|logo|ogp|placeholder|spacer)(?:[/_.-]|$)/i.test(url.pathname))
      || [el.getAttribute("width"), el.getAttribute("height")].some((n) => /^[12]$/.test(n ?? ""))) {
    bad.add("OGP・アイコン・プレースホルダーは本文の説明図に数えない"); return null;
  }
  const imageFile = localAssetPath(image, expected);
  if (image.origin === expected.origin && (!imageFile || !hasFile(imageFile))) {
    bad.add("本文画像のファイルがコミット対象にない: " + image.pathname); return null;
  }
  return new Set(images.flatMap((url) => {
    const key = assetIdentity(url);
    const oid = blob(url);
    return oid ? [key, "git:" + oid] : [key];
  }));
}

function articleSections(body, inspect) {
  const roots = [...body.querySelectorAll("main, article")].filter((node) => visible(node)
    && !node.parentElement.closest("main, article"));
  const all = [];
  let withAnyValidFigure = false;
  for (const root of roots.length ? roots : [body]) {
    const sections = [];
    let current = null;
    // h2 is the editorial unit for both flat and explicitly sectioned articles.
    for (const el of root.querySelectorAll("h2, img, svg[role='img']")) {
      if (!visible(el) || (el.localName === "h2" && el.closest("figure, svg"))) continue;
      if (el.localName === "h2") {
        current = { heading: el, container: el.closest("section"), figures: [] };
        sections.push(current);
        continue;
      }
      const keys = inspect(el);
      if (!keys) continue;
      withAnyValidFigure = true;
      if (current && (!current.container || current.container.contains(el))) current.figures.push(keys);
    }
    // Restrict optional exemptions to one sources and one related block at the end.
    const used = new Set();
    while (sections.length) {
      const kind = auxiliaryKind(sections.at(-1).heading);
      if (!kind || used.has(kind)) break;
      used.add(kind);
      sections.pop();
    }
    all.push(...sections);
  }
  return { all, withAnyValidFigure };
}

function referencedLocalImages(file, html, changedAssets) {
  const { window } = new JSDOM(html);
  try {
    const expected = new URL(routeFor(file.slice("public/".length)), SITE_URL);
    const { head, body } = window.document;
    const social = [...head.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"]')]
      .map((el) => el.getAttribute("content"));
    const figures = figureImages(body).flatMap((el) => [el.getAttribute("src"), ...responsiveUrls(el)]);
    return new Set([...social, ...figures].map((src) => localAssetPath(assetUrl(src, expected), expected))
      .filter((asset) => changedAssets.has(asset)));
  } finally { window.close(); }
}

export function articleProblems(file, html, hasFile, fileIdentity = () => null) {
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

  const bad = new Set();
  const twitterImage = assetUrl(twitter, expected);
  const { all: sections, withAnyValidFigure } = articleSections(doc.body,
    (el) => explanatoryAssets(el, expected, social, twitterImage, hasFile, fileIdentity, bad));
  if (!withAnyValidFigure) {
    fail("本文に説明図を1点以上入れてください。figure 内の画像に代替文と figcaption を付けます。"
      + (bad.size ? " 確認結果: " + [...bad].slice(0, 4).join("／") : " OGPのみでは通りません。"));
  }
  const uses = new Map();
  for (const section of sections) {
    for (const key of new Set(section.figures.flatMap((figure) => [...figure]))) {
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  for (const section of sections) {
    if (section.figures.some((figure) => [...figure].every((key) => uses.get(key) === 1))) continue;
    const heading = sectionHeading(section.heading) || "(タイトルなし)";
    fail("節「" + heading.slice(0, 90) + "」に、この節だけで使う説明図を1点以上入れてください。"
      + (section.figures.length ? " 他の節と使い回しの図は数えません。" : ""));
  }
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
function gitSnapshot(staged, ref) {
  const indexed = staged ? git("ls-files", "--stage", "-z", "--", "public/")
    : git("ls-tree", "-r", "-z", ref, "--", "public/");
  const entries = new Map(paths(indexed).map((entry) => {
    const separator = entry.indexOf("\t");
    const [mode, second, third] = entry.slice(0, separator).split(" ");
    // The index has mode/OID/stage; the tree has mode/type/OID.
    const oid = staged && third === "0" ? second : !staged && second === "blob" ? third : null;
    return [entry.slice(separator + 1), { mode, oid }];
  }));
  const hasFile = (file) => {
    const entry = entries.get(file);
    return /^100[67]/.test(entry?.mode ?? "") && Boolean(entry?.oid);
  };
  const fileIdentity = (file) => hasFile(file) ? entries.get(file).oid : null;
  return { entries, hasFile, fileIdentity };
}

function newProblems(previous, current) {
  const counts = new Map();
  for (const message of previous) counts.set(message, (counts.get(message) ?? 0) + 1);
  return current.filter((message) => {
    const count = counts.get(message) ?? 0;
    if (!count) return true;
    counts.set(message, count - 1);
    return false;
  });
}

export function main(args = process.argv.slice(2)) {
  const staged = args.length === 1 && args[0] === "--staged";
  if (!staged && !(args.length === 3 && args[0] === "--base"
      && args.slice(1).every((value) => /^[0-9a-f]{40}$/.test(value)))) {
    throw new Error("使い方: node scripts/check-article-quality.mjs --staged / --base <base-sha> <head-sha>");
  }
  const [base, head] = staged ? ["HEAD", ""] : [git("merge-base", args[1], args[2]).trim(), args[2]];
  const diff = staged ? ["--cached"] : [base, head];
  const changed = paths(git("diff", "--name-only", "-z", "--no-renames", "--diff-filter=AMT", ...diff, "--", "public/"));
  const { entries, hasFile, fileIdentity } = gitSnapshot(staged, head);
  const checkedArticles = new Set();
  let articles = 0;
  let failures = 0;
  for (const file of changed.filter(isArticle)) {
    if (!hasFile(file)) { console.error(file + ": 通常のHTMLファイルをコミットしてください。"); failures++; continue; }
    const html = git("show", head + ":" + file);
    const previous = optional(base + ":" + file);
    const relative = file.slice("public/".length);
    if (previous !== null && contentFingerprint(previous, relative) === contentFingerprint(html, relative)) continue;
    articles++;
    checkedArticles.add(file);
    for (const message of articleProblems(file, html, hasFile, fileIdentity)) {
      console.error(file + ": " + message);
      failures++;
    }
  }
  // Changes to images must not make an otherwise unchanged article regress.
  // Inspect selected snapshots, not the worktree. A new named asset alone
  // cannot replace an existing image; ordinary new-article PRs avoid this scan.
  const removed = new Set(paths(git("diff", "--name-only", "-z", "--no-renames",
    "--diff-filter=DT", ...diff, "--", "public/")).filter((file) => !hasFile(file)));
  const possibleReplacements = paths(git("diff", "--name-only", "-z", "--no-renames",
    "--diff-filter=MT", ...diff, "--", "public/")).filter((file) => !isArticle(file) && hasFile(file));
  const old = possibleReplacements.length ? gitSnapshot(false, base) : null;
  const replaced = new Set(possibleReplacements.filter((file) =>
    old.hasFile(file) && old.fileIdentity(file) !== fileIdentity(file)));
  const changedAssets = new Set([...removed, ...replaced]);
  if (changedAssets.size) {
    for (const file of [...entries.keys()].filter(isArticle).filter(hasFile)) {
      const html = git("show", head + ":" + file);
      const referenced = referencedLocalImages(file, html, changedAssets);
      for (const asset of referenced) {
        if (!removed.has(asset)) continue;
        console.error(file + ": 参照したまま削除または置換された画像: " + asset);
        failures++;
      }
      if (checkedArticles.has(file) || ![...referenced].some((asset) => replaced.has(asset))) continue;
      const previous = optional(base + ":" + file);
      if (previous === null) continue; // A new article was already checked.
      const before = articleProblems(file, previous, old.hasFile, old.fileIdentity);
      const after = articleProblems(file, html, hasFile, fileIdentity);
      articles++;
      for (const message of newProblems(before, after)) {
        console.error(file + ": " + message);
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
