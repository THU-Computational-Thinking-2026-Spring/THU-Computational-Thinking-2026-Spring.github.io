// @ts-check
// 门户构建脚本：扫描 GitHub Org 下所有同学项目 → 抓取 metadata.json / 缩略图 → 渲染静态首页
//
// 环境变量：
//   GITHUB_API     默认 https://api.github.com
//   ORG            必填，例如 THU-Computational-Thinking-2026-Spring
//   ORG_READ_TOKEN 必填（Classic PAT, scope: repo），用于读取私有仓库内容
//                  在 portal 仓库 Settings → Secrets and variables → Actions 中设置
//   EXCLUDED_REPOS 逗号分隔，不参与聚合的仓库名
//
// 本地调试：
//   ORG=THU-Computational-Thinking-2026-Spring ORG_READ_TOKEN=ghp_xxxx node build.js

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ejs from 'ejs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const GITHUB_API = (process.env.GITHUB_API || 'https://api.github.com').replace(/\/$/, '');
const ORG = process.env.ORG || 'THU-Computational-Thinking-2026-Spring';
// 优先使用 ORG_READ_TOKEN（Classic PAT, scope: repo），以便读取私有仓库；
// 若未设置则回退到 GITHUB_TOKEN（仅能读取公开仓库）
const TOKEN = process.env.ORG_READ_TOKEN || process.env.GITHUB_TOKEN || '';

if (!TOKEN) {
  console.warn('[warn] 未设置 ORG_READ_TOKEN，私有仓库将无法被读取。');
  console.warn('       请在 portal 仓库 Settings → Secrets → Actions 中添加 ORG_READ_TOKEN。');
}
const EXCLUDED = new Set(
  (process.env.EXCLUDED_REPOS || `${ORG}.github.io,template-homework`)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

const OUT_DIR = path.join(__dirname, 'public');
const THUMBS_DIR = path.join(OUT_DIR, 'thumbs');

const apiHeaders = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
};

/** 统一的 GitHub API GET 请求封装，返回 Response 对象 */
async function apiGet(urlOrPath) {
  const url = urlOrPath.startsWith('http') ? urlOrPath : `${GITHUB_API}${urlOrPath}`;
  const res = await fetch(url, { headers: apiHeaders });
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitHub API ${res.status}: ${url}\n${text.slice(0, 400)}`);
  }
  return res;
}

/** 分页拉取整个数组，解析 Link header 中的 rel="next" */
async function apiPaged(urlPath) {
  const results = [];
  let url = `${GITHUB_API}${urlPath}${urlPath.includes('?') ? '&' : '?'}per_page=100`;
  while (url) {
    const res = await fetch(url, { headers: apiHeaders });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`GitHub API ${res.status}: ${url}\n${text.slice(0, 400)}`);
    }
    const chunk = await res.json();
    if (!Array.isArray(chunk) || chunk.length === 0) break;
    results.push(...chunk);
    const link = res.headers.get('link');
    url = link?.match(/<([^>]+)>;\s*rel="next"/)?.[1] ?? null;
  }
  return results;
}

/** 从仓库中读取一个文件（字符串或 Buffer），使用 raw.githubusercontent.com */
async function readRepoFile(repo, filePath, ref, asBuffer = false) {
  const rawUrl = `https://raw.githubusercontent.com/${ORG}/${repo}/${encodeURIComponent(ref)}/${filePath}`;
  const headers = TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {};
  const res = await fetch(rawUrl, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    console.warn(`  [warn] 读取文件失败 ${repo}/${filePath}: HTTP ${res.status}`);
    return null;
  }
  if (asBuffer) return Buffer.from(await res.arrayBuffer());
  return await res.text();
}

/** 安全地把 metadata.json 文本解析为对象 */
function safeJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (e) {
    console.warn('  [warn] metadata.json 解析失败：', e.message);
    return null;
  }
}

/** 猜测 GitHub Pages URL */
function guessPagesUrl(repoName) {
  return `https://${ORG}.github.io/${repoName}/`;
}

/** 复制整个资源目录 */
async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) await copyDir(s, d);
    else await fs.copyFile(s, d);
  }
}

