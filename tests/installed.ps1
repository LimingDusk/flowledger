# Only run on a disposable Windows CI runner with a fresh user profile.
param([Parameter(Mandatory=$true)][string]$Setup)
$ErrorActionPreference = "Stop"
if ($env:RUNNER_ENVIRONMENT -ne "github-hosted") { throw "A disposable GitHub-hosted Windows runner is required." }
$root = Join-Path $env:LOCALAPPDATA "Programs\FlowLedger"
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\FlowLedger'
$link = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) "FlowLedger.lnk"
$exe = Join-Path $root 'FlowLedger.exe'
$uninstaller = Join-Path $root 'Uninstall.exe'
$marker = Join-Path $root 'synthetic-report.html'
if ((Test-Path $root) -or (Test-Path $key) -or (Test-Path $link)) { throw "Existing install, refusing to start." }
function Invoke-FlowLedgerCheck([string]$Path, [string]$Argument) {
    $process = Start-Process -FilePath $Path -ArgumentList $Argument -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "Unexpected exit code $($process.ExitCode) from $Path" }
}
Invoke-FlowLedgerCheck $Setup '/S'
Invoke-FlowLedgerCheck $exe '--verify'
if (!(Test-Path $uninstaller) -or !(Test-Path $link)) { throw 'Missing uninstaller or desktop link.' }
$registration = Get-ItemProperty $key
if ($registration.UninstallString -ne ('"' + $uninstaller + '"')) { throw 'Uninstall registration mismatch.' }
$shell = New-Object -ComObject WScript.Shell
if ($shell.CreateShortcut($link).TargetPath -ne $exe) { throw 'Incorrect shortcut target.' }
Invoke-FlowLedgerCheck $Setup '/S'
Set-Content -LiteralPath $marker -Value 'keep this synthetic file' -NoNewline
Invoke-FlowLedgerCheck $uninstaller '/S'
$limit = [DateTime]::UtcNow.AddSeconds(20)
while ((Test-Path $key) -and [DateTime]::UtcNow -lt $limit) { Start-Sleep -Milliseconds 200 }
if ((Test-Path $key) -or (Test-Path $exe) -or (Test-Path $uninstaller) -or (Test-Path $link)) {
    throw 'Uninstall did not remove registration, launcher, uninstaller or shortcut.'
}
if ((Get-Content -Raw -LiteralPath $marker) -ne 'keep this synthetic file') { throw 'Synthetic file was not preserved.' }
Write-Output 'PASS: install, registration, shortcut, repair, uninstall, user file preservation.'
