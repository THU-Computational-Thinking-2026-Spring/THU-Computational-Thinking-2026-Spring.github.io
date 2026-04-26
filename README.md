# Portal · 作品汇总门户

这是 **计算思维课程大作业展示门户** 的源码。
部署后作为 **Organization Pages** 对外访问：`https://THU-Computational-Thinking-2026-Spring.github.io/`

## 工作原理

```
Actions 触发（push / schedule / workflow_dispatch / repository_dispatch）
 └─ 调用 GitHub API：列出 org 下所有公开仓库
    └─ 逐仓库读取 metadata.json + public/thumbnail.*
       └─ EJS 渲染 index.html + 生成 works.json
          └─ 部署为 GitHub Pages
```

## 项目结构

```text
portal/
├── .github/
│   └── workflows/
│       └── deploy.yml          # CI：构建并发布到 GitHub Pages
├── package.json
├── build.js                    # 核心：调 GitHub API + 渲染
├── templates/
│   └── index.html.ejs          # 首页模板
├── assets/
│   ├── style.css               # 门户样式
│   └── app.js                  # 客户端搜索/筛选
└── public/                     # CI 构建产物（已 gitignore）
```

## 部署步骤

1. 将本目录（`portal/`）内容推送到仓库 **`THU-Computational-Thinking-2026-Spring.github.io`** 的 main 分支
2. 进入仓库 → **Settings → Pages**，将 Source 设为 **"GitHub Actions"**
3. **Token（可选）**：
   - 如果 org 和所有学生仓库都是 Public（本方案默认），**无需任何额外 token**，
     Actions 默认的 `GITHUB_TOKEN` 已足够
   - 若存在 Private 仓库，需在仓库 **Settings → Secrets and variables → Actions** 中添加
     `ORG_READ_TOKEN`（Classic PAT，scope: `repo`），并修改 `deploy.yml` 中对应变量名
4. 手动触发首次构建：Actions → **Build and Deploy Portal** → **Run workflow**

定时重建已在 `deploy.yml` 中配置（每天 02:00 UTC），无需额外设置。

学生每次 push 后，其仓库中的 `notify-portal.yml` 会通过 `repository_dispatch` 触发此 workflow。

## 本地调试

```bash
cd portal
npm install

export ORG=THU-Computational-Thinking-2026-Spring
# 可选（公开仓库可省略）：
# export GITHUB_TOKEN=ghp_xxxxxxxxxxxxxxxxxxxx

npm run build      # 生成 public/
npm run preview    # 起本地服务预览
```

## 环境变量一览

| 变量 | 必填 | 默认 | 说明 |
|---|---|---|---|
| `GITHUB_API` | 否 | `https://api.github.com` | GitHub API 地址（企业版可改） |
| `ORG` | 是 | `THU-Computational-Thinking-2026-Spring` | Organization 名称 |
| `GITHUB_TOKEN` | 否 | Actions 自动注入 | PAT（仅在有 Private 仓库时需手动设置） |
| `EXCLUDED_REPOS` | 否 | `<org>.github.io,template-homework` | 逗号分隔，不参与聚合的仓库名 |

## 产物说明

- `public/index.html` — 首页
- `public/works.json` — 所有作品元数据（供外部调用或备份）
- `public/thumbs/<repo-name>.(png|jpg|svg)` — 各作品缩略图
- `public/assets/` — 样式与脚本
