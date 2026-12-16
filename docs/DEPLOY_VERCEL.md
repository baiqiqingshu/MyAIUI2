# Vercel 自动部署（单 HTML Web 版）

目标：把 `frontend/dist-web/index.html`（`pnpm --dir frontend build:web` 产出的单文件应用，见 [SINGLE_HTML_WEB.md](SINGLE_HTML_WEB.md)）通过 GitHub 仓库自动部署到 Vercel——push 到 `main` 即发布生产版本，其他分支/PR 自动生成预览环境。

## 仓库侧已就绪的配置

| 文件 | 作用 |
| --- | --- |
| `frontend/vercel.json` | 以 `frontend/` 为项目根时的 Vercel 配置：`pnpm install` → `pnpm build:web` → 输出 `dist-web`；`framework: null` 按纯静态站托管。`ignoreCommand` 使与 `frontend/` 无关的提交（纯 Go 改动等）不触发部署 |
| `frontend/api/proxy.ts` | 通用 HTTP 代理 Edge Function（`/api/proxy?url=<目标>`，Vercel 自动构建 `api/` 目录）。前端外联请求可经它同源中转（「模型服务 → 部署端中转」开关默认关，开启后生效），不受 provider CORS 策略限制；按主机名拦内网地址，可用环境变量 `PROXY_ALLOWED_HOSTS`（逗号分隔域名后缀）配置白名单 |
| `frontend/api/research.ts` | Web 专用、显式确认后调用的 Node.js 云端检索函数（`POST /api/research`）；由部署端配置搜索和归纳模型凭据，不是通用转发，也不自动读取用户浏览器中的模型密钥。实现限制与完整方案见 [chat-search-branches-cloud.md](chat-search-branches-cloud.md) |
| `frontend/package.json` 的 `engines` | 声明 `node >=22.12.0`（Vite 8 要求），供 Vercel 选择 Node 版本 |

## 一次性设置

1. 把本仓库推到 GitHub。
2. Vercel 控制台 → **Add New… → Project** → 选中该仓库 **Import**。
3. 导入页会提示 "Multiple applications detected"——这是因为 Vercel 自动探测到仓库根的 `go.mod`，把 Wails 桌面壳列成了 `app · Go` 服务。**桌面 Go 壳不是 Web 服务，忽略它**。
4. 在 **`frontend`（Vite）那一行点 "Import single project"**，Root Directory 自动设为 `frontend`。Vercel 读到 `frontend/vercel.json` 后自动使用 `pnpm build:web` / `dist-web`，无需手改，直接 **Deploy**。
5. 完成。此后：
   - `git push` 到 `main` → 生产部署 `https://<project>.vercel.app`
   - 其他分支 / PR → 自动预览部署，URL 出现在 PR 与 Vercel 面板上

## 本地预演（与 Vercel 执行的命令一致）

```powershell
pnpm --dir frontend install
pnpm --dir frontend build:web     # → frontend/dist-web/index.html
```

`frontend/dist-web/` 已在 `.gitignore` 中，产物不提交，由 Vercel 每次现构建。

## 注意

- Web 版密钥明文存浏览器 localStorage、模型请求可经 `/api/proxy` 中转 provider（开关默认关）——与单文件版同一套取舍，部署到公网只是换了访问方式，安全性不变；但 URL 默认公网可达，建议在 Vercel 项目设置里按需开启 Deployment Protection（也可避免代理被第三方当公共转发滥用）。
- 部署产物是「单个 index.html 静态站 + 一个 Edge 通用代理函数 + 一个 Node.js 检索函数」；聊天记录仍留在浏览器，本方案不提供远端同步。

## 显式云端检索（需额外配置）

仅当获准使用云端检索时，部署者在 Vercel 的 **Environment Variables** 中单独设置 `TINYFISH_API_KEY`、`RESEARCH_MODEL_API_KEY`、`RESEARCH_MODEL_BASE_URL`、`RESEARCH_MODEL_ID` 和至少 16 字符的 `RESEARCH_ACCESS_KEY`。模型地址指向已批准的公开 HTTPS OpenAI-compatible 基址，例如 `https://api.openai.com/v1`；函数自动补 `/chat/completions`，模型需支持 JSON 格式回复。**不要**使用 `VITE_` 前缀、提交实际值或把用户本地 Token 自动上传到 Vercel。

不开启这些变量时，接口拒绝执行，普通聊天照常工作。Web 用户开启「云端检索」后需查看并确认公开查询、输入访问码；检索仅上传已确认的查询，返回独立的检索 AI 答复及来源；桌面端没有此开关。开发服务器可模拟同源接口的拒绝路径，但真实成功路径需要部署者在授权环境下确认。

**公网付费接口上线前必须**启用 Deployment Protection，并配备跨实例持久化的身份/额度/并发控制。当前的共享访问码和进程内限额不足以支撑开放部署；不能把它们当成生产级鉴权或费用上限。普通 `/api/proxy` 的潜在滥用也应另行加固。自动工具委派、直接复用本地密钥尚未实现，不能从这一部署步骤推断已支持。
