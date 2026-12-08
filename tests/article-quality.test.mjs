import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { articleProblems, isArticle } from "../scripts/check-article-quality.mjs";
import { addFeedDiscovery } from "../scripts/rss-feed.mjs";

const check = fileURLToPath(new URL("../scripts/check-article-quality.mjs", import.meta.url));
const file = "public/example.html";
const ogpAsset = "public/assets/example-card-v1.webp";
const hasFile = (p) => p === "public/assets/pipeline-v1.svg" || p === ogpAsset;
const goodFigure = '<figure><img src="/assets/pipeline-v1.svg" alt="入力を検証して保存する経路"><figcaption>入力検証は保存前に実行されます。</figcaption></figure>';
const html = (figure = goodFigure) => '<!doctype html><html lang="ja"><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width"><title>検証の流れ</title>'
  + '<meta name="description" content="入力検証と保存の流れを説明します">'
  + '<link rel="canonical" href="https://share.0g0.xyz/example">'
  + '<meta property="og:image" content="https://share.0g0.xyz/assets/example-card-v1.webp">'
  + '<meta name="twitter:image" content="https://share.0g0.xyz/assets/example-card-v1.webp">'
  + '<meta property="og:image:alt" content="検証から保存への一方向の流れ">'
  + '<meta name="twitter:image:alt" content="検証から保存への一方向の流れ">'
  + '</head><body><main><h1>検証の流れ</h1><p>入力を検証してから保存します。</p>'
  + figure + '</main></body></html>';
const errors = (src) => articleProblems(file, src, hasFile).join("\n");

test("allows an explanatory local image and a labeled inline diagram", () => {
  assert.equal(errors(html()), "");
  assert.equal(errors(html('<figure><svg role="img" aria-label="受付から審査へ"><path d="M0 0 L2 2"/></svg>'
    + '<figcaption>受け付けた入力を先に審査します。</figcaption></figure>')), "");
});

test("rejects OGP-only, a reused OGP image, hidden/template figures and placeholder labels", () => {
  for (const fixture of [
    html(""),
    html(goodFigure.replace("/assets/pipeline-v1.svg", "/assets/example-card-v1.webp")),
    html(goodFigure.replace("<figure>", "<figure hidden>")),
    html("<template>" + goodFigure + "</template>"),
    html("<header>" + goodFigure + "</header>"),
    html(goodFigure.replace('alt="入力を検証して保存する経路"', 'alt="図1"')),
    html(goodFigure.replace(/<figcaption>.*?<\/figcaption>/, "")),
  ]) assert.match(errors(fixture), /説明図を1点以上/);
});

test("gives actionable metadata and missing-file diagnostics", () => {
  assert.match(errors(html().replaceAll("/assets/example-card-v1.webp", "/assets/missing-ogp.webp")), /OGP画像のファイル/);
  assert.match(errors(html().replace("/assets/pipeline-v1.svg", "/assets/missing.svg")), /コミット対象にない/);
  assert.match(errors(html().replace("https://share.0g0.xyz/example", "https://share.0g0.xyz/wrong")), /canonical/);
  assert.match(errors(html().replace('name="description"', 'name="wrong"')), /meta description/);
  assert.match(errors(html().replace('content="width=device-width"', 'content="width=800"')), /meta viewport/);
  assert.match(errors(html().replace('name="twitter:image"', 'name="wrong"')), /og:image と twitter:image/);
});

test("checks nested articles but not generated archives, index, report sources, or prototypes", () => {
  assert.equal(isArticle("public/a/b.html"), true);
  for (const p of ["public/index.html", "public/a/index.html", "public/404.html",
    "public/technology-updates/archive.html", "public/technology-updates/history.html",
    "public/vulnerabilities/archive/page-1.html", "public/technology-updates/archive/2026-11.html",
    "public/glossary.html", "public/comment-prototype.html", "public/assets/a.html",
    "reports/vulnerabilities.source.html"]) assert.equal(isArticle(p), false, p);
});

