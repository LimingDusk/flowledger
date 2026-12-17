$ErrorActionPreference = "Stop"
dotnet build windows/Desk.csproj -c Release -o stage/desk --nologo
if ($LASTEXITCODE) { throw "Cannot build Desk" }
foreach ($name in @('Desk.exe','Desk.exe.config','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll')) {
    $file = Get-ChildItem -Recurse stage/desk -Filter $name | Where-Object { $_.FullName -notmatch 'win-(arm64|x86)' } | Select-Object -First 1
    if (!$file) { throw "Missing $name in desktop build" }
    Copy-Item $file.FullName -Destination dist/app/
}
$browser = Start-Process -FilePath .\dist\app\Desk.exe -ArgumentList '--smoke-test' -PassThru
if (!$browser.WaitForExit(120000)) { $browser.Kill(); throw "WebView2 test timed out" }
if (Test-Path desk-smoke.log) { Get-Content desk-smoke.log }
if ($browser.ExitCode -ne 0) { throw "WebView2 integration check failed: $($browser.ExitCode)" }

