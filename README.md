# FlowLedger

FlowLedger 是一款 Windows x64 贷前流水复核工具。它在本机读取单个人民币账户的文字版 PDF 或 CSV，对照原账与筛选后收支，标出需人工核实的回款、划转和还款线索。工具不核验文件真伪，不作授信或审批决定。

## 开始使用

1. 从[私有仓库的发行页](https://github.com/LimingDusk/flowledger/releases)获取可信的 Windows x64 便携包。系统需为 Windows 10/11 x64，并具备 .NET Framework 4.8 和 Microsoft Edge WebView2 Evergreen 运行时。
2. 将整个压缩包解压到本机独立文件夹，保留目录结构。双击根目录的 `FlowLedger.exe`，不要单独运行 `app/Desk.exe`。
3. 选择“体验模拟账单”，检查原账与筛选后还款，点开“优先复核”，再尝试导出脱敏报告。文件要求、五类场景和回退步骤见[使用说明](使用说明.txt)。

离线分析无需令牌。可从状态栏的“更新设置”配置仅对 `LimingDusk/flowledger` 开放 Contents 只读权限的 GitHub 细粒度令牌。Windows 为当前用户加密保存凭据。请勿共享令牌，也不要将客户资料、导出文件或凭据提交到仓库。

## 组成

| 目录 | 职责 |
| --- | --- |
| `app/` | PDF.js 文字提取、CSV 解析、逐笔余额核对、交易配对、月度指标、核对清单和脱敏报告 |
| `windows/Desk.cs` | WinForms 与 WebView2 本地界面，限制外部请求，处理导出 |
| `windows/launcher/` | 校验版本清单签名和文件 SHA-256，选择可用版本，从 GitHub Releases 下载变更文件 |
| `scripts/` | 准备界面资源和桌面构建，运行 WebView2 集成检查 |
| `tests/`、`testdata/` | 业务回归测试和模拟 PDF |

启动器在桌面打开后检查更新，新版本在下次启动生效。可切回随包版本。启动器本身升级需更换完整便携包。当前可执行文件未做 Windows Authenticode 签名，请核实下载来源并保留系统安全防护。

## 业务测试

在仓库根目录使用 Node.js 24 和 npm 执行以下命令。

```sh
npm ci
node tests/analysis.cjs
```

测试使用八份模拟 PDF 和内存中的虚构 CSV，覆盖异常页与余额、24 小时和 1% 匹配边界、合并转账、原账还款保留、日均余额及报告脱敏。测试结果仅说明所测版式和规则的表现。真实银行格式兼容性和 Windows 界面交互需另行验证。

## 版本与发布

业务源文件独立放在 `app/`，可复用到其他平台。当前发行目标为 Windows x64。更新只涉及每版签名清单中的应用组件，固定启动器只负责校验、选版、下载与设置。更改 PDF 模板或页面脚本时，未变动的 PDF 引擎、界面和运行库均从已验证的本地版本复制。变更文件按文件整体压缩，并非文件内部的二进制差分。

更新器通过 GitHub Releases API 读取最新正式版本。下载发布清单并使用内置 RSA-3072 公钥核验，再按内容 SHA-256 取回缺少的压缩组件。检查解压大小、路径、文件哈希以及版本号，全部通过才切换目录。缓存位于 `%LOCALAPPDATA%\FlowLedger\win-x64`。版本损坏时会跳过，保留原安装目录。手工回退见使用说明。只读令牌也可以通过 `FLOWLEDGER_READ_TOKEN` 环境变量提供，优先于本机设置。应用不会从代码仓库分支直接执行未发布的代码。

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
$version = '3.0.1'  # 示例，必须对应一个尚未发布的更高版本
node scripts/package.cjs $version
dotnet run --project tests/update/Test.csproj -c Release -- dist/app
python scripts/archive.py
```

发行目录为 `artifacts/v版本号/`。每个版本使用干净的构建目录。将 ZIP、SHA256SUMS、清单、签名及其所有 part 文件作为同一正式 Release 的附件，以便支持跨版本增量更新。客户资料、真实对账单和输出报告都不得用作测试样例或发布附件。

仓库也提供 Windows Actions 工作流，可手动输入版本号运行构建、自检和签名，将结果打包为私有 artifact。通过后由维护者核对并发布 Release。更新的下载与切换由用户端启动器完成，不依赖云端任务持续运行。