async function main() {
  console.log(`[portal] 构建开始  org=${ORG}  api=${GITHUB_API}  auth=${TOKEN ? 'token' : 'anonymous'}`);

  // 1) 列出 org 下所有仓库（含私有），需要 ORG_READ_TOKEN
  const rawRepos = await apiPaged(`/orgs/${encodeURIComponent(ORG)}/repos?type=all&sort=full_name`);
  console.log(`[portal] org 下共 ${rawRepos.length} 个仓库`);

  // 2) 清理输出目录
  await fs.rm(OUT_DIR, { recursive: true, force: true });
  await fs.mkdir(THUMBS_DIR, { recursive: true });

  // 3) 逐个抓取 metadata.json + thumbnail
  const cards = [];
  for (const repo of rawRepos) {
    if (EXCLUDED.has(repo.name)) {
      console.log(`  [skip] ${repo.name}（在排除列表）`);
      continue;
    }
    const ref = repo.default_branch || 'main';
    console.log(`  [scan] ${repo.name} @ ${ref}`);

    const metaText = await readRepoFile(repo.name, 'metadata.json', ref);
    const meta = safeJson(metaText) || {};

    // 下载缩略图（可选）
    let thumbRel = '';
    const candidates = ['public/thumbnail.png', 'public/thumbnail.jpg', 'public/thumbnail.svg'];
    for (const c of candidates) {
      const buf = await readRepoFile(repo.name, c, ref, true);
      if (buf && buf.length > 0) {
        const ext = path.extname(c);
        const out = path.join(THUMBS_DIR, `${repo.name}${ext}`);
        await fs.writeFile(out, buf);
        thumbRel = `thumbs/${repo.name}${ext}`;
        break;
      }
    }

    cards.push({
      path: repo.name,
      name: repo.name,
      description: meta.description || repo.description || '',
      studentId: meta.studentId || '',
      studentName: meta.name || '',
      projectTitle: meta.projectTitle || repo.name,
      track: meta.track || '',
      category: meta.category || '',
      tags: Array.isArray(meta.tags) ? meta.tags : [],
      thumbnail: thumbRel,
      video: meta.video || '',
      submittedAt: meta.submittedAt || repo.pushed_at?.slice(0, 10) || '',
      pagesUrl: guessPagesUrl(repo.name),
      repoUrl: repo.html_url,
      lastActivity: repo.pushed_at || '',
      hasMetadata: Boolean(metaText),
    });
  }

  // 4) 排序：先按学号，再按仓库名
  cards.sort((a, b) => {
    const s = (a.studentId || 'zzz').localeCompare(b.studentId || 'zzz');
    if (s !== 0) return s;
    return a.path.localeCompare(b.path);
  });

  // 5) 统计信息
  const stats = {
    total: cards.length,
    withMetadata: cards.filter((c) => c.hasMetadata).length,
    trackA: cards.filter((c) => c.track === 'A').length,
    trackB: cards.filter((c) => c.track === 'B').length,
    categories: Array.from(new Set(cards.map((c) => c.category).filter(Boolean))).sort(),
  };

  // 6) 渲染首页
  const tplPath = path.join(__dirname, 'templates', 'index.html.ejs');
  const tpl = await fs.readFile(tplPath, 'utf-8');
  const html = ejs.render(tpl, {
    cards,
    stats,
    org: { name: ORG, web_url: `https://github.com/orgs/${ORG}` },
    orgPath: ORG,
    buildTime: new Date().toISOString(),
  });
  await fs.writeFile(path.join(OUT_DIR, 'index.html'), html, 'utf-8');

  // 7) 拷贝静态资源
  const assetsSrc = path.join(__dirname, 'assets');
  if (await fs.stat(assetsSrc).catch(() => false)) {
    await copyDir(assetsSrc, path.join(OUT_DIR, 'assets'));
  }

  // 8) 输出 JSON 给前端做二次过滤（客户端搜索等）
  await fs.writeFile(
    path.join(OUT_DIR, 'works.json'),
    JSON.stringify({ buildTime: new Date().toISOString(), stats, cards }, null, 2),
  );

  console.log(`[portal] 构建完成  作品=${cards.length}  TrackA=${stats.trackA}  TrackB=${stats.trackB}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
