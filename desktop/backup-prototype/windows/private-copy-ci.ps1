# Exclusivement runner GitHub Windows jetable ; aucune donnée utilisateur.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or !$env:PUBLIC) { throw 'Runner Windows fictif requis.' }
$tag = [Guid]::NewGuid().ToString('N')
$root = Join-Path $env:PUBLIC "BOITIER-PRIVE-FICTIF-$tag"
$userName = 'bcp' + $tag.Substring(0, 12)
$createdRoot = $false; $createdUser = $false; $failure = $false
$phase = 'preparation'; $process = $null; $credential = $null; $password = $null; $lastCode = $null
try {
  if ((Test-Path -LiteralPath $root) -or (Get-LocalUser -Name $userName -ErrorAction SilentlyContinue)) { throw 'Collision fictive.' }
  New-Item -ItemType Directory -Path $root -ErrorAction Stop | Out-Null
  $createdRoot = $true
  $bytes = [byte[]]::new(32)
  [Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
  $passwordText = 'A9!' + [Convert]::ToBase64String($bytes)
  $password = ConvertTo-SecureString $passwordText -AsPlainText -Force
  $passwordText = $null; [Array]::Clear($bytes, 0, $bytes.Length)
  New-LocalUser -Name $userName -Password $password -PasswordNeverExpires -AccountNeverExpires -ErrorAction Stop | Out-Null
  $createdUser = $true
  $otherSid = (Get-LocalUser -Name $userName -ErrorAction Stop).SID
  $usersSid = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-545')
  if (!(@(Get-LocalGroupMember -SID $usersSid -ErrorAction Stop) | Where-Object { $_.SID -eq $otherSid })) { Add-LocalGroupMember -SID $usersSid -Member $userName -ErrorAction Stop }
  if (@(Get-LocalGroupMember -SID 'S-1-5-32-544' -ErrorAction Stop) | Where-Object { $_.SID -eq $otherSid }) { throw 'Identite fictive administrateur inattendue.' }
  $currentSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
  if ($currentSid -eq $otherSid) { throw 'Identites fictives identiques.' }
  $inherit = [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
  $propagation = [Security.AccessControl.PropagationFlags]::None
  $allow = [Security.AccessControl.AccessControlType]::Allow
  $systemSid = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  $adminSid = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
  $acl = [Security.AccessControl.DirectorySecurity]::new()
  $acl.SetAccessRuleProtection($true, $false)
  foreach ($sid in @($currentSid, $systemSid, $adminSid)) { $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', $inherit, $propagation, $allow)) }
  $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($usersSid, 'ReadAndExecute', $inherit, $propagation, $allow))
  Set-Acl -LiteralPath $root -AclObject $acl
  [IO.File]::WriteAllText((Join-Path $root 'marqueur.txt'), 'BOITIER-ACL-FICTIF-v1', [Text.UTF8Encoding]::new($false))
  [IO.File]::WriteAllText((Join-Path $root 'temoin-public.txt'), 'TEMOIN-FICTIF', [Text.UTF8Encoding]::new($false))
  $helper = Join-Path $root 'auxiliaire-fictif.ps1'
  Copy-Item -LiteralPath 'desktop/backup-prototype/windows/private-copy-helper.ps1' -Destination $helper -ErrorAction Stop
  $private = Join-Path $root 'copie-privee-fictive'
  New-Item -ItemType Directory -Path $private -ErrorAction Stop | Out-Null
  # Avant tout contenu fictif : bloquer l'heritage et appliquer l'ACL restreinte.
  $privateAcl = [Security.AccessControl.DirectorySecurity]::new()
  $privateAcl.SetAccessRuleProtection($true, $false)
  foreach ($sid in @($currentSid, $systemSid, $adminSid)) { $privateAcl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', $inherit, $propagation, $allow)) }
  Set-Acl -LiteralPath $private -AclObject $privateAcl
  if (!(Get-Acl -LiteralPath $private).AreAccessRulesProtected) { throw 'Heritage fictif actif.' }
  $credential = [Management.Automation.PSCredential]::new(".\$userName", $password)
  $powershell = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
  function Invoke-Helper([string]$mode, [bool]$other, [int]$expected) {
    $arguments = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', "`"$helper`"", '-Root', "`"$root`"", '-Mode', $mode)
    if ($other) { $script:process = Start-Process -FilePath $powershell -ArgumentList $arguments -Credential $credential -LoadUserProfile -PassThru }
    else { $script:process = Start-Process -FilePath $powershell -ArgumentList $arguments -PassThru }
    if (!$script:process.WaitForExit(60000)) { $script:process.Kill(); throw 'Auxiliaire fictif expire.' }
    $script:lastCode = $script:process.ExitCode
    if ($script:process.ExitCode -ne $expected) { throw "Code auxiliaire fictif inattendu : $($script:process.ExitCode)." }
    $script:process = $null
  }
  $phase = 'temoin de lecture de la seconde identite'
  Invoke-Helper 'lecture-permise' $true 0
  $phase = 'refus avant ecriture de la copie fictive'
  Invoke-Helper 'liste-refusee' $true 0
  $phase = 'interruption fictive laissant une copie'
  Invoke-Helper 'ecriture-interrompue' $false 73
  $file = Join-Path $private 'reglages-fictifs.txt'
  if ([IO.File]::ReadAllText($file) -cne 'CONTENU-STRICTEMENT-FICTIF-POUR-ESSAI') { throw 'Copie fictive absente.' }
  $phase = 'protection apres interruption'
  Invoke-Helper 'liste-refusee' $true 0
  Invoke-Helper 'lecture-refusee' $true 0
  if ([IO.File]::ReadAllText($file) -cne 'CONTENU-STRICTEMENT-FICTIF-POUR-ESSAI') { throw 'Copie fictive modifiee.' }
  Write-Output 'ACL fictive : autre identite non administratrice refusee avant et apres interruption simulee ; copie conservee.'
} catch {
  Write-Output "::error::Echec de la phase fictive : $phase"
  if ($null -ne $lastCode) { Write-Output "::error::Dernier code fictif : $lastCode" }
  throw 'Echec de protection de copie fictive.'
} finally {
  if ($null -ne $process) { $process.Refresh(); if (!$process.HasExited) { $process.Kill(); $process.WaitForExit(10000) | Out-Null } }
  $credential = $null; $password = $null
  if ($createdUser) { try { Remove-LocalUser -Name $userName -ErrorAction Stop } catch { $failure = $true; Write-Output '::error::Nettoyage identite fictive echoue.' } }
  if ($createdRoot) { try { Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction Stop } catch { $failure = $true; Write-Output '::error::Nettoyage dossier fictif echoue.' } }
  if ($failure) { throw 'Nettoyage fictif incomplet.' }
}
