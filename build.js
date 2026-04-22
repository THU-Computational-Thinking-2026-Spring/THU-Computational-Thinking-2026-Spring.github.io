// @ts-check
// 门户构建脚本：扫描 GitLab Group 下所有同学项目 → 抓取 metadata.json / 缩略图 → 渲染静态首页
//
// 环境变量：
//   GITLAB_HOST        默认 https://gitlab.com
//   GROUP_PATH         必填，例如 thu-computational-thinking-2026-spring
//   GROUP_READ_TOKEN   建议设置（Group Access Token，Scope: read_api / read_repository）
//   CI_JOB_TOKEN       CI 环境自动注入，回落用（仅限当前项目权限，跨项目会 404）
//   EXCLUDED_PROJECTS  逗号分隔，不参与聚合的项目 path
//
// 本地调试：
//   GROUP_PATH=thu-computational-thinking-2026-spring GROUP_READ_TOKEN=glpat-xxxx node build.js

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ejs from 'ejs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const GITLAB_HOST = (process.env.GITLAB_HOST || 'https://gitlab.com').replace(/\/$/, '');
const GROUP_PATH = process.env.GROUP_PATH || 'thu-computational-thinking-2026-spring';
// 可选：对于 Public 项目，无 token 也能读取；若有 Internal/Private 需填 PAT
const TOKEN = process.env.GROUP_READ_TOKEN || process.env.GITLAB_TOKEN || '';
const EXCLUDED = new Set(
  (process.env.EXCLUDED_PROJECTS ||
    `${GROUP_PATH}.gitlab.io,template-homework,portal`)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

const OUT_DIR = path.join(__dirname, 'public');
const THUMBS_DIR = path.join(OUT_DIR, 'thumbs');

/** 统一的 GitLab API 请求封装 */
async function api(urlPath, { asBuffer = false } = {}) {
  const url = `${GITLAB_HOST}/api/v4${urlPath}`;
  const headers = {};
  if (TOKEN) headers['PRIVATE-TOKEN'] = TOKEN;
  const res = await fetch(url, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitLab API ${res.status}: ${url}\n${text.slice(0, 400)}`);
  }
  return asBuffer ? Buffer.from(await res.arrayBuffer()) : res;
}

/** 分页拉取整个数组 */
async function apiPaged(urlPath) {
  const results = [];
  let page = 1;
  while (true) {
    const sep = urlPath.includes('?') ? '&' : '?';
    const res = await api(`${urlPath}${sep}per_page=100&page=${page}`);
    if (!res) break;
    const chunk = await res.json();
    if (!Array.isArray(chunk) || chunk.length === 0) break;
    results.push(...chunk);
    const nextPage = res.headers.get('x-next-page');
    if (!nextPage) break;
    page = Number(nextPage);
  }
  return results;
}

/** 从项目中读取一个文件（字符串或 Buffer） */
async function readProjectFile(projectId, filePath, ref, asBuffer = false) {
  const encoded = encodeURIComponent(filePath);
  const url = `/projects/${projectId}/repository/files/${encoded}/raw?ref=${encodeURIComponent(ref)}`;
  const res = await api(url, { asBuffer });
  if (!res) return null;
  if (asBuffer) return res; // 已经是 Buffer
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

/** 猜测 Pages URL：gitlab.com 上 group 项目的 Pages 路径 */
function guessPagesUrl(project) {
  // 规则：https://<group>.gitlab.io/<project-path>/
  // 仅当项目 namespace 就是 group 且有 Pages 构建时有效
  return `https://${GROUP_PATH}.gitlab.io/${project.path}/`;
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
  console.log(`[portal] 构建开始  group=${GROUP_PATH}  host=${GITLAB_HOST}  auth=${TOKEN ? 'token' : 'anonymous'}`);

  // 1) 获取 group id
  const groupRes = await api(`/groups/${encodeURIComponent(GROUP_PATH)}`);
  if (!groupRes) throw new Error(`找不到 Group：${GROUP_PATH}`);
  const group = await groupRes.json();

  // 2) 列出 group 下直接项目（不含子组）
  const rawProjects = await apiPaged(
    `/groups/${group.id}/projects?include_subgroups=false&archived=false&order_by=path&sort=asc`,
  );
  console.log(`[portal] group 下共 ${rawProjects.length} 个项目`);

  // 3) 清理输出目录
  await fs.rm(OUT_DIR, { recursive: true, force: true });
  await fs.mkdir(THUMBS_DIR, { recursive: true });

  // 4) 逐个抓取 metadata.json + thumbnail
  const cards = [];
  for (const p of rawProjects) {
    if (EXCLUDED.has(p.path)) {
      console.log(`  [skip] ${p.path}（在排除列表）`);
      continue;
    }
    const ref = p.default_branch || 'main';
    console.log(`  [scan] ${p.path} @ ${ref}`);

    const metaText = await readProjectFile(p.id, 'metadata.json', ref);
    const meta = safeJson(metaText) || {};

    // 下载缩略图（可选）
    let thumbRel = '';
    const candidates = ['public/thumbnail.png', 'public/thumbnail.jpg', 'public/thumbnail.svg'];
    for (const c of candidates) {
      const buf = await readProjectFile(p.id, c, ref, true);
      if (buf && buf.length > 0) {
        const ext = path.extname(c);
        const out = path.join(THUMBS_DIR, `${p.path}${ext}`);
        await fs.writeFile(out, buf);
        thumbRel = `thumbs/${p.path}${ext}`;
        break;
      }
    }

    cards.push({
      path: p.path,
      name: p.name,
      description: meta.description || p.description || '',
      studentId: meta.studentId || '',
      studentName: meta.name || '',
      projectTitle: meta.projectTitle || p.name,
      track: meta.track || '',
      category: meta.category || '',
      tags: Array.isArray(meta.tags) ? meta.tags : [],
      thumbnail: thumbRel,
      video: meta.video || '',
      submittedAt: meta.submittedAt || p.last_activity_at?.slice(0, 10) || '',
      pagesUrl: guessPagesUrl(p),
      repoUrl: p.web_url,
      lastActivity: p.last_activity_at || '',
      hasMetadata: Boolean(metaText),
    });
  }

  // 5) 排序：先按学号，再按提交时间
  cards.sort((a, b) => {
    const s = (a.studentId || 'zzz').localeCompare(b.studentId || 'zzz');
    if (s !== 0) return s;
    return a.path.localeCompare(b.path);
  });

  // 6) 统计信息
  const stats = {
    total: cards.length,
    withMetadata: cards.filter((c) => c.hasMetadata).length,
    trackA: cards.filter((c) => c.track === 'A').length,
    trackB: cards.filter((c) => c.track === 'B').length,
    categories: Array.from(new Set(cards.map((c) => c.category).filter(Boolean))).sort(),
  };

  // 7) 渲染首页
  const tplPath = path.join(__dirname, 'templates', 'index.html.ejs');
  const tpl = await fs.readFile(tplPath, 'utf-8');
  const html = ejs.render(tpl, {
    cards,
    stats,
    group,
    groupPath: GROUP_PATH,
    buildTime: new Date().toISOString(),
  });
  await fs.writeFile(path.join(OUT_DIR, 'index.html'), html, 'utf-8');

  // 8) 拷贝静态资源
  const assetsSrc = path.join(__dirname, 'assets');
  if (await fs.stat(assetsSrc).catch(() => false)) {
    await copyDir(assetsSrc, path.join(OUT_DIR, 'assets'));
  }

  // 9) 输出 JSON 给前端做二次过滤（客户端搜索等）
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
