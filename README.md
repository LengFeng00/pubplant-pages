# PubPlant 中文植物基因组树 · GitHub Pages 版

本项目从 [PubPlant 被子植物支序树](https://www.plabipd.de/pubplant_cladogram1.html) 的固定快照生成中文交互页面。初始数据覆盖 213 科和 2,430 个物种。历史检索使用 Europe PMC，增量检索使用 [PubMed](https://pubmed.ncbi.nlm.nih.gov/)。仅更新文献，保留原树的节点和顺序。题名或摘要匹配仅供发现候选，等级和组装对象须核对原文。

## 1. 发布到 GitHub

这里以个人公开仓库 `pubplant-pages` 为例。发布会公开项目源码和树数据，请在上传前确认数据可公开、署名和使用条件。只上传这个项目目录，不要上传个人导出的含校准 HTML、模型配置、论文全文或原项目缓存。

**Windows 快捷方式**。在解压后的项目根目录打开 PowerShell，先确认能看到 `.github/workflows/pages.yml` 及 `pages.py`。需要 Git 和 [GitHub CLI](https://cli.github.com/)。如果已有本机准备好的目录，可直接进入该目录，跳过解压。

```powershell
gh auth status
# 尚未登录时运行 gh auth login，按提示选择 GitHub.com 和 HTTPS
git init -b main
git add .
git status --short
git commit -m "Prepare plant genome tree for GitHub Pages"
gh repo create pubplant-pages --public --source=. --remote=origin --push
```

最后一行会创建并推送公开仓库，仅在确认公开时执行。若同名仓库已经存在，改用新的项目名。若希望通过图形界面上传，也可以用 GitHub Desktop 添加本地仓库并发布，务必保留隐藏的 `.github` 文件夹。不要把 ZIP 当作单个文件提交。

1. 打开仓库的 **Settings → Pages**，在 **Build and deployment → Source** 选择 **GitHub Actions**，无需另建工作流。[官方发布源说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
2. 在仓库 **Actions → PubPlant Pages → Run workflow** 选择默认分支。首次保留「先检索 PubMed」未勾选，点绿色运行按钮直接发布已有快照。构建和部署均成功后打开部署结果中的链接。项目地址通常为 `https://USERNAME.github.io/pubplant-pages/`，其中 USERNAME 是仓库所有者。[手动运行说明](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)
3. 页面顶部检查文献检索日期，尝试筛选禾本科和搜索稻。以后每次更改代码，手动执行一次工作流即可立即发布。

GitHub Pages 提供[静态站点托管](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)。运行时只有一个 `index.html`，不会连接本机服务。个人补录、名称及等级校准保存在各自浏览器。切换域名之前先导出备份，到新域名后导入。本地 Python 的模型 API、密钥存储、在线题录补全和多人写入不属于此静态站点的功能。

## 2. 绑定域名

建议用一个当前未使用的子域名，例如 `tree.example.com`，不会改变根域名现有网站。把示例替换为自己的域名和用户名。

1. **建议先验证归属**。在 GitHub 个人头像 → Settings → Pages → Add a domain 添加根域名 `example.com`。组织仓库请用组织的 Settings。按页面提供的主机名和值在实际 DNS 服务商添加 TXT，返回 GitHub 验证并保留记录。[验证域名](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages)
2. 在**仓库** Settings → Pages → Custom domain 填 `tree.example.com`，点击 Save。这里填纯域名，不填协议和路径。使用本项目的自定义 Actions 工作流时无需仓库 CNAME 文件。
3. 保存后，在 DNS 控制台添加以下记录。目标是仓库所有者的 GitHub Pages 默认主机名，不附加仓库名。先确认同名记录未承载其他服务，避免使用通配符。

| 类型 | 主机记录 | 目标 | TTL |
| --- | --- | --- | --- |
| CNAME | tree | USERNAME.github.io | 自动 |

4. 等待 GitHub 显示域名检查成功和证书可用，然后开启 **Enforce HTTPS**。DNS 传播和证书签发可能需要等待。用浏览器访问 `https://tree.example.com/` 核验。[官方 DNS 与 HTTPS 说明](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)

若要直接使用 `example.com`，在第 2 步保存这个根域名，第 3 步改用下列四条根域名 A 记录。仅在确认要把根站点切换到 GitHub 时操作。已有站点时请优先选择未占用的子域名，不要动邮件或其他子域的解析。

| 类型 | 主机记录 | 目标 |
| --- | --- | --- |
| A | @ | 185.199.108.153 |
| A | @ | 185.199.109.153 |
| A | @ | 185.199.110.153 |
| A | @ | 185.199.111.153 |

有些 DNS 服务商用空值或完整域名表示根域。可用 PowerShell 检查解析和响应。

```powershell
Resolve-DnsName tree.example.com -Type CNAME
# 若绑定根域，改用 Resolve-DnsName example.com -Type A
(Invoke-WebRequest -Uri 'https://tree.example.com/' -UseBasicParsing).StatusCode
```

## 3. 每日检索与故障处理

- 工作流预设 UTC 23:17（北京时间次日 07:17），按默认分支运行。执行时间可能延迟，公开仓库长期无活动可能暂停定时任务。[定时触发说明](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
- 随时可在 Actions 页面手动运行并勾选检索。按发表、电子发表或建档日期检索，重叠 14 天后做 DOI / PMID 去重。成功后工作流只将 `tree.annotated.json` 写回默认分支，随后只上传 `site/index.html`。GitHub 端与本地版各自更新，不互相回写。
- 检索失败时不会发布空结果。可先运行未勾选更新的流程恢复快照发布。写回失败时检查仓库的 Actions 权限和分支保护是否允许该工作流写入数据。无需手动提供个人令牌或模型密钥。如果组织策略禁止写入，请用本地更新后提交数据、手动发布快照的方式。
- 本地验证需要 Python 3.10 或以上。执行 `python pages.py` 生成 `site/index.html`。执行 `python pages.py --refresh` 会联网检索并更新树数据。先同步仓库中的最新快照再改动，避免旧版本覆盖云端结果。
