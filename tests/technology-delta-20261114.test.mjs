import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
const html = await readFile(new URL('../reports/technology-updates.source.html', import.meta.url), 'utf8');
const doc = new JSDOM(html).window.document;
const data = JSON.parse(doc.querySelector('#technology-update-data').textContent);
const ids = [
  'claude-code-21325-bash-permission-defaults',
  'codex-01690-project-trust-plan-handoff',
  'unity-hub4-cli1-automation-migration',
  'cloudflare-workers-do-spend-management',
  'cloudflare-tunnel-matrix-path-normalization',
  'aws-agentcore-runtime-v2-default',
  'deepgram-nova3-japanese-20261112',
];
test('November 14 delta keeps records, cards and official sources aligned', () => {
  assert.equal(data.records.filter(r => r.date <= "2026-12-09").length, 126);
  assert.equal(data.changes.filter(change => change.date <= "2026-12-10").length, 24);
  for (const id of ids) {
    const matches = data.records.filter(r => r.id === id);
    assert.equal(matches.length, 1, id);
    const r = matches[0], card = doc.getElementById(id);
    assert.ok(card, id);
    assert.equal(card.dataset.category, r.category);
    assert.equal(card.querySelector('h3').textContent, r.title);
    assert.equal(card.querySelector('.lead').textContent, r.lead);
    assert.deepEqual([...card.querySelectorAll('.facts li')].map(x => x.textContent), r.facts);
    assert.equal(card.querySelector('.test p').textContent, r.test);
    assert.deepEqual([...card.querySelectorAll('.sources a')].map(x => [x.textContent, x.href]), r.sources);
    assert.ok(['2026-11-12','2026-11-13'].includes(r.date));
  }
  const change = data.changes.find(c => c.date === '2026-11-14' && ids.every(id => c.record_ids?.includes(id)));
  assert.ok(change);
  assert.ok(doc.querySelector('#history').textContent.includes(change.summary));
});
test('November 14 compatibility and billing exceptions stay explicit', () => {
  const body = id => data.records.find(r => r.id === id).facts.join('\n');
  assert.match(body(ids[0]), /claude.aiログイン/);
  assert.match(body(ids[0]), /sandbox.autoAllowBashIfSandboxed/);
  assert.match(body(ids[1]), /指定だけでは信頼済みにならない/);
  assert.match(body(ids[2]), /応答するEditorが見つからない/);
  assert.match(body(ids[2]), /7から12/);
  assert.match(body(ids[3]), /限度額の超過は起こりうる/);
  assert.match(body(ids[3]), /保存データ料金.*含まれない/);
  assert.match(body(ids[4]), /2027年2月8日以降の新リリース/);
  assert.match(body(ids[4]), /ルールがない構成は影響を受けない/);
  assert.match(body(ids[5]), /自動的には移行しない/);
  assert.match(body(ids[6]), /単一言語モデル（ja）/);
  assert.match(body(ids[6]), /self-hosted環境は自動更新ではなく/);
});

test('December 3 delta preserves operation boundaries and primary links', () => {
  const ids = ['codex-01730-required-hooks', 'workers-fetch-redirect-error-20261128'];
  const previous = data.records.filter(r => ids.includes(r.id));
  assert.deepEqual(previous.map(r => r.id), ids);
  const change = data.changes.find(c => c.date === '2026-12-03');
  assert.deepEqual(change.record_ids, ids);
  assert.ok(doc.querySelector('#history').textContent.includes(change.summary));
  for (const r of previous) {
    const card = doc.getElementById(r.id);
    assert.equal(card.querySelector('h3').textContent, r.title);
    assert.deepEqual([...card.querySelectorAll('.facts li')].map(x => x.textContent), r.facts);
    assert.deepEqual([...card.querySelectorAll('.sources a')].map(x => [x.textContent, x.href]), r.sources);
  }
  assert.match(previous[0].facts.join(' '), /すでに起きた操作は取り消しません/);
  assert.match(previous[1].facts.join(' '), /既定は follow のまま/);
  assert.ok(doc.querySelector('img[src="/assets/technology-updates-checkpoints-20261203-v1.png"]'));
});


