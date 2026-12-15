# Processus auxiliaire : laboratoire fictif GitHub uniquement.
param([string]$Root, [string]$Mode)
$ErrorActionPreference = 'Stop'
try {
  if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or !$env:PUBLIC) { exit 20 }
  $actual = (Resolve-Path -LiteralPath $Root).Path
  $public = (Resolve-Path -LiteralPath $env:PUBLIC).Path
  if ([IO.Path]::GetDirectoryName($actual) -ine $public -or [IO.Path]::GetFileName($actual) -cnotmatch '^BOITIER-PRIVE-FICTIF-[0-9a-f]{32}$') { exit 21 }
  if ([IO.File]::ReadAllText((Join-Path $actual 'marqueur.txt')) -cne 'BOITIER-ACL-FICTIF-v1') { exit 22 }
  $private = Join-Path $actual 'copie-privee-fictive'
  $file = Join-Path $private 'reglages-fictifs.txt'
  if ($Mode -eq 'lecture-permise') {
    if ([IO.File]::ReadAllText((Join-Path $actual 'temoin-public.txt')) -cne 'TEMOIN-FICTIF') { exit 23 }
    exit 0
  }
  if ($Mode -eq 'liste-refusee') {
    try { [IO.Directory]::GetFiles($private) | Out-Null; exit 10 }
    catch { if ($_.Exception -is [UnauthorizedAccessException] -or $_.Exception.InnerException -is [UnauthorizedAccessException]) { exit 0 }; exit 11 }
  }
  if ($Mode -eq 'lecture-refusee') {
    try { [IO.File]::ReadAllText($file) | Out-Null; exit 12 }
    catch { if ($_.Exception -is [UnauthorizedAccessException] -or $_.Exception.InnerException -is [UnauthorizedAccessException]) { exit 0 }; exit 13 }
  }
  if ($Mode -eq 'ecriture-interrompue') {
    # Donnée synthétique dans un répertoire déjà protégé par le parent CI.
    $stream = [IO.File]::Open($file, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try {
      $bytes = [Text.Encoding]::UTF8.GetBytes('CONTENU-STRICTEMENT-FICTIF-POUR-ESSAI')
      $stream.Write($bytes, 0, $bytes.Length)
      $stream.Flush($true)
    } finally { $stream.Dispose() }
    # Sortie anormale simulée, sans retrait de la copie.
    [Environment]::Exit(73)
  }
  exit 24
} catch { exit 25 }
