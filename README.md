# FlowLedger

FlowLedger 是一款 Windows x64 贷前流水复核工具。它在本机读取单个人民币账户的文字版 PDF 或 CSV，对照原账与筛选后收支，标出需人工核实的回款、划转和还款线索。工具不核验文件真伪，不作授信或审批决定。

## 开始使用

1. 从[公开发行页](https://github.com/LimingDusk/flowledger/releases/latest)下载名称以 `Windows-x64.zip` 结尾的完整便携包。系统需为 Windows 10/11 x64，并具备 .NET Framework 4.8 和 Microsoft Edge WebView2 Evergreen 运行时。
2. 将整个压缩包解压到本机独立文件夹，保留目录结构。双击根目录的 `FlowLedger.exe`，不要单独运行 `app/Desk.exe`。
3. 选择“体验模拟账单”，在“月度分析”对照原账与筛选后还款，在“重点复核”查看清单，再尝试导出脱敏报告。文件要求、五类场景和回退步骤见[使用说明](使用说明.txt)。

**从 v3.0.0 或 v3.1.0 升级到 v3.1.2 时，请完整换包一次。** 新启动器支持匿名更新。请导出当前工作、关闭旧版，将新包完整解压到新目录，从该目录启动。原有暂停或回退设置可能保留，请在状态栏的“更新设置”中确认。若旧版曾保存凭据，可选择“清除旧版凭据”。该操作只移除本机副本。

## 日常更新

从 v3.1.1 到 v3.1.2 可直接增量更新。顶部切换收支概览、月度分析、重点复核、剔除与规则、流水明细。小窗口可点交易时间查看余额、摘要、渠道和附言。

- 默认在打开桌面后后台检查并下载变更，下次启动生效。无需 GitHub 账号、授权或令牌。客户端仅获取公开发布文件，不上传客户流水。分析可离线使用。
- 在“更新设置”中可查看当前版本及最近检查结果，手动“立即检查”，或取消启动检查并“保存设置”。暂停自动检查不会撤销已下载的版本。
- 网络受限时，可在其他设备下载更高版本的完整 Windows x64 发行 ZIP，复制到本机，点“选择离线 ZIP 更新”。无需解压，核验成功后重启。在线和离线更新均只替换应用组件。若升级涉及启动器，请重新完整解压发行包。
- 勾选“回退到随包版本并暂停更新”，保存并重启，即可使用当前便携包内的应用。取消回退后可恢复使用已验证的新版。

## 组成

| 目录 | 职责 |
| --- | --- |
| `app/` | PDF.js 文字提取、CSV 解析、逐笔余额核对、交易配对、月度指标、核对清单和脱敏报告 |
| `windows/Desk.cs` | WinForms 与 WebView2 本地界面，限制外部请求，处理导出 |
| `windows/launcher/` | 校验版本清单签名和文件 SHA-256，选择可用版本，从 GitHub Releases 下载变更文件 |
| `scripts/` | 准备界面资源和桌面构建，运行 WebView2 集成检查 |
| `tests/`、`testdata/` | 业务回归测试和模拟 PDF |

当前可执行文件未做 Windows Authenticode 签名。启动器内置的公钥用于核验应用清单。请核实完整便携包的下载来源，保留系统安全防护。

## 业务测试

在仓库根目录使用 Node.js 24 和 npm 执行以下命令。

```sh
npm ci
node tests/analysis.cjs
```

测试使用八份模拟 PDF 和内存中的虚构 CSV，覆盖异常页与余额、24 小时和 1% 匹配边界、合并转账、原账还款保留、日均余额及报告脱敏。测试结果仅说明所测版式和规则的表现。真实银行格式兼容性和 Windows 界面交互需另行验证。

## 版本与发布

业务源文件独立放在 `app/`，可复用到其他平台。当前发行目标为 Windows x64。更新只涉及每版签名清单中的应用组件，固定启动器只负责校验、选版、下载与设置。更改 PDF 模板或页面脚本时，未变动的 PDF 引擎、界面和运行库均从已验证的本地版本复制。变更文件按文件整体压缩，并非文件内部的二进制差分。

启动器匿名读取 GitHub Releases 上的 `flowledger-win-x64.feed`，前 384 字节为 RSA-3072 签名，其后为 JSON 清单原文。使用内置公钥核验签名后，启动器复用本地已核验组件，按需并行下载变更文件，最多同时下载 3 个。优先使用 GitHub Releases 直链，失败时先走 raw.githubusercontent.com 文件直链，最后尝试 GitHub Contents API。两条备用路径都直接读取 `windows-updates` 分支里的同一批签名清单与压缩文件，绕开发行附件的重定向。网络中断后，已下载并校验的组件可在下次检查时复用。所有在线路径都依赖 GitHub，网络不可用时请使用离线 ZIP。

更新会核对版本号、文件路径、解压大小和 SHA-256，全部通过后才将新目录纳入启动候选。缓存位于 `%LOCALAPPDATA%\FlowLedger\win-x64`。启动时跳过损坏的缓存版本，保留原安装目录。应用不会从代码仓库分支直接执行未发布的代码。

### 在 Windows 构建

使用 .NET 8 SDK、.NET Framework 4.8、WebView2 Evergreen、Node 24 和 Python 3。以下 PowerShell 命令从全新检出目录运行。在可见桌面上执行 `desk.ps1` 会运行一次模拟 PDF 集成自检。

```powershell
npm ci --ignore-scripts
node tests/analysis.cjs
node scripts/web.cjs
./scripts/desk.ps1
dotnet build windows/launcher/FlowLedger.csproj -c Release -o stage/boot
dotnet run --project tests/update/Test.csproj -c Release
```

### 打包与更新

仅由发布负责人在安全环境提供签名密钥。通过环境变量 `FLOWLEDGER_KEY_FILE` 指向仓库外的私钥文件，或使用 Actions Secret `FLOWLEDGER_SIGNING_KEY`。不要更换已分发客户端固定的公钥。部署新的信任根需要重新分发启动器。

```powershell
$version = '3.1.3'  # 示例，必须对应一个尚未发布的更高版本
node scripts/package.cjs $version
dotnet run --project tests/update/Test.csproj -c Release -- dist/app
python scripts/archive.py
```

发行目录为 `artifacts/v版本号/`。每个版本使用干净的构建目录。将完整 ZIP、`SHA256SUMS.txt`、`flowledger-win-x64.feed`、JSON 清单、签名及全部 `part-*.gz` 文件作为同一正式 Release 的附件，以便支持跨版本增量更新。客户资料、真实对账单和输出报告都不得用作测试样例或发布附件。

发布正式 Release 后，在保留本地发行目录的仓库根目录执行以下命令。发布端需使用已登录的 GitHub CLI 和 Git。脚本校对 GitHub 最新发行附件的 SHA-256，再将清单与组件同步到独立的 `windows-updates` 分支。此分支只放更新所需的文件。普通用户无需运行任何命令。

```powershell
node scripts/mirror.cjs --publish
```

验证时将上一版解压后的 `app` 目录作为基线，将命令中的目录替换为实际路径。后两条命令用于单独验证备用文件直链和 API，匿名 API 可能触发限流。所有命令都使用内置公钥验证下载结果，临时文件在测试后清理。

```powershell
dotnet run --project tests/update/Test.csproj -c Release -- --online ../old-client/FlowLedger/app
dotnet run --project tests/update/Test.csproj -c Release -- --online-raw ../old-client/FlowLedger/app
dotnet run --project tests/update/Test.csproj -c Release -- --online-api ../old-client/FlowLedger/app
```

仓库也提供 Windows Actions 工作流。在 `main` 上手动指定版本号，可运行构建、自检和签名并生成 `windows-release` 构建产物。通过后由维护者核对并发布 Release。公开仓库的日志和构建产物应按公开资料处理，严禁包含客户信息、凭据或私钥。更新由客户端启动器完成，无需自建更新服务器。
