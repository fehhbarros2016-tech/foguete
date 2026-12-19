$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$B = 'HKLM:\SOFTWARE\Foguete\Backup'

function BKey($id) { $k = "$B\$id"; if (-not (Test-Path $k)) { New-Item $k -Force | Out-Null }; $k }
function HasBk($id, $n) { $k = "$B\$id"; (Test-Path $k) -and ($null -ne (Get-ItemProperty $k -Name $n -EA 0)) }
function PutBk($id, $n, $v) { if (-not (HasBk $id $n)) { New-ItemProperty (BKey $id) -Name $n -Value $v -PropertyType String -Force | Out-Null } }

function SaveVal($id, $n, $v) { PutBk $id "val|$n" "$v" }
function LoadVal($id, $n) { $k = "$B\$id"; if (Test-Path $k) { (Get-ItemProperty $k -Name "val|$n" -EA 0)."val|$n" } }

function SetReg($id, $path, $name, $val, $type = 'DWord') {
  if (-not (Test-Path $path)) { New-Item $path -Force | Out-Null }
  $cur = Get-ItemProperty $path -Name $name -EA 0
  if ($null -eq $cur) { PutBk $id "reg|$path|$name" 'absent' }
  else { $t = (Get-Item $path).GetValueKind($name); PutBk $id "reg|$path|$name" ("$t|" + $cur.$name) }
  New-ItemProperty $path -Name $name -Value $val -PropertyType $type -Force | Out-Null
}

function SetSvc($id, $name, $mode) {
  $s = Get-Service $name -EA 0; if (-not $s) { return }
  PutBk $id "svc|$name" ([string]$s.StartType)
  if ($mode -eq 'Disabled') { Stop-Service $name -Force -EA 0 }
  Set-Service $name -StartupType $mode -EA 0
}

function SetPow($id, $sub, $setting, $val) {
  $q = powercfg /qh scheme_current $sub $setting | Out-String
  $m = [regex]::Matches($q, '0x[0-9a-fA-F]{8}')
  if ($m.Count -ge 2) { PutBk $id "pow|$sub|$setting" ($m[$m.Count - 2].Value + '|' + $m[$m.Count - 1].Value) }
  powercfg -setacvalueindex scheme_current $sub $setting $val | Out-Null
  powercfg -setdcvalueindex scheme_current $sub $setting $val | Out-Null
  powercfg -setactive scheme_current | Out-Null
}

function RestoreAll($id) {
  $k = "$B\$id"; if (-not (Test-Path $k)) { return }
  $item = Get-Item $k
  foreach ($n in $item.GetValueNames()) {
    $v = $item.GetValue($n); $p = $n -split '\|'
    try {
      switch ($p[0]) {
        'reg' {
          $path = $p[1]; $name = $p[2]
          if ($v -eq 'absent') { Remove-ItemProperty $path -Name $name -EA 0 }
          else { $i = $v.IndexOf('|'); $t = $v.Substring(0, $i); $d = $v.Substring($i + 1)
                 if ($t -eq 'DWord' -or $t -eq 'QWord') { $d = [long]$d }
                 New-ItemProperty $path -Name $name -Value $d -PropertyType $t -Force | Out-Null }
        }
        'svc' { Set-Service $p[1] -StartupType $v -EA 0; if ($v -ne 'Disabled' -and $v -ne 'Manual') { Start-Service $p[1] -EA 0 } }
        'pow' { $ac, $dc = $v -split '\|'
                powercfg -setacvalueindex scheme_current $p[1] $p[2] ([Convert]::ToInt32($ac, 16)) | Out-Null
                powercfg -setdcvalueindex scheme_current $p[1] $p[2] ([Convert]::ToInt32($dc, 16)) | Out-Null
                powercfg -setactive scheme_current | Out-Null }
      }
    } catch { Write-Warning "$n : $_" }
  }
  Remove-Item $k -Recurse -Force -EA 0
}
