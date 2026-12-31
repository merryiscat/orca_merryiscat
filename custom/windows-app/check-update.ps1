# Installs the release before this one on a throwaway Windows machine and lets it update itself.
param([Parameter(Mandatory)][string]$Before)
$ErrorActionPreference = 'Stop'
$version = (Get-Content "$PSScriptRoot/../../src/shared/custom/merry-app.json" | ConvertFrom-Json).version
$app = "$env:LOCALAPPDATA\Programs\orca-merry\orca-merry.exe"
function Shown {
  (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' |
    Where-Object { $_.DisplayName -like 'orca-merry*' }).DisplayVersion
}

$run = Start-Process $Before -ArgumentList '/S' -PassThru
if (-not $run.WaitForExit(300000) -or $run.ExitCode -ne 0) { throw 'the release before did not install' }
Write-Host "installed $(Shown)"
if ((Shown) -eq $version) { throw 'the release before has the same version' }

Start-Process $app -ArgumentList '--remote-debugging-port=9333'
node "$PSScriptRoot/drive-update.mjs"
if ($LASTEXITCODE -ne 0) { throw 'the app did not download the update' }
for ($i = 0; $i -lt 90 -and (Shown) -ne $version; $i++) { Start-Sleep 2 }
if ((Shown) -ne $version) { throw "still $(Shown) after the update" }
for ($i = 0; $i -lt 60 -and -not (Get-Process orca-merry -ErrorAction SilentlyContinue); $i++) { Start-Sleep 2 }
if (-not (Get-Process orca-merry -ErrorAction SilentlyContinue)) { throw 'the app did not come back after the update' }
Write-Host "updated itself to $(Shown)"
