# FlowLedger

FlowLedger 是一款 Windows x64 贷前流水复核工具。它在本机读取单个人民币账户的文字版 PDF 或 CSV，对照原账与筛选后收支，标出需人工核实的回款、划转和还款线索。工具不核验文件真伪，不作授信或审批决定。

## 开始使用

1. [下载 FlowLedger-Setup.exe](https://github.com/LimingDusk/flowledger/releases/latest/download/FlowLedger-Setup.exe)。适用于 Windows 10/11 x64，需 .NET Framework 4.8 和 Microsoft Edge WebView2 Evergreen。
2. 运行安装程序，在桌面打开 **FlowLedger**。仅为当前用户安装。若需要便携版，请从[发行页](https://github.com/LimingDusk/flowledger/releases/latest)下载 Windows x64 ZIP，完整解压并运行根目录的 `FlowLedger.exe`。
3. 选择“体验模拟账单”或导入流水。“收支概览”按当前规则显示**实际收入、实际支出、收支结余**，并单列**剔除收入、剔除支出**。点击金额查看对应流水，展开“账单详情”核对原始收支和余额。

收支结余等于实际收入减去实际支出，剔除金额已扣除。这里的“实际”指按规则计入，仍需核实资金用途。其他页面的次要信息可按需展开。点顶部“导出”，选择脱敏报告或明细 CSV。具体复核步骤见[使用说明](使用说明.txt)。

## 安装与卸载

安装目录为 `%LOCALAPPDATA%\Programs\FlowLedger`。桌面快捷方式指向启动器，程序组件在 `app` 内。不要直接运行 `app\Desk.exe`。

卸载前先导出结果并关闭窗口。进入 Windows 设置中的“已安装的应用”或“应用和功能”，找到 FlowLedger 并卸载。也可运行 `%LOCALAPPDATA%\Programs\FlowLedger\Uninstall.exe`。卸载仅移除清单核对通过的组件、安装器创建的入口和可安全删除的安装版更新。原始流水、导出报告和便携版保留。修改过的文件、用户自行添加的文件、部分设置或缓存可能保留。

## 升级到 v3.2.0

**v3.1.1 至 v3.1.4 便携版可继续增量升级。** 增量升级只替换应用组件。要使用桌面快捷方式与系统卸载入口，请运行一次安装包。安装版与便携版的设置及更新缓存独立。旧版 v3.0.0 和 v3.1.0 建议直接使用安装包。

点右下角“更新设置”查看版本和更新状态。点“检查更新”可手动检查。“自动更新”开关更改后立即保存。在线更新无需 GitHub 账号，不上传客户流水，断网时仍可分析。

打开“更多选项”可导入更高版本的完整发行 ZIP，或选择“切回初始版本”“恢复新版”。导入和版本切换均在重开后生效。仅曾保存凭据时可见“清除旧版凭据”。

安装版遇到启动问题时，从开始菜单打开“FlowLedger 更新与恢复”。便携版在解压目录运行 `FlowLedger.exe --settings`。若沿用旧便携包，此应急入口仍显示原版设置界面。

## 组成

| 目录 | 职责 |
| --- | --- |
| `app/` | PDF.js 文字提取、CSV 解析、逐笔余额核对、交易配对、月度指标、核对清单和脱敏报告 |
| `windows/desktop/` | WinForms 与 WebView2 本地界面，限制外部请求，处理导出 |
| `windows/launcher/` | 选择并启动有效版本，启动时检查更新，提供应急恢复入口 |
| `windows/shared/` | 签名与哈希校验、增量下载、离线导入、版本选择及清理 |
| `windows/installer/` | NSIS 安装与卸载向导、临时维护程序，负责安装文件、快捷方式和清单核对 |
| `scripts/` | 准备界面资源和桌面构建，运行 WebView2 集成检查 |
| `tests/`、`testdata/` | 业务回归测试和模拟 PDF |

当前可执行文件未做 Windows Authenticode 签名。启动器内置的公钥用于核验应用清单。请核实完整便携包的下载来源，保留系统安全防护。

## 业务测试

在仓库根目录使用 Node.js 24 和 npm 执行以下命令。

```sh
npm ci
node tests/analysis.cjs
node tests/assets.cjs
```

测试使用八份模拟 PDF 和内存中的虚构 CSV，覆盖异常页与余额、24 小时和 1% 匹配边界、合并转账、原账还款保留、日均余额及报告脱敏。测试结果仅说明所测版式和规则的表现。真实银行格式兼容性和 Windows 界面交互需另行验证。

## 版本与发布

业务源文件独立放在 `app/`，可复用到其他平台。当前发行目标为 Windows x64。更新只涉及每版签名清单中的应用组件，固定启动器只负责校验、选版、下载与设置。更改 PDF 模板或页面脚本时，未变动的 PDF 引擎、界面和运行库均从已验证的本地版本复制。变更文件按文件整体压缩，并非文件内部的二进制差分。

启动器匿名读取 GitHub Releases 上的 `flowledger-win-x64.feed`，前 384 字节为 RSA-3072 签名，其后为 JSON 清单原文。使用内置公钥核验签名后，启动器复用本地已核验组件，按需并行下载变更文件，最多同时下载 3 个。优先使用 GitHub Releases 直链，失败时先走 raw.githubusercontent.com 文件直链，最后尝试 GitHub Contents API。两条备用路径都直接读取 `windows-updates` 分支里的同一批签名清单与压缩文件，绕开发行附件的重定向。网络中断后，已下载并校验的组件可在下次检查时复用。所有在线路径都依赖 GitHub，网络不可用时请使用离线 ZIP。

更新会核对版本号、文件路径、解压大小和 SHA-256，全部通过后才将新目录纳入启动候选。便携版缓存位于 `%LOCALAPPDATA%\FlowLedger\win-x64`，安装版使用 `%LOCALAPPDATA%\FlowLedger\Installed\win-x64`。成功加载分析界面后才清理老版本，保留当前版本、待启用版本、最近一个已验证的旧更新以及随包版本。文件被占用、签名无效、有额外文件或含目录链接时跳过清理。启动时跳过损坏的缓存版本，保留原安装目录。应用不会从代码仓库分支直接执行未发布的代码。

### 在 Windows 构建

使用 .NET 8 SDK、.NET Framework 4.8、WebView2 Evergreen、Node 24、Python 3 和 NSIS 3。确保 makensis 在 PATH 或默认安装位置。以下 PowerShell 命令从全新检出目录运行。在可见桌面上执行 `desk.ps1` 会运行一次模拟 PDF 集成自检。

```powershell
npm ci --ignore-scripts
node tests/analysis.cjs
node tests/assets.cjs
node scripts/web.cjs
./scripts/desk.ps1
dotnet build windows/launcher/FlowLedger.csproj -c Release -o stage/boot
dotnet build windows/installer/Maintenance.csproj -c Release -o stage/maintenance
dotnet run --project tests/update/Test.csproj -c Release
```

### 打包与更新

仅由发布负责人在安全环境提供签名密钥。通过环境变量 `FLOWLEDGER_KEY_FILE` 指向仓库外的私钥文件，或使用 Actions Secret `FLOWLEDGER_SIGNING_KEY`。不要更换已分发客户端固定的公钥。部署新的信任根需要重新分发启动器。

```powershell
$version = '3.2.1'  # 示例，必须对应一个尚未发布的更高版本
node scripts/package.cjs $version
dotnet run --project tests/update/Test.csproj -c Release -- dist/app
python scripts/archive.py
dotnet run --project tests/update/Test.csproj -c Release -- --setup "artifacts/v$version/FlowLedger-v$version-Windows-x64.zip" stage/maintenance/inventory.txt
```

发行目录为 `artifacts/v版本号/`。每个版本使用干净的构建目录。将 `FlowLedger-Setup.exe`、完整 ZIP、`SHA256SUMS.txt`、`flowledger-win-x64.feed`、JSON 清单、签名及全部 `part-*.gz` 文件作为同一正式 Release 的附件，以便支持跨版本增量更新。客户资料、真实对账单和输出报告都不得用作测试样例或发布附件。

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
