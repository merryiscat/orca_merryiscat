# Installs the original Orca and orca-merry on a throwaway Windows machine and checks neither touches the other.
param([Parameter(Mandatory)][string]$Original, [Parameter(Mandatory)][string]$Merry)
$ErrorActionPreference = 'Stop'
$version = (Get-Content "$PSScriptRoot/../../src/shared/custom/merry-app.json" | ConvertFrom-Json).version
$originalDir = "$env:LOCALAPPDATA\Programs\Orca"
$merryDir = "$env:LOCALAPPDATA\Programs\orca-merry"
$failed = @()
function Check([string]$what, [bool]$ok) {
  Write-Host "$(if ($ok) { 'ok  ' } else { 'FAIL' }) $what"
  if (-not $ok) { $script:failed += $what }
}
function Install([string]$file) {
  $run = Start-Process $file -ArgumentList '/S' -PassThru
  if (-not $run.WaitForExit(300000)) { throw "$file did not finish" }
  if ($run.ExitCode -ne 0) { throw "$file exited with $($run.ExitCode)" }
}
function Running([string]$dir) {
  @(Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith("$dir\", 'OrdinalIgnoreCase') }).Count -gt 0
}
function Entries {
  Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' |
    Where-Object { $_.DisplayName -match '^(Orca|orca-merry)' }
}

Install $Original
Check 'the original is installed' (Test-Path "$originalDir\Orca.exe")
Start-Process "$originalDir\Orca.exe"
Start-Sleep 40
Check 'the original runs' (Running $originalDir)
Check 'the original keeps its data in its own folder' (Test-Path "$env:APPDATA\orca\*")

Install $Merry
Check 'orca-merry is installed in its own folder' (Test-Path "$merryDir\orca-merry.exe")
Check 'the original stays installed' (Test-Path "$originalDir\Orca.exe")
Check 'the original keeps running during the install' (Running $originalDir)
Check 'installing alone makes no orca-merry data' (-not (Test-Path "$env:APPDATA\orca-merry\orca-data.json"))
Entries | ForEach-Object { Write-Host "     $($_.DisplayName) $($_.DisplayVersion)" }
Check 'Windows lists both apps' (@(Entries).Count -eq 2)
Check "Windows lists orca-merry as $version" (@(Entries | Where-Object { $_.DisplayName -like 'orca-merry*' -and $_.DisplayVersion -eq $version }).Count -eq 1)

Start-Process "$merryDir\orca-merry.exe"
Start-Sleep 40
Check 'both run at the same time' ((Running $merryDir) -and (Running $originalDir))
Check 'orca-merry keeps its data in its own folder' (Test-Path "$env:APPDATA\orca-merry\*")
Get-ChildItem "$env:APPDATA\orca-merry" -ErrorAction SilentlyContinue | Select-Object -First 40 -ExpandProperty Name | Write-Host
$link = (Get-ItemProperty 'HKCU:\Software\Classes\orca\shell\open\command' -ErrorAction SilentlyContinue).'(default)'
Check "orca:// links stay with the original ($link)" (-not ($link -match 'orca-merry'))
$cli = & "$merryDir\resources\bin\orca.exe" status 2>&1 | Out-String
Write-Host $cli
Check 'the orca-merry command reaches orca-merry' ($cli -match 'runtimeReachable: true')

$uninstaller = (Get-ChildItem $merryDir -Filter 'Uninstall*.exe').FullName
Start-Process $uninstaller -ArgumentList '/S' -Wait
for ($i = 0; $i -lt 60 -and (Test-Path "$merryDir\orca-merry.exe"); $i++) { Start-Sleep 2 }
Check 'orca-merry is removed' (-not (Test-Path "$merryDir\orca-merry.exe"))
if (Test-Path $merryDir) {
  Get-ChildItem $merryDir -Recurse -File | Select-Object -First 40 -ExpandProperty FullName | Write-Host
  Get-Process | Where-Object { $_.Path -like "$merryDir\*" } | ForEach-Object { Write-Host "     $($_.Id) $($_.Path)" }
}
Check 'the original stays installed after the removal' (Test-Path "$originalDir\Orca.exe")
Check 'the original keeps running during the removal' (Running $originalDir)

if ($failed.Count) { throw "$($failed.Count) failed: $($failed -join '; ')" }