test('December 4 coding agent delta preserves dates, safeguards, links and assets', async () => {
  const ids = ['claude-code-21337-loop-fork', 'codex-01740-exec-approvals'];
  const prev = ['codex-01730-required-hooks', 'workers-fetch-redirect-error-20261128'];
  assert.deepEqual(data.records.filter(r => [...ids, ...prev].includes(r.id)).map(r => r.id), [...ids, ...prev]);
  const change = data.changes.find(row => row.date === '2026-12-04');
  assert.equal(change.date, '2026-12-04');
  assert.deepEqual(change.record_ids, ids);
  assert.ok(doc.querySelector('#history').textContent.includes(change.summary));
  for (const r of data.records.filter(r => ids.includes(r.id))) {
    assert.equal(r.date, '2026-12-04');
    const card = doc.getElementById(r.id);
    assert.equal(card.dataset.category, r.category);
    assert.equal(card.querySelector('h3').textContent, r.title);
    assert.equal(card.querySelector('.lead').textContent, r.lead);
    assert.deepEqual([...card.querySelectorAll('.facts li')].map(x => x.textContent), r.facts);
    assert.equal(card.querySelector('.test p').textContent, r.test);
    assert.deepEqual([...card.querySelectorAll('.sources a')].map(x => [x.textContent, x.href]), r.sources);
  }
  assert.match(data.records.find(r => r.id === ids[0]).lead, /開いたまま.*二重/);
  assert.match(data.records.find(r => r.id === ids[1]).facts.join(' '), /再開・分岐.*承認担当.*拒否/);
  assert.ok(doc.querySelector('img[src="/assets/technology-updates-coding-agents-20261205-guide.webp"][alt]'));
  await access(new URL('../public/assets/technology-updates-coding-agents-20261205-ogp.webp', import.meta.url));
});


test('December 9 report adds three verified topics and retains prior records', () => {
  const ids = ['claude-code-21340-managed-mcp', 'cloudflare-cf-cli-1-ga-20261208', 'vrchat-202642p2-notifications-arm-control'];
  assert.deepEqual(data.records.filter(r => ids.includes(r.id)).map(r => r.id), ids);
  assert.deepEqual(data.changes.find(change => change.date === '2026-12-09').record_ids, ids);
  for (const r of data.records.filter(r => ids.includes(r.id))) {
    assert.equal(r.date, '2026-12-08');
    const card = doc.getElementById(r.id);
    assert.equal(card.dataset.category, r.category);
    assert.equal(card.querySelector('h3').textContent, r.title);
    assert.equal(card.querySelector('.lead').textContent, r.lead);
    assert.deepEqual([...card.querySelectorAll('.facts li')].map(x => x.textContent), r.facts);
    assert.equal(card.querySelector('.test p').textContent, r.test);
    assert.deepEqual([...card.querySelectorAll('.sources a')].map(x => [x.textContent, x.href]), r.sources);
  }
  assert.ok(doc.querySelector('img[src="/assets/technology-updates-20261209-checkpoints.webp"][alt]'));
});

