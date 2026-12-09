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

const secondFigure = goodFigure.replace("pipeline-v1.svg", "storage-v1.svg")
  .replace("入力を検証して保存する経路", "保存済みの項目を読み直す流れ");
const section = (heading, content, attributes = "") =>
  '<section ' + attributes + '><h2>' + heading + '</h2><p>ここで仕組みを説明します。</p>' + content + '</section>';
const sourceSection = '<section data-article-section="sources"><h2>出典と確認範囲</h2>'
  + '<p><a href="https://www.example.com/spec">公式仕様</a>の範囲を確認しました。</p></section>';
const relatedSection = '<section data-article-section="related"><h2>関連記事</h2>'
  + '<ul><li><a href="/related">関連記事の本文</a></li></ul></section>';
const sectionsError = (body) => articleProblems(file, html(body), () => true).join("\n");

test("an illustration before the first h2 does not cover a later unillustrated section", () => {
  const output = sectionsError(goodFigure + section("入力をどこで受けるか", "")
    + section("保存後に何を確認するか", secondFigure));
  assert.match(output, /「入力をどこで受けるか」.*説明図/);
  assert.doesNotMatch(output, /「保存後に何を確認するか」/);
  assert.match(sectionsError(section("閉じた節", "") + goodFigure), /「閉じた節」.*説明図/);
});

test("flat and section-wrapped headings are checked independently in reading order, h3 is not a new top-level section", () => {
  const proper = '<h2 id="input">入力側の確認</h2><div><h3>補足</h3>' + goodFigure + '</div>'
    + section("保存側の確認", secondFigure.replace("<figure>", "<div><figure>").replace("</figure>", "</figure></div>"))
    + sourceSection + relatedSection;
  assert.equal(sectionsError(proper), "");
  assert.match(sectionsError(proper.replace(secondFigure.replace("<figure>", "<div><figure>").replace("</figure>", "</figure></div>"), "")),
    /「保存側の確認」.*説明図/);
});

test("only legitimate terminal reference blocks can be marked as auxiliary", () => {
  const valid = section("入力を受ける仕組み", goodFigure);
  assert.equal(sectionsError(valid + sourceSection + relatedSection), "");
  assert.match(sectionsError(sourceSection + valid), /「出典と確認範囲」.*説明図/);
  assert.match(sectionsError(valid + sourceSection + sourceSection), /「出典と確認範囲」.*説明図/);
  assert.match(sectionsError(valid + section("修正前と修正後の比較", "", 'data-article-section="sources"')), /「修正前と修正後の比較」.*説明図/);
  assert.match(sectionsError(valid + section("出典", "", 'data-article-section="sources"')), /「出典」.*説明図/);
});

test("image URL variants and responsive aliases do not buy an extra illustrated section", () => {
  const duplicate = goodFigure.replace("/assets/pipeline-v1.svg", "https://share.0g0.xyz/assets/p%69peline-v1.svg?cache=2#fragment");
  const a = section("一つ目", goodFigure);
  const b = section("二つ目", duplicate);
  assert.match(sectionsError(a + b), /「二つ目」.*説明図.*使い回し/);
  const alternate = secondFigure.replace("<img ", '<img srcset="/assets/pipeline-v1.svg 1x" ');
  assert.match(sectionsError(a + section("二つ目", alternate)), /「二つ目」.*説明図.*使い回し/);
  assert.equal(sectionsError(section("一つ目", goodFigure + secondFigure) + section("二つ目",
    duplicate + goodFigure.replace("pipeline-v1.svg", "audit-v1.svg"))), "");
});

test("an inline diagram duplicated under a different label cannot fill two sections", () => {
  const chart = '<figure><svg role="img" aria-label="入力から保存へ"><path d="M0 0 L2 2"/></svg>'
    + '<figcaption>保存の流れを示します。</figcaption></figure>';
  assert.match(sectionsError(section("入力", chart) + section("保存", chart.replace("入力から保存へ", "読み直しの流れ"))),
    /「保存」.*説明図.*使い回し/);
  assert.equal(sectionsError(section("入力", chart) + section("保存", chart.replace("M0 0 L2 2", "M2 0 L0 2"))), "");
});

test("hidden ancestors, unopened details and invisible captions cannot fill a section", () => {
  const fixtures = [ '<div style="display:none">' + secondFigure + '</div>',
    '<details><summary>クリックして説明を見る</summary>' + secondFigure + '</details>',
    secondFigure.replace("<figcaption>", '<figcaption style="visibility: hidden">'),
    secondFigure.replace("<figure>", '<figure aria-hidden="true">'),
  ];
  for (const fixture of fixtures) {
    assert.match(sectionsError(section("表示する節", goodFigure) + section("図が見えない節", fixture)),
      /「図が見えない節」.*説明図/);
  }
});

