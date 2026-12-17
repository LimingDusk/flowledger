$ErrorActionPreference = "Stop"
dotnet build windows/desktop/Desk.csproj -c Release -o stage/desk --nologo
if ($LASTEXITCODE) { throw "Cannot build Desk" }
node scripts/desktop.cjs
if ($LASTEXITCODE) { throw "Cannot prepare the desktop test files" }
$browser = Start-Process -FilePath .\dist\app\Desk.exe -ArgumentList '--smoke-test' -PassThru
if (!$browser.WaitForExit(120000)) { $browser.Kill(); throw "WebView2 test timed out" }
if (Test-Path desk-smoke.log) { Get-Content desk-smoke.log }
if ($browser.ExitCode -ne 0) { throw "WebView2 integration check failed: $($browser.ExitCode)" }

