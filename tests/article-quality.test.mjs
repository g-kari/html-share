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
const hasFile = (p) => p === "public/assets/pipeline-v1.svg";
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
    git("add", "--", file, "public/assets/pipeline-v1.svg");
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