test("staged and base modes both reject a renamed byte-identical image and accept distinct replacements", () => {
  const root = mkdtempSync(join(tmpdir(), "article-quality-section-assets-"));
  try {
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    const run = (...args) => spawnSync(process.execPath, [check, ...args], { cwd: root, encoding: "utf8" });
    git("init", "--quiet");
    git("config", "user.name", "Article gate fixture");
    git("config", "user.email", "quality-fixture@example.invalid");
    git("commit", "--quiet", "--allow-empty", "-m", "Fixture baseline");
    const base = git("rev-parse", "HEAD");
    mkdirSync(join(root, "public", "assets"), { recursive: true });
    const bodyAsset = "public/assets/pipeline-v1.svg";
    const secondAsset = "public/assets/storage-v1.svg";
    writeFileSync(join(root, file), html(section("入力", goodFigure) + section("保存", secondFigure) + sourceSection));
    writeFileSync(join(root, ogpAsset), "OGP bytes");
    writeFileSync(join(root, bodyAsset), "<svg>first drawing</svg>");
    writeFileSync(join(root, secondAsset), "<svg>first drawing</svg>");
    git("add", "public");
    const rejected = run("--staged");
    assert.equal(rejected.status, 1, rejected.stderr);
    assert.match(rejected.stderr, /「保存」.*使い回し/);
    git("commit", "--quiet", "-m", "Same bytes under two names");
    assert.equal(run("--base", base, git("rev-parse", "HEAD")).stderr, rejected.stderr);
    writeFileSync(join(root, secondAsset), "<svg>distinct drawing</svg>");
    git("add", "--", secondAsset);
    git("commit", "--quiet", "-m", "Use a distinct diagram");
    const ci = run("--base", base, git("rev-parse", "HEAD"));
    assert.equal(ci.status, 0, ci.stderr);
    git("reset", "--soft", base);
    const staged = run("--staged");
    assert.equal(staged.status, 0, staged.stderr);
    assert.match(staged.stdout, /対象 1 件、指摘 0 件/);
  } finally { rmSync(root, { force: true, recursive: true }); }
});

test("changing only a referenced asset rejects newly duplicated drawings, not old unrelated deficiencies", () => {
  const root = mkdtempSync(join(tmpdir(), "article-quality-asset-regression-"));
  try {
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    const run = (...args) => spawnSync(process.execPath, [check, ...args], { cwd: root, encoding: "utf8" });
    git("init", "--quiet");
    git("config", "user.name", "Article gate fixture");
    git("config", "user.email", "quality-fixture@example.invalid");
    mkdirSync(join(root, "public", "assets"), { recursive: true });
    const bodyAsset = "public/assets/pipeline-v1.svg";
    const secondAsset = "public/assets/storage-v1.svg";
    const legacyAsset = "public/assets/legacy.svg";
    writeFileSync(join(root, file), html(section("入力", goodFigure) + section("保存", secondFigure) + sourceSection));
    writeFileSync(join(root, "public/legacy.html"), html(section("既存の不足", "")
      + section("既存の図", goodFigure.replace("pipeline-v1.svg", "legacy.svg")))
      .replace('href="https://share.0g0.xyz/example"', 'href="https://share.0g0.xyz/legacy"'));
    for (const asset of [ogpAsset, bodyAsset, secondAsset, legacyAsset]) writeFileSync(join(root, asset), asset);
    git("add", "public");
    git("commit", "--quiet", "-m", "Already tracked article and image files");
    const base = git("rev-parse", "HEAD");
    writeFileSync(join(root, secondAsset), bodyAsset);
    writeFileSync(join(root, legacyAsset), "updated art for a legacy section");
    git("add", "--", secondAsset, legacyAsset);
    const rejected = run("--staged");
    assert.equal(rejected.status, 1, rejected.stderr);
    assert.match(rejected.stderr, /example.html: 節「保存」.*使い回し/);
    assert.doesNotMatch(rejected.stderr, /legacy.html|既存の不足/);
    git("commit", "--quiet", "-m", "Replace only two images");
    assert.equal(git("diff", "--name-only", base, "HEAD", "--", file), "", "unchanged article file");
    const committed = run("--base", base, git("rev-parse", "HEAD"));
    assert.equal(committed.status, 1, committed.stderr);
    assert.equal(committed.stderr, rejected.stderr);
    writeFileSync(join(root, secondAsset), "new illustration different from input");
    git("add", "--", secondAsset);
    git("commit", "--quiet", "-m", "Repair the duplicate using another asset");
    const repaired = run("--base", base, git("rev-parse", "HEAD"));
    assert.equal(repaired.status, 0, repaired.stderr);
    assert.match(repaired.stdout, /対象 2 件、指摘 0 件/);
  } finally { rmSync(root, { force: true, recursive: true }); }
});

test("SVG shape IDs and attribute order alone do not create another diagram", () => {
  const wrap = (shape) => '<figure><svg role="img" aria-label="入力と保存の関係">'
    + shape + '</svg><figcaption>処理を分けて図で示します。</figcaption></figure>';
  const first = wrap('<rect id="input" x="1" y="3" width="15" height="6"/>');
  const second = wrap('<rect height="6" y="3" width="15" id="output" x="1"/>');
  assert.match(sectionsError(section("入力", first) + section("保存", second)), /「保存」.*使い回し/);
  assert.equal(sectionsError(section("入力", first) + section("保存", second.replace('width="15"', 'width="25"'))), "");
});
