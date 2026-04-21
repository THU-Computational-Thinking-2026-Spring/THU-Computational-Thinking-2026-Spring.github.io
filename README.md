# Portal · 作品汇总门户

这是 **计算思维课程大作业展示门户** 的源码。
部署后作为 **Group Pages** 对外访问：`https://cs-computational-thinking-2025.gitlab.io/`

## 工作原理

```
CI 触发（push / schedule / trigger）
 └─ 调用 GitLab API：列出 group 下所有项目
    └─ 逐项目读取 metadata.json + public/thumbnail.*
       └─ EJS 渲染 index.html + 生成 works.json
          └─ 部署为 GitLab Pages
```

## 项目结构

```text
portal/
├── .gitlab-ci.yml          # CI：构建并发布到 Pages
├── package.json
├── build.js                # 核心：抓 API + 渲染
├── templates/
│   └── index.html.ejs      # 首页模板
├── assets/
│   ├── style.css           # 门户样式
│   └── app.js              # 客户端搜索/筛选
└── public/                 # CI 构建产物（已 gitignore）
```

## 部署步骤

1. 在 group `cs-computational-thinking-2025` 下创建一个名为 **`cs-computational-thinking-2025.gitlab.io`** 的项目
   （项目名必须等于 group path + `.gitlab.io`，这是 Group Pages 的强制规则）
2. 将本目录（portal/）内容 push 到该项目的 main 分支
3. 在该项目 **Settings → CI/CD → Variables** 中添加：
   - `GROUP_READ_TOKEN`：Group Access Token，Scope 勾选 `read_api` 和 `read_repository`
4. 在 **Settings → CI/CD → Pipeline schedules** 中新建一个定时任务：
   - Description: `Daily rebuild`
   - Interval: `0 2 * * *`（每天 02:00 UTC ≈ 北京 10:00）
5. 在 **Settings → CI/CD → Pipeline triggers** 中新建一个 trigger，记下 token：
   - 学生仓库 Webhook 会指向：
     `https://gitlab.com/api/v4/projects/<portal-id>/trigger/pipeline?token=<trigger-token>&ref=main`

## 本地调试

```bash
cd portal
npm install

# 设置你自己的 read token（glpat-...）
export GROUP_PATH=cs-computational-thinking-2025
export GROUP_READ_TOKEN=glpat-xxxxxxxxxxxxxxxxxxxx

npm run build      # 生成 public/
npm run preview    # 起本地服务预览
```

## 环境变量一览

| 变量 | 必填 | 默认 | 说明 |
|---|---|---|---|
| `GITLAB_HOST` | 否 | `https://gitlab.com` | GitLab 实例 |
| `GROUP_PATH` | 是 | `cs-computational-thinking-2025` | group path（非 ID） |
| `GROUP_READ_TOKEN` | 强烈建议 | | Group Access Token，跨项目读取 |
| `CI_JOB_TOKEN` | 否 | 由 CI 注入 | 回落用 |
| `EXCLUDED_PROJECTS` | 否 | `<group>.gitlab.io,template-homework,portal` | 逗号分隔 path |

## 产物说明

- `public/index.html` — 首页
- `public/works.json` — 所有作品元数据（供外部调用或备份）
- `public/thumbs/<project-path>.(png\|jpg\|svg)` — 各作品缩略图
- `public/assets/` — 样式与脚本
