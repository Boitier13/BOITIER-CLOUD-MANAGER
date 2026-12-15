# Uniquement son laboratoire CI et sa seconde identité inventée.
param([string]$Root, [string]$ExpectedSid, [string]$Mode)
$ErrorActionPreference = 'Stop'
try {
  if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or !$env:PUBLIC) { exit 20 }
  $actual = (Resolve-Path -LiteralPath $Root).Path
  $public = (Resolve-Path -LiteralPath $env:PUBLIC).Path
  if ([IO.Path]::GetDirectoryName($actual) -ine $public -or [IO.Path]::GetFileName($actual) -cnotmatch '^BOITIER-DPAPI-FICTIF-[0-9a-f]{32}$') { exit 21 }
  if ([IO.File]::ReadAllText((Join-Path $actual 'marqueur-fictif.txt')) -cne 'BOITIER-DPAPI-CI-FICTIF-v1') { exit 22 }
  if ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value -cne $ExpectedSid) { exit 23 }
  $private = Join-Path $actual 'copie-protegee-fictive'
  if ($Mode -eq 'liste') {
    try { [IO.Directory]::GetFiles($private) | Out-Null; exit 10 }
    catch { if ($_.Exception -is [UnauthorizedAccessException] -or $_.Exception.InnerException -is [UnauthorizedAccessException]) { exit 0 }; exit 11 }
  }
  if ($Mode -eq 'coffre' -or $Mode -eq 'stockage' -or $Mode -eq 'coffre-partiel' -or $Mode -eq 'coffre-tronque' -or $Mode -eq 'stockage-altere') {
    $relative = if ($Mode -eq 'coffre') { 'coffres-copie-fictifs/google-accounts.enc' } elseif ($Mode -eq 'coffre-partiel') { 'coffres-partiels-fictifs/google-accounts.enc' } elseif ($Mode -eq 'coffre-tronque') { 'coffres-tronques-fictifs/google-accounts.enc' } elseif ($Mode -eq 'stockage-altere') { 'electron-stockage-altere-fictif/Local Storage/leveldb/CURRENT' } else { 'electron-copie-fictif/Local Storage/leveldb/CURRENT' }
    try { [IO.File]::ReadAllBytes((Join-Path $private $relative)) | Out-Null; exit 12 }
    catch { if ($_.Exception -is [UnauthorizedAccessException] -or $_.Exception.InnerException -is [UnauthorizedAccessException]) { exit 0 }; exit 13 }
  }
  exit 24
} catch { exit 25 }