test("generated technology history cannot block an editorial pull request", () => {
  const root = mkdtempSync(join(tmpdir(), "article-quality-generated-history-"));
  const generated = "public/technology-updates/history/page-2.html";
  const authored = "public/technology-updates/history-explained.html";
  const history = (label, slug) => html("").replace("<h1>検証の流れ</h1>", "<h1>" + label + "</h1>")
    .replace('href="https://share.0g0.xyz/example"', 'href="https://share.0g0.xyz/' + slug + '"');
  try {
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const run = (...args) => spawnSync(process.execPath, [check, ...args], { cwd: root, encoding: "utf8" });
    git("init", "--quiet");
    git("config", "user.name", "Article gate fixture");
    git("config", "user.email", "quality-fixture@example.invalid");
    mkdirSync(join(root, "public/technology-updates/history"), { recursive: true });
    writeFileSync(join(root, generated), history("Generated history before rotation", "technology-updates/history/page-2"));
    git("add", "--", generated);
    git("commit", "--quiet", "-m", "Add generated history");
    const base = git("rev-parse", "HEAD").trim();
    writeFileSync(join(root, generated), history("Generated history after rotation", "technology-updates/history/page-2"));
    git("add", "--", generated);
    let result = run("--staged");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /対象 0 件、指摘 0 件/);
    git("commit", "--quiet", "-m", "Rotate history page");
    result = run("--base", base, git("rev-parse", "HEAD").trim());
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /対象 0 件、指摘 0 件/);
    writeFileSync(join(root, authored), history("An authored article missing its explanatory figure", "technology-updates/history-explained"));
    git("add", "--", authored);
    result = run("--staged");
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /history-explained\.html/);
    assert.doesNotMatch(result.stderr, /history\/page-2\.html/);
  } finally { rmSync(root, { force: true, recursive: true }); }
});

test("staged check uses the index, not the worktree, and accepts untouched old articles", () => {
  const root = mkdtempSync(join(tmpdir(), "article-quality-test-"));
  try {
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const run = (...args) => spawnSync(process.execPath, [check, ...args], { cwd: root, encoding: "utf8" });
    git("init", "--quiet");
    git("config", "user.name", "Article gate fixture");
    git("config", "user.email", "quality-fixture@example.invalid");
    mkdirSync(join(root, "public", "assets"), { recursive: true });
    writeFileSync(join(root, "public/older.html"), "<p>Legacy without figure</p>");
    git("add", "--", "public/older.html");
    git("commit", "--quiet", "-m", "legacy baseline");
    const base = git("rev-parse", "HEAD").trim();
    writeFileSync(join(root, file), html(""));
    git("add", "--", file);
    writeFileSync(join(root, file), html());
    let result = run("--staged");
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /public\/example\.html:.*説明図を1点以上/);
    writeFileSync(join(root, "public/assets/pipeline-v1.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    writeFileSync(join(root, ogpAsset), "fixture webp");
    git("add", "--", file, "public/assets/pipeline-v1.svg", ogpAsset);
    writeFileSync(join(root, file), html(""));
    result = run("--staged");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /対象 1 件、指摘 0 件/);
    git("commit", "--quiet", "-m", "valid article");
    const head = git("rev-parse", "HEAD").trim();
    result = run("--base", base, head);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /対象 1 件、指摘 0 件/);
    writeFileSync(join(root, file), addFeedDiscovery(html()));
    git("add", "--", file);
    result = run("--staged");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /対象 0 件、指摘 0 件/);
  } finally { rmSync(root, { force: true, recursive: true }); }
});

test("fails when unchanged HTML still refers to an image removed from the index or head", () => {
  const root = mkdtempSync(join(tmpdir(), "article-quality-deleted-asset-"));
  try {
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const run = (...args) => spawnSync(process.execPath, [check, ...args], { cwd: root, encoding: "utf8" });
    git("init", "--quiet");
    git("config", "user.name", "Article gate fixture");
    git("config", "user.email", "quality-fixture@example.invalid");
    mkdirSync(join(root, "public", "assets"), { recursive: true });
    const body = "public/assets/pipeline-v1.svg";
    const unused = "public/assets/unused.webp";
    const replacement = goodFigure.replace("/assets/pipeline-v1.svg", "/assets/survives.svg");
    writeFileSync(join(root, file), html(goodFigure.replace(".svg", ".svg?v=2") + replacement));
    writeFileSync(join(root, "public/legacy.html"), html(goodFigure.replace("/assets/pipeline-v1.svg", "/assets/missing.svg"))
      .replaceAll("/assets/example-card-v1.webp", "/assets/missing-legacy.webp"));
    for (const asset of [body, ogpAsset, unused, "public/assets/survives.svg"]) writeFileSync(join(root, asset), "image");
    git("add", "public");
    git("commit", "--quiet", "-m", "tracked articles and images");
    const base = git("rev-parse", "HEAD").trim();
    git("rm", "--", unused);
    assert.equal(run("--staged").status, 0, "unreferenced deletion and pre-existing legacy issue");
    git("rm", "--", ogpAsset, body);
    writeFileSync(join(root, ogpAsset), "in working tree only");
    const staged = run("--staged");
    assert.equal(staged.status, 1, staged.stderr);
    assert.match(staged.stderr, /example.html:.*example-card-v1.webp/);
    assert.match(staged.stderr, /example.html:.*pipeline-v1.svg/);
    assert.doesNotMatch(staged.stderr, /legacy.html/);
    git("commit", "--quiet", "-m", "remove both referenced images");
    const head = git("rev-parse", "HEAD").trim();
    const ci = run("--base", base, head);
    assert.equal(ci.status, 1, ci.stderr);
    assert.equal(ci.stderr, staged.stderr);
    git("rm", "--", file, "public/assets/survives.svg");
    assert.equal(run("--staged").status, 0, "deleting the article too leaves no dangling reference");
  } finally { rmSync(root, { force: true, recursive: true }); }
});

