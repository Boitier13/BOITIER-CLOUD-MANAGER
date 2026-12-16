# Test exclusivement sur runner GitHub hébergé éphémère, jamais sur le PC de l'utilisateur.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or !$env:PUBLIC) {
  throw 'Ce test exige un runner GitHub Windows hébergé et jetable.'
}
$tag = [Guid]::NewGuid().ToString('N')
$root = Join-Path $env:PUBLIC "BOITIER-DPAPI-FICTIF-$tag"
$userName = 'bcm' + $tag.Substring(0, 12)
$createdUser = $false
$createdRoot = $false
$cleanupFailure = $false
$phase = 'préparation du laboratoire'
$first = $null; $second = $null; $resume = $null; $copyProcess = $null; $accessProbe = $null
# Uniquement les marqueurs du dossier fictif créé ci-dessous.
function Wait-FictionalMarker([string]$name, $process) {
  $deadline = [DateTime]::UtcNow.AddSeconds(75)
  $file = Join-Path $root $name
  while (!(Test-Path -LiteralPath $file)) {
    $process.Refresh()
    if ($process.HasExited) { throw 'Processus fictif terminé avant son point de contrôle.' }
    if ([DateTime]::UtcNow -ge $deadline) { throw 'Point de contrôle fictif expiré.' }
    Start-Sleep -Milliseconds 150
  }
  if ([IO.File]::ReadAllText($file) -ne 'OK-FICTIF') { throw 'Marqueur fictif invalide.' }
}
function Get-FictionalSnapshot([string]$gatePhase) {
  $records = @()
  $dirs = if ($gatePhase -eq 'source') { @('coffres-source-fictifs') } else { @('coffres-source-fictifs', 'coffres-cible-fictifs') }
  foreach ($dirName in $dirs) {
    $dir = Join-Path $root $dirName
    if (!(Test-Path -LiteralPath $dir -PathType Container)) { throw 'Coffre fictif absent.' }
    foreach ($entry in @(Get-ChildItem -LiteralPath $dir -File | Sort-Object Name)) {
      $records += ($dirName + '/' + $entry.Name + ':' + (Get-FileHash -LiteralPath $entry.FullName -Algorithm SHA256).Hash)
    }
  }
  foreach ($name in @('archive-fictive.bin', 'cle-et-identite-fictives.json')) {
    $file = Join-Path $root $name
    if ($gatePhase -eq 'source') {
      if (Test-Path -LiteralPath $file) { throw 'Archive fictive creee avant autorisation.' }
    } else { $records += ($name + ':' + (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash) }
  }
  if ($gatePhase -eq 'source' -and (Test-Path -LiteralPath (Join-Path $root 'coffres-cible-fictifs'))) { throw 'Cible fictive creee avant autorisation.' }
  return ($records -join '|')
}
function Invoke-FictionalProbe([string]$mode, [string]$probePhase) {
  $probe = $null
  $oldTemp = $env:TEMP; $oldTmp = $env:TMP
  try {
    $env:TEMP = $root; $env:TMP = $root
    if ($probePhase -eq 'source') {
      $probe = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$script`"", $mode, "`"$root`"", $probePhase) -PassThru
    } else {
      $probe = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$script`"", $mode, "`"$root`"", $probePhase) -Credential $credential -LoadUserProfile -PassThru
    }
    if (!$probe.WaitForExit(45000)) { $probe.Kill(); throw 'Sonde de verrou fictive expirée.' }
    if ($probe.ExitCode -ne 0) { throw 'Sonde de verrou fictive échouée.' }
    $marker = Join-Path $root "verification-$mode-$probePhase.ok"
    if (!(Test-Path -LiteralPath $marker) -or [IO.File]::ReadAllText($marker) -ne 'OK-FICTIF') { throw 'Sonde fictive inachevée.' }
  } finally {
    $env:TEMP = $oldTemp; $env:TMP = $oldTmp
    if ($null -ne $probe) { $probe.Refresh(); if (!$probe.HasExited) { $probe.Kill(); $probe.WaitForExit(10000) | Out-Null } }
  }
}
function Test-FictionalContestedGate([string]$gatePhase, $process) {
  Wait-FictionalMarker "pret-verrou-$gatePhase.ok" $process
  $before = Get-FictionalSnapshot $gatePhase
  Invoke-FictionalProbe 'probe-busy' $gatePhase
  Wait-FictionalMarker "signal-verrou-$gatePhase.ok" $process
  $process.Refresh()
  if ($process.HasExited) { throw 'Operation fictive interrompue pendant la sonde.' }
  if ((Get-FictionalSnapshot $gatePhase) -cne $before) { throw 'Les fichiers fictifs ont changé pendant la sonde.' }
  $proceed = Join-Path $root "continuer-verrou-$gatePhase.ok"
  if (Test-Path -LiteralPath $proceed) { throw 'Marqueur fictif de continuation déjà présent.' }
  $pending = $proceed + '.pending'
  if (Test-Path -LiteralPath $pending) { throw 'Marqueur fictif temporaire déjà présent.' }
  [IO.File]::WriteAllText($pending, 'CONTINUER-FICTIF', [Text.UTF8Encoding]::new($false))
  [IO.File]::Move($pending, $proceed)
}
try {
  if (Test-Path -LiteralPath $root) { throw 'Le dossier de test existe déjà.' }
  if (Get-LocalUser -Name $userName -ErrorAction SilentlyContinue) { throw 'Le compte de test existe déjà.' }
  New-Item -ItemType Directory -Path $root -ErrorAction Stop | Out-Null
  $createdRoot = $true
  $bytes = [byte[]]::new(32)
  [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
  $passwordText = 'A9!' + [Convert]::ToBase64String($bytes)
  $password = ConvertTo-SecureString $passwordText -AsPlainText -Force
  $passwordText = $null
  [Array]::Clear($bytes, 0, $bytes.Length)
  $phase = 'création du compte fictif'
  New-LocalUser -Name $userName -Password $password -PasswordNeverExpires -AccountNeverExpires -ErrorAction Stop | Out-Null
  $createdUser = $true
  $phase = 'configuration des accès du compte fictif'
  $localSid = (Get-LocalUser -Name $userName -ErrorAction Stop).SID
  $members = @(Get-LocalGroupMember -SID 'S-1-5-32-545' -ErrorAction Stop)
  if (!($members | Where-Object { $_.SID -eq $localSid })) {
    Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $userName -ErrorAction Stop
  }
  $currentSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
  if ($currentSid -eq $localSid -or (@(Get-LocalGroupMember -SID 'S-1-5-32-544' -ErrorAction Stop) | Where-Object { $_.SID -eq $localSid })) { throw 'Identite de test invalide.' }
  $acl = [System.Security.AccessControl.DirectorySecurity]::new()
  $acl.SetAccessRuleProtection($true, $false)
  $inherit = [System.Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
  $propagation = [System.Security.AccessControl.PropagationFlags]::None
  $allow = [System.Security.AccessControl.AccessControlType]::Allow
  foreach ($sid in @($currentSid, [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18'), [System.Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))) {
    $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', $inherit, $propagation, $allow))
  }
  $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($localSid, 'Modify', $inherit, $propagation, $allow))
  Set-Acl -LiteralPath $root -AclObject $acl
  $phase = 'préparation des composants isolés'
  [IO.File]::WriteAllText((Join-Path $root 'marqueur-fictif.txt'), 'BOITIER-DPAPI-CI-FICTIF-v1', [Text.UTF8Encoding]::new($false))
  Copy-Item -LiteralPath 'node_modules/electron/dist' -Destination (Join-Path $root 'electron') -Recurse
  Copy-Item -LiteralPath 'desktop/backup-prototype/windows/dist/dpapi-cross-test.cjs' -Destination (Join-Path $root 'test-fictif.cjs')
  Copy-Item -LiteralPath 'desktop/backup-prototype/windows/dist/closed-copy-test.cjs' -Destination (Join-Path $root 'lecture-copie-fictive.cjs')
  Copy-Item -LiteralPath 'desktop/backup-prototype/windows/private-copy-cross-probe.ps1' -Destination (Join-Path $root 'sonde-privee-fictive.ps1')
  Copy-Item -LiteralPath 'desktop/backup-prototype/windows/dist/startup-renderer-test.js' -Destination (Join-Path $root 'test-demarrage-fictif.js')
  Copy-Item -LiteralPath 'desktop/backup-prototype/windows/dist/guarded-store-renderer.js' -Destination (Join-Path $root 'garde-store-fictive.js')
  $exe = Join-Path $root 'electron/electron.exe'
  $script = Join-Path $root 'test-fictif.cjs'
  if (!(Test-Path -LiteralPath $exe) -or !(Test-Path -LiteralPath $script)) { throw 'Composants de test introuvables.' }
  $phase = 'test du profil Windows source'
  $first = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$script`"", 'source', "`"$root`"") -PassThru
  Test-FictionalContestedGate 'source' $first
  if (!$first.WaitForExit(60000)) { $first.Kill(); throw 'Test du profil source expiré.' }
  if ($first.ExitCode -ne 0) { throw "Test du profil source échoué ($($first.ExitCode))." }
  if (!(Test-Path -LiteralPath (Join-Path $root 'verification-source.ok'))) { throw 'Vérification source inachevée.' }
  Invoke-FictionalProbe 'probe-free' 'source'
  $phase = 'copie apres fermeture normale de Chromium fictif'
  # Uniquement les deux repertoires fictifs crees par le processus source.
  function Get-ClosedSourceDigest {
    $records = @()
    foreach ($folder in @('electron-source-fictif', 'coffres-source-fictifs')) {
      $path = Join-Path $root $folder
      foreach ($file in @(Get-ChildItem -LiteralPath $path -File -Force -Recurse | Sort-Object FullName)) {
        $records += ($file.FullName.Substring($root.Length) + ':' + (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash)
      }
    }
    return ($records -join '|')
  }
  $closedBefore = Get-ClosedSourceDigest
  $credential = [System.Management.Automation.PSCredential]::new(".\$userName", $password)
  $private = Join-Path $root 'copie-protegee-fictive'
  New-Item -ItemType Directory -Path $private -ErrorAction Stop | Out-Null
  $privateAcl = [System.Security.AccessControl.DirectorySecurity]::new()
  $privateAcl.SetAccessRuleProtection($true, $false)
  foreach ($sid in @($currentSid, [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18'), [System.Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))) {
    $privateAcl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', $inherit, $propagation, $allow))
  }
  Set-Acl -LiteralPath $private -AclObject $privateAcl
  if (!(Get-Acl -LiteralPath $private).AreAccessRulesProtected) { throw 'Heritage du dossier fictif actif.' }
  function Test-PrivateCopyAccess([string]$mode) {
    $helper = Join-Path $root 'sonde-privee-fictive.ps1'
    $ps = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
    $argsForProbe = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', "`"$helper`"", '-Root', "`"$root`"", '-ExpectedSid', $localSid.Value, '-Mode', $mode)
    $oldTemp = $env:TEMP; $oldTmp = $env:TMP
    try {
      $env:TEMP = $root; $env:TMP = $root
      $script:accessProbe = Start-Process -FilePath $ps -ArgumentList $argsForProbe -Credential $credential -LoadUserProfile -PassThru
    } finally { $env:TEMP = $oldTemp; $env:TMP = $oldTmp }
    if (!$script:accessProbe.WaitForExit(60000)) { $script:accessProbe.Kill(); throw 'Sonde privee fictive expiree.' }
    if ($script:accessProbe.ExitCode -ne 0) { throw "Sonde privee fictive echouee ($($script:accessProbe.ExitCode))." }
    $script:accessProbe = $null
  }
  $phase = 'protection avant copie fictive'
  Test-PrivateCopyAccess 'liste'
  Copy-Item -LiteralPath (Join-Path $root 'electron-source-fictif') -Destination (Join-Path $private 'electron-copie-fictif') -Recurse -ErrorAction Stop
  if (!(Test-Path -LiteralPath (Join-Path $private 'electron-copie-fictif/Local Storage/leveldb/CURRENT'))) { throw 'Stockage Chromium fictif absent.' }
  Test-PrivateCopyAccess 'stockage'
  $copyScript = Join-Path $root 'lecture-copie-fictive.cjs'
  $phase = 'reglages fictifs alteres sur une copie separee'
  Copy-Item -LiteralPath (Join-Path $root 'electron-source-fictif') -Destination (Join-Path $private 'electron-stockage-altere-fictif') -Recurse -ErrorAction Stop
  if (!(Test-Path -LiteralPath (Join-Path $private 'electron-stockage-altere-fictif/Local Storage/leveldb/CURRENT'))) { throw 'Copie de stockage fictif absente.' }
  Test-PrivateCopyAccess 'stockage-altere'
  $copyProcess = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$copyScript`"", "`"$root`"", 'alterer-stockage') -PassThru
  if (!$copyProcess.WaitForExit(90000)) { $copyProcess.Kill(); throw 'Alteration fictive expiree.' }
  if ($copyProcess.ExitCode -ne 0 -or !(Test-Path -LiteralPath (Join-Path $root 'verification-alteration-stockage.ok'))) { throw 'Alteration fictive non obtenue.' }
  $phase = 'refus et relecture des reglages fictifs alteres'
  foreach ($mode in @('refus-stockage', 'refus-stockage-relecture')) {
    $copyProcess = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$copyScript`"", "`"$root`"", $mode) -PassThru
    if (!$copyProcess.WaitForExit(90000)) { $copyProcess.Kill(); throw 'Refus de stockage fictif expire.' }
    if ($copyProcess.ExitCode -ne 0 -or !(Test-Path -LiteralPath (Join-Path $root "verification-$mode.ok"))) { throw 'Stockage fictif altere non refuse.' }
    if ((Test-Path -LiteralPath (Join-Path $root 'archive-apres-fermeture.bin')) -or (Test-Path -LiteralPath (Join-Path $root 'cle-apres-fermeture.json'))) { throw 'Archive fictive prematuree.' }
    if ((Get-ClosedSourceDigest) -cne $closedBefore) { throw 'Source fictive modifiee pendant le refus.' }
  }
  Test-PrivateCopyAccess 'stockage-altere'
  Test-PrivateCopyAccess 'stockage'
  $phase = 'interruption pendant copie des coffres fictifs'
  $copyProcess = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$copyScript`"", "`"$root`"", 'copie-partielle') -PassThru
  if (!$copyProcess.WaitForExit(90000)) { $copyProcess.Kill(); throw 'Copie partielle fictive expiree.' }
  if ($copyProcess.ExitCode -ne 74 -or !(Test-Path -LiteralPath (Join-Path $root 'verification-copie-partielle.ok'))) { throw 'Copie partielle fictive absente.' }
  $partial = Join-Path $private 'coffres-partiels-fictifs'
  $partialFile = Join-Path $partial 'google-accounts.enc'
  $partialFiles = @(Get-ChildItem -LiteralPath $partial -File -Force)
  if ($partialFiles.Count -ne 1 -or $partialFiles[0].Name -cne 'google-accounts.enc') { throw 'Copie partielle fictive incorrecte.' }
  $partialHash = (Get-FileHash -LiteralPath $partialFile -Algorithm SHA256).Hash
  Test-PrivateCopyAccess 'coffre-partiel'
  $phase = 'refus de la copie partielle fictive'
  $copyProcess = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$copyScript`"", "`"$root`"", 'refus-partiel') -PassThru
  if (!$copyProcess.WaitForExit(90000)) { $copyProcess.Kill(); throw 'Refus copie partielle expire.' }
  if ($copyProcess.ExitCode -ne 0 -or !(Test-Path -LiteralPath (Join-Path $root 'verification-refus-partiel.ok'))) { throw 'Copie partielle non refusee.' }
  if (Test-Path -LiteralPath (Join-Path $root 'archive-apres-fermeture.bin')) { throw 'Archive prematuree fictive.' }
  if (@(Get-ChildItem -LiteralPath $partial -File -Force).Count -ne 1 -or (Get-FileHash -LiteralPath $partialFile -Algorithm SHA256).Hash -cne $partialHash) { throw 'Copie partielle fictive modifiee.' }
  if ((Get-ClosedSourceDigest) -cne $closedBefore) { throw 'Source fictive modifiee pendant la copie partielle.' }
  $phase = 'troncature simulee de coffre fictif'
  $copyProcess = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$copyScript`"", "`"$root`"", 'copie-tronquee') -PassThru
  if (!$copyProcess.WaitForExit(90000)) { $copyProcess.Kill(); throw 'Copie tronquee fictive expiree.' }
  if ($copyProcess.ExitCode -ne 75 -or !(Test-Path -LiteralPath (Join-Path $root 'verification-copie-tronquee.ok'))) { throw 'Copie tronquee fictive absente.' }
  $truncated = Join-Path $private 'coffres-tronques-fictifs'
  $truncatedFile = Join-Path $truncated 'google-accounts.enc'
  $originalFile = Join-Path $root 'coffres-source-fictifs/google-accounts.enc'
  if ((Get-Item -LiteralPath $truncatedFile).Length -le 0 -or (Get-Item -LiteralPath $truncatedFile).Length -ge (Get-Item -LiteralPath $originalFile).Length) { throw 'Troncature fictive absente.' }
  function Get-TruncatedCopyDigest {
    $entries = @(Get-ChildItem -LiteralPath $truncated -File -Force | Sort-Object Name)
    if ($entries.Count -ne 4) { throw 'Inventaire tronque fictif incorrect.' }
    return (($entries | ForEach-Object { $_.Name + ':' + (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash }) -join '|')
  }
  $truncatedBefore = Get-TruncatedCopyDigest
  foreach ($name in @('mega-sessions.enc', 'shadow-accounts.enc', 'terabox-accounts.enc')) {
    if ((Get-FileHash -LiteralPath (Join-Path $truncated $name) -Algorithm SHA256).Hash -cne (Get-FileHash -LiteralPath (Join-Path $root "coffres-source-fictifs/$name") -Algorithm SHA256).Hash) { throw 'Coffre temoin fictif modifie.' }
  }
  Test-PrivateCopyAccess 'coffre-tronque'
  $phase = 'refus de coffre fictif tronque'
  $copyProcess = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$copyScript`"", "`"$root`"", 'refus-tronque') -PassThru
  if (!$copyProcess.WaitForExit(90000)) { $copyProcess.Kill(); throw 'Refus coffre tronque expire.' }
  if ($copyProcess.ExitCode -ne 0 -or !(Test-Path -LiteralPath (Join-Path $root 'verification-refus-tronque.ok'))) { throw 'Coffre tronque non refuse.' }
  if (Test-Path -LiteralPath (Join-Path $root 'archive-apres-fermeture.bin')) { throw 'Archive prematuree fictive.' }
  if ((Get-TruncatedCopyDigest) -cne $truncatedBefore -or (Get-ClosedSourceDigest) -cne $closedBefore) { throw 'Copie tronquee ou source fictive modifiee.' }
  Test-PrivateCopyAccess 'coffre-tronque'
  $phase = 'nouvelle copie complete fictive'
  Copy-Item -LiteralPath (Join-Path $root 'coffres-source-fictifs') -Destination (Join-Path $private 'coffres-copie-fictifs') -Recurse -ErrorAction Stop
  if ((Get-ClosedSourceDigest) -cne $closedBefore) { throw 'Source fictive modifiee pendant la copie.' }
  Test-PrivateCopyAccess 'liste'
  Test-PrivateCopyAccess 'coffre'
  Test-PrivateCopyAccess 'stockage'
  $phase = 'precontrole depuis coffres fictifs copies'
  $copyProcess = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$copyScript`"", "`"$root`"", 'observation-coffres') -PassThru
  if (!$copyProcess.WaitForExit(90000)) { $copyProcess.Kill(); throw 'Observation fictive expiree.' }
  if ($copyProcess.ExitCode -ne 0 -or !(Test-Path -LiteralPath (Join-Path $root 'verification-observation-coffres.ok'))) { throw 'Observation fictive inachevee.' }
  if ((Get-ClosedSourceDigest) -cne $closedBefore) { throw 'Source fictive modifiee pendant observation.' }
  if ((Test-Path -LiteralPath (Join-Path $root 'archive-apres-fermeture.bin')) -or (Test-Path -LiteralPath (Join-Path $root 'cle-apres-fermeture.json'))) { throw 'Archive fictive prematuree.' }
  if ((Get-TruncatedCopyDigest) -cne $truncatedBefore -or (Get-FileHash -LiteralPath $partialFile -Algorithm SHA256).Hash -cne $partialHash) { throw 'Preparations fictives modifiees.' }
  Test-PrivateCopyAccess 'coffre'
  $phase = 'interruption simulee de lecture de la copie fictive'
  $copyProcess = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$copyScript`"", "`"$root`"", 'interruption-fictive') -PassThru
  if (!$copyProcess.WaitForExit(90000)) { $copyProcess.Kill(); throw 'Interruption fictive expiree.' }
  if ($copyProcess.ExitCode -ne 73 -or !(Test-Path -LiteralPath (Join-Path $root 'verification-interruption-copie.ok'))) { throw 'Interruption fictive non obtenue.' }
  if (Test-Path -LiteralPath (Join-Path $root 'archive-apres-fermeture.bin')) { throw 'Archive prematuree fictive.' }
  if ((Get-ClosedSourceDigest) -cne $closedBefore) { throw 'Source fictive modifiee apres interruption.' }
  Test-PrivateCopyAccess 'liste'
  Test-PrivateCopyAccess 'coffre'
  Test-PrivateCopyAccess 'stockage'
  $phase = 'lecture isolee et archive apres fermeture fictive'
  $copyProcess = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$copyScript`"", "`"$root`"") -PassThru
  if (!$copyProcess.WaitForExit(90000)) { $copyProcess.Kill(); throw 'Lecture copie fictive expiree.' }
  if ($copyProcess.ExitCode -ne 0) { throw "Lecture copie fictive echouee ($($copyProcess.ExitCode))." }
  if (!(Test-Path -LiteralPath (Join-Path $root 'verification-copie-fermee.ok'))) { throw 'Lecture de copie fictive incomplete.' }
  if ((Get-ClosedSourceDigest) -cne $closedBefore) { throw 'Source fictive modifiee par la lecture de copie.' }
  # La cible utilise maintenant l'archive issue des copies, pas celle qui a ete
  # produite pendant que le premier profil Chromium etait encore ouvert.
  Move-Item -LiteralPath (Join-Path $root 'archive-fictive.bin') -Destination (Join-Path $root 'archive-avant-fermeture.bin')
  Move-Item -LiteralPath (Join-Path $root 'cle-et-identite-fictives.json') -Destination (Join-Path $root 'cle-avant-fermeture.json')
  Move-Item -LiteralPath (Join-Path $root 'archive-apres-fermeture.bin') -Destination (Join-Path $root 'archive-fictive.bin')
  Move-Item -LiteralPath (Join-Path $root 'cle-apres-fermeture.json') -Destination (Join-Path $root 'cle-et-identite-fictives.json')
  Test-PrivateCopyAccess 'coffre'
  Test-PrivateCopyAccess 'coffre-partiel'
  Test-PrivateCopyAccess 'coffre-tronque'
  Test-PrivateCopyAccess 'stockage'
  Test-PrivateCopyAccess 'stockage-altere'
  if ((Get-TruncatedCopyDigest) -cne $truncatedBefore) { throw 'Copie tronquee fictive modifiee apres reprise.' }
  if (@(Get-ChildItem -LiteralPath $partial -File -Force).Count -ne 1 -or (Get-FileHash -LiteralPath $partialFile -Algorithm SHA256).Hash -cne $partialHash) { throw 'Copie partielle fictive modifiee apres reprise.' }
  $phase = 'test du second profil Windows'
  # Si l'environnement est hérité, TEMP du runner peut être inaccessible au compte fictif.
  $previousTemp = $env:TEMP; $previousTmp = $env:TMP
  try {
    $env:TEMP = $root; $env:TMP = $root
    $second = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$script`"", 'target', "`"$root`"") -Credential $credential -LoadUserProfile -PassThru
  } finally { $env:TEMP = $previousTemp; $env:TMP = $previousTmp }
  Test-FictionalContestedGate 'target' $second
  if (!$second.WaitForExit(90000)) { $second.Kill(); throw 'Test du second profil expiré.' }
  if ($second.ExitCode -ne 0) { throw "Test du second profil échoué ($($second.ExitCode))." }
  if (!(Test-Path -LiteralPath (Join-Path $root 'verification-target.ok'))) { throw 'Vérification cible inachevée.' }
  Invoke-FictionalProbe 'probe-free' 'target'
  $phase = 'reprise après échec fictif des réglages'
  try {
    $env:TEMP = $root; $env:TMP = $root
    $resume = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$script`"", 'resume-target', "`"$root`"") -Credential $credential -LoadUserProfile -PassThru
  } finally { $env:TEMP = $previousTemp; $env:TMP = $previousTmp }
  Test-FictionalContestedGate 'resume-target' $resume
  if (!$resume.WaitForExit(90000)) { $resume.Kill(); throw 'Reprise fictive expirée.' }
  if ($resume.ExitCode -ne 0) { throw "Reprise fictive échouée ($($resume.ExitCode))." }
  if (!(Test-Path -LiteralPath (Join-Path $root 'verification-resume-target.ok'))) { throw 'Reprise fictive inachevée.' }
  Invoke-FictionalProbe 'probe-free' 'resume-target'
  $phase = 'relecture après redémarrage du second profil'
  try {
    $env:TEMP = $root; $env:TMP = $root
    $targetCheck = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$script`"", 'verify-target', "`"$root`"") -Credential $credential -LoadUserProfile -PassThru
  } finally { $env:TEMP = $previousTemp; $env:TMP = $previousTmp }
  if (!$targetCheck.WaitForExit(90000)) { $targetCheck.Kill(); throw 'Relecture du second profil expirée.' }
  if ($targetCheck.ExitCode -ne 0) { throw "Relecture du second profil échouée ($($targetCheck.ExitCode))." }
  if (!(Test-Path -LiteralPath (Join-Path $root 'verification-verify-target.ok'))) { throw 'Relecture cible inachevée.' }
  $phase = 'vérification finale du profil Windows source'
  $check = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList @("`"$script`"", 'verify-source', "`"$root`"") -PassThru
  if (!$check.WaitForExit(60000)) { $check.Kill(); throw 'Vérification de la source expirée.' }
  if ($check.ExitCode -ne 0) { throw "Vérification de la source échouée ($($check.ExitCode))." }
  if (!(Test-Path -LiteralPath (Join-Path $root 'verification-verify-source.ok'))) { throw 'Relecture source inachevée.' }
  Write-Output 'Deux identités Windows : verrou fictif contesté pendant préparation et reprise, relecture et source inchangée.'
} catch {
  # Message contrôlé : ne pas publier de valeur de compte, clé ou mot de passe.
  Write-Output "::error::Échec de l’étape : $phase"
  if ($null -ne $first -and $first.HasExited -and $phase -eq 'test du profil Windows source') { Write-Output "::error::Code source : $($first.ExitCode)" }
  if ($null -ne $copyProcess -and $copyProcess.HasExited -and $phase -eq 'precontrole depuis coffres fictifs copies') { Write-Output "::error::Code observation fictive : $($copyProcess.ExitCode)" }
  if ($null -ne $second -and $second.HasExited -and $phase -eq 'test du second profil Windows') { Write-Output "::error::Code cible : $($second.ExitCode)" }
  if ($null -ne $resume -and $resume.HasExited -and $phase -eq 'reprise après échec fictif des réglages') { Write-Output "::error::Code reprise : $($resume.ExitCode)" }
  if ($null -ne $targetCheck -and $targetCheck.HasExited -and $phase -eq 'relecture après redémarrage du second profil') { Write-Output "::error::Code relecture cible : $($targetCheck.ExitCode)" }
  if ($null -ne $check -and $check.HasExited -and $phase -eq 'vérification finale du profil Windows source') { Write-Output "::error::Code vérification source : $($check.ExitCode)" }
  throw 'Échec du test fictif entre deux profils Windows.'
} finally {
  # Seulement les processus fictifs créés par ce script sur le runner jetable.
  foreach ($process in @($first, $second, $resume, $copyProcess, $accessProbe)) {
    if ($null -ne $process) { $process.Refresh(); if (!$process.HasExited) { $process.Kill(); $process.WaitForExit(10000) | Out-Null } }
  }
  $credential = $null
  $password = $null
  if ($createdUser) {
    try { Remove-LocalUser -Name $userName -ErrorAction Stop }
    catch { $cleanupFailure = $true; Write-Output '::error::Nettoyage du compte de test Windows échoué.' }
  }
  if ($createdRoot) {
    try { Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction Stop }
    catch { $cleanupFailure = $true; Write-Output '::error::Nettoyage du dossier de test Windows échoué.' }
  }
  if ($cleanupFailure) { throw 'Nettoyage CI incomplet.' }
}