test('December 10 report records four source-verified changes and retains its original cover assets', async () => {
  const ids = ['cloudflare-access-public-paths-20261209', 'claude-managed-agents-custom-tool-approval-20261209',
    'aws-agentcore-commerce-buyer-approval-20261209', 'cohere-transcribe-2-japanese-20261207'];
  const historical = data.records.filter(r => ids.includes(r.id));
  assert.deepEqual(historical.map(r => r.id), ids);
  assert.deepEqual(historical.map(r => r.date), ['2026-12-09', '2026-12-09', '2026-12-09', '2026-12-07']);
  const change = data.changes.find(x => x.date === '2026-12-10');
  assert.deepEqual(change.record_ids, ids);
  assert.ok(doc.querySelector('#history').textContent.includes(change.summary));
  for (const r of historical) {
    const card = doc.getElementById(r.id);
    assert.equal(card.dataset.category, r.category);
    assert.equal(card.querySelector('h3').textContent, r.title);
    assert.equal(card.querySelector('.lead').textContent, r.lead);
    assert.deepEqual([...card.querySelectorAll('.facts li')].map(x => x.textContent), r.facts);
    assert.equal(card.querySelector('.test p').textContent, r.test);
    assert.deepEqual([...card.querySelectorAll('.sources a')].map(x => [x.textContent, x.href]), r.sources);
  }
  assert.match(historical[0].lead, /認証とAccessのポリシー判定が行われません/);
  assert.match(historical[1].facts.join(' '), /always_allow が既定/);
  assert.match(historical[2].facts.join(' '), /日本の利用条件.*未確認/);
  assert.match(historical[3].facts.join(' '), /辞書登録は公式仕様で非対応/);
  assert.ok(doc.querySelector('img[src="/assets/technology-updates-20261210-checkpoints.webp"][alt]'));
  for (const name of ['ogp','checkpoints']) {
    await access(new URL(`../public/assets/technology-updates-20261210-${name}.webp`, import.meta.url));
  }
});

test('December 16 report distinguishes the four scopes and keeps figures outside dynamic cards', async () => {
  const ids = ['cloudflare-workers-pq-key-exchange-20261215', 'openai-self-serve-fine-tuning-20261215',
    'aws-service-sunset-20261215', 'workers-ai-deepseek-flash-1214-20261214'];
  const change = data.changes.find(x => x.date === '2026-12-16');
  assert.deepEqual(change.record_ids, ids);
  assert.ok(doc.querySelector('#history').textContent.includes(change.summary));
  for (const id of ids) {
    const r = data.records.find(x => x.id === id);
    const card = doc.getElementById(id);
    const src = `/assets/technology-updates-${id}.webp`;
    assert.equal(card.querySelector('h3').textContent, r.title);
    assert.deepEqual([...card.querySelectorAll('.sources a')].map(x => [x.textContent, x.href]), r.sources);
    assert.ok(!card.querySelector('img'));
    assert.ok(doc.querySelector(`section[aria-labelledby="fig-title-${id}"] img[src="${src}"][alt]`));
    await access(new URL('../public' + src, import.meta.url));
  }
  const ogp = 'https://share.0g0.xyz/assets/technology-updates-20261216-ogp.webp';
  await access(new URL(new URL(ogp).pathname.slice(1), new URL('../public/', import.meta.url)));
});

test('December 18 update keeps rollout states, sources, history, and one explanatory image', async () => {
  const change = data.changes.find(x => x.date === '2026-12-18');
  const ids = ['aws-payment-threshold-20261217', 'aws-waf-ip-reputation-20261217',
    'vrchat-sdk-build-estimates-20261217', 'cloudflare-workers-federated-credentials-20261216'];
  assert.deepEqual(change.record_ids, ids);
  assert.ok(doc.querySelector('#history').textContent.includes(change.summary));
  assert.match(data.records.find(x => x.id === ids[2]).flag, /未リリース/);
  assert.match(data.records.find(x => x.id === ids[3]).flag, /Beta/);
  for (const id of ids) {
    const card = doc.getElementById(id);
    const record = data.records.find(x => x.id === id);
    assert.equal(card.querySelector('h3').textContent, record.title);
    assert.deepEqual([...card.querySelectorAll('.sources a')].map(x => [x.textContent, x.href]), record.sources);
  }
  assert.ok(doc.querySelector('section[aria-labelledby="dec18-title"] figure img[src="/assets/technology-updates-20261218-guide.webp"][alt]'));
  for (const kind of ['guide', 'ogp']) await access(new URL('../public/assets/technology-updates-20261218-' + kind + '.webp', import.meta.url));
});