// A self-contained example of the responsive markup used by an existing article.
const small = "public/assets/pipeline-mobile-v1-768.webp";
const responsiveArticle = html(goodFigure.replace("<img", '<picture><img')
  .replace('alt="', 'srcset="/assets/pipeline-mobile-v1-768.webp 768w, /assets/pipeline-v1.svg 1536w" sizes="100vw" alt="')
  .replace("<figcaption>", "</picture><figcaption>"));

test("detects a missing mobile candidate even if desktop src and other figures still exist", () => {
  assert.match(articleProblems(file, responsiveArticle, asset => asset !== small).join("\n"),
    /本文画像の切替候補.*pipeline-mobile-v1-768\.webp/);
  assert.deepEqual(articleProblems(file, responsiveArticle, () => true), []);
});

test("picture media sources, data URL commas and encoded paths do not confuse local references", () => {
  const expanded = responsiveArticle.replace("<picture>", '<picture><source media="(max-width: 450px)" '
   + 'srcset="data:image/svg+xml,%3Csvg%3E 1x, /assets/extra%2Cwide.webp 2x">')
   .replace("</picture>", '<source srcset="/assets/post-img-ignored.webp 1x"></picture>');
  const issues = articleProblems(file, expanded, asset =>
    !["public/assets/extra,wide.webp", "public/assets/post-img-ignored.webp"].includes(asset)).join("\n");
  assert.match(issues, /extra%2Cwide/);
  assert.doesNotMatch(issues, /post-img-ignored|data:image/);
});

test("detects mobile-only deletion with identical HTML in staged and committed paths", () => {
  const root = mkdtempSync(join(tmpdir(), "html-gate-mobile-"));
  try {
    const git = (...args) => execFileSync("git", args, {cwd:root, encoding:"utf8"}).trim();
    const run = (...args) => spawnSync(process.execPath, [check, ...args], {cwd:root, encoding:"utf8"});
    git("init","--quiet");
    git("config","user.name","Local test");
    git("config","user.email","local-test@example.invalid");
    mkdirSync(join(root,"public","assets"), {recursive:true});
    writeFileSync(join(root,file), responsiveArticle);
    for (const asset of [small, "public/assets/pipeline-v1.svg", ogpAsset, "public/assets/unrelated.webp"]) {
      writeFileSync(join(root,asset), "fixture only");
    }
    git("add","public");
    git("commit","--quiet","-m","Add responsive figure");
    const base = git("rev-parse","HEAD");
    assert.equal(run("--base", base, base).status, 0, "no changes in the committed article");
    git("rm","--","public/assets/unrelated.webp");
    assert.equal(run("--staged").status,0);
    git("rm","--",small);
    let result=run("--staged");
    assert.equal(result.status,1,result.stderr);
    assert.match(result.stderr,/参照したまま削除.*pipeline-mobile-v1-768\.webp/);
    git("commit","--quiet","-m","Remove mobile candidate");
    result=run("--base",base,git("rev-parse","HEAD"));
    assert.equal(result.status,1,result.stderr);
    assert.match(result.stderr,/参照したまま削除.*pipeline-mobile-v1-768\.webp/);
    assert.equal(git("diff", "--name-only", base, "HEAD", "--", file), "", "unchanged HTML");
  } finally {rmSync(root,{recursive:true,force:true});}
});
