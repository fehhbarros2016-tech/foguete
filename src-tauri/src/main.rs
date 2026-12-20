#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod hw;
mod util;

use hw::Hw;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State as TState, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use util::{ps, Curve, State};

const SUPA_URL: &str = "https://trkpwkpcvryivuhldubd.supabase.co";
const SUPA_KEY: &str = "sb_publishable_pXYsEcuSGBxg0Zk8DI6fWA_j0PR2lAz";
const TWEAKS: &str = include_str!("../../ui/tweaks.json");

struct App {
    hw: Hw,
    st: Mutex<State>,
    info: Mutex<Option<Value>>,
}

fn tweak(id: &str) -> Option<Value> {
    let all: Value = serde_json::from_str(TWEAKS).ok()?;
    all["items"].as_array()?.iter().find(|t| t["id"] == id).cloned()
}

/* ---------------- info estática ---------------- */
const INFO_PS: &str = r#"
$ErrorActionPreference='SilentlyContinue'
$E=[ordered]@{}
function F($n,$sb){ try { & $sb } catch { $E[$n] = "$($_.Exception.Message)"; $null } }
function CIM($c){ Get-CimInstance $c -ErrorAction Stop }
function REG($p,$n){ (Get-ItemProperty $p -Name $n -EA 0).$n }
$wmi = $true; try { $null = Get-CimInstance Win32_OperatingSystem -ErrorAction Stop } catch { $wmi = $false; $E['wmi'] = "$($_.Exception.Message)" }

# --- Windows (registro, não depende do WMI)
$nt='HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$prod="$(REG $nt ProductName)"; $build=[int]"$(REG $nt CurrentBuild)"
if($build -ge 22000){ $prod=$prod -replace 'Windows 10','Windows 11' }
$osName=("$prod $(REG $nt DisplayVersion)").Trim()

# --- Processador (registro)
$cp='HKLM:\HARDWARE\DESCRIPTION\System\CentralProcessor\0'
$cpuName="$(REG $cp ProcessorNameString)".Trim(); $cpuMhz=[int]"$(REG $cp '~MHz')"; $cpuVen="$(REG $cp VendorIdentifier)"
$cores=$null; if($wmi){ $c = F 'cpu' { CIM Win32_Processor | Select -First 1 }; if($c){ $cores="$($c.NumberOfCores) núcleos / $($c.NumberOfLogicalProcessors) threads"; if(-not $cpuName){$cpuName="$($c.Name)".Trim()} } }

# --- Placa-mãe e BIOS (registro)
$bp='HKLM:\HARDWARE\DESCRIPTION\System\BIOS'
$mbName=("$(REG $bp BaseBoardManufacturer) $(REG $bp BaseBoardProduct)").Replace('ASUSTeK COMPUTER INC.','ASUS').Replace('Micro-Star International Co., Ltd.','MSI').Replace('Gigabyte Technology Co., Ltd.','Gigabyte').Trim()
$biosV="$(REG $bp BIOSVersion)"

# --- Placa de vídeo (classe de vídeo no registro)
$gl=@(); Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}' -EA 0 | ? { $_.PSChildName -match '^\d{4}$' } | % {
  $p=Get-ItemProperty $_.PSPath -EA 0; $n="$($p.DriverDesc)"
  if($n -and $n -notmatch 'Basic|Remote|Virtual|Parsec|Meta|Indirect'){ $gl += [pscustomobject]@{Name=$n; Ver="$($p.DriverVersion)"} } }
$gpu=$gl | Sort-Object @{e={ if($_.Name -match 'NVIDIA|GeForce|RTX|GTX'){0}elseif($_.Name -match 'AMD|Radeon'){1}else{2} }} | Select -First 1
$gn="$($gpu.Name)"
$gv=if($gn -match 'NVIDIA|GeForce'){'nvidia'}elseif($gn -match 'AMD|Radeon'){'amd'}elseif($gn -match 'Intel'){'intel'}else{'outro'}
$drv="$($gpu.Ver)"; if($gv -eq 'nvidia' -and (Get-Command nvidia-smi -EA 0)){ $d=F 'nvsmi' { "$(nvidia-smi --query-gpu=driver_version --format=csv,noheader 2>$null)".Trim() }; if($d){$drv="NVIDIA $d"} }

# --- RAM: tabela SMBIOS crua (tipo 17), não depende do WMI
$sticks=0; $spd=0; $max=0; $ramMb=0
try {
  $raw=(Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Services\mssmbios\Data' -Name SMBiosData -EA Stop).SMBiosData
  $i=8
  while($i -lt $raw.Length - 4){
    $t=$raw[$i]; $len=$raw[$i+1]; if($len -lt 4){break}
    if($t -eq 17 -and $len -ge 0x17){
      $size=[BitConverter]::ToUInt16($raw,$i+0x0C)
      if($size -ne 0 -and $size -ne 0xFFFF){
        $mbv = if($size -eq 0x7FFF -and $len -ge 0x20){ [BitConverter]::ToUInt32($raw,$i+0x1C) } elseif($size -band 0x8000){ ($size -band 0x7FFF)/1024 } else { $size }
        $ramMb += $mbv; $sticks++
        $s1=[BitConverter]::ToUInt16($raw,$i+0x15); if($s1 -gt $max){$max=$s1}
        if($len -ge 0x22){ $s2=[BitConverter]::ToUInt16($raw,$i+0x20); if($s2 -gt $spd){$spd=$s2} }
      }
    }
    if($t -eq 127){break}
    $j=$i+$len; while($j -lt $raw.Length-1 -and -not ($raw[$j] -eq 0 -and $raw[$j+1] -eq 0)){$j++}; $i=$j+2
  }
} catch { $E['smbios'] = "$($_.Exception.Message)" }
if(-not $spd){$spd=$max}

# --- Discos e rede (Storage/NetAdapter, também fora do Win32 WMI clássico)
$disks = F 'disks' { @(Get-PhysicalDisk | ? { $_.Size -gt 1GB } | % { $t="$($_.MediaType)"; if(($t -eq 'Unspecified' -or -not $t) -and "$($_.BusType)" -eq 'NVMe'){$t='SSD'}; if($t -eq 'Unspecified'){$t='Disco'}; [ordered]@{name="$($_.FriendlyName)".Trim(); type=$t; bus="$($_.BusType)"; gb=[math]::Round($_.Size/1GB)} }) }
$nics = F 'nics' { @(Get-NetAdapter -Physical) }
$up = $nics | ? Status -eq 'Up' | Sort-Object ifIndex | Select -First 1
$isWifi={ param($n) "$($n.PhysicalMediaType)" -match '802\.11' -or "$($n.InterfaceDescription)" -match 'Wi-?Fi|Wireless|WLAN|802\.11' }
$drive = Get-PSDrive ("$env:SystemDrive".TrimEnd(':'))

[ordered]@{
 pcName="$env:COMPUTERNAME"; os=$osName; build=$build
 cpu=$cpuName; cpuVendor=$(if($cpuVen -match 'AMD'){'amd'}else{'intel'}); cores=$cores; cpuMax=$cpuMhz
 gpu=$gn; gpuVendor=$gv; gpus=@($gl | % Name); drv=$drv
 mb=$mbName; bios=$biosV
 ramGb=$(if($ramMb){[math]::Round($ramMb/1024)}else{$null}); ramSpd=$(if($spd){$spd}else{$null}); ramMax=$(if($max){$max}else{$null}); ramSticks=$sticks
 disks=$disks
 net=$(if($up){"$($up.InterfaceDescription) · $($up.LinkSpeed)"}else{'sem conexão'})
 netType=$(if(-not $up){'none'}elseif(& $isWifi $up){'wifi'}else{'ethernet'})
 hasWifi=[bool]($nics | ? { & $isWifi $_ })
 laptop=$(if($wmi){[bool](F 'bat' { CIM Win32_Battery })}else{$false})
 touch=[bool](F 'touch' { Get-PnpDevice -PresentOnly -EA Stop | ? { "$($_.FriendlyName)" -match 'touch screen|tela sensível ao toque|HID-compliant pen|caneta' } })
 sysFree=[math]::Round($drive.Free/1GB,1); sysUsed=[math]::Round($drive.Used/1GB,1)
 wmiOk=$wmi
 errors=$E
} | ConvertTo-Json -Compress -Depth 4
"#;

#[tauri::command]
async fn get_info(app: TState<'_, App>, fresh: Option<bool>) -> Result<Value, String> {
    if !fresh.unwrap_or(false) {
        if let Some(v) = app.info.lock().unwrap().clone() {
            return Ok(v);
        }
    }
    let out = tauri::async_runtime::spawn_blocking(|| ps(INFO_PS)).await.map_err(|e| e.to_string())??;
    let mut v: Value = serde_json::from_str(&out).map_err(|e| format!("info: {e}"))?;
    {
        use sysinfo::System;
        let mut sys = System::new();
        sys.refresh_cpu_all();
        sys.refresh_memory();
        let empty = |k: &str, v: &Value| v[k].is_null() || v[k].as_str() == Some("") || v[k].as_i64() == Some(0);
        if empty("cpu", &v) {
            if let Some(c) = sys.cpus().first() { v["cpu"] = json!(c.brand().trim()); }
        }
        if empty("cores", &v) {
            let phys = sys.physical_core_count().unwrap_or(0);
            v["cores"] = json!(format!("{} núcleos / {} threads", phys, sys.cpus().len()));
        }
        if empty("ramGb", &v) {
            v["ramGb"] = json!((sys.total_memory() as f64 / 1_073_741_824.0).round());
        }
        if empty("gpu", &v) {
            let gname = app.hw.lock().unwrap().live.gpu_name.clone();
            if !gname.is_empty() {
                v["gpuVendor"] = json!(if gname.contains("NVIDIA") { "nvidia" } else if gname.contains("AMD") || gname.contains("Radeon") { "amd" } else { "outro" });
                v["gpu"] = json!(gname);
            }
        }
    }
    *app.info.lock().unwrap() = Some(v.clone());
    Ok(v)
}

#[tauri::command]
fn live(app: TState<'_, App>) -> hw::Live {
    app.hw.lock().unwrap().live.clone()
}

#[tauri::command]
fn set_active(app: TState<'_, App>, main: bool) {
    app.hw.lock().unwrap().main_active = main;
}

/* ---------------- otimizações ---------------- */
#[tauri::command]
fn tweaks_state(app: TState<'_, App>) -> Value {
    let st = app.st.lock().unwrap();
    json!({ "active": st.active, "sensors_off": st.sensors_off })
}

fn restore_ps(desc: &str, secs: u32) -> String {
    format!(r#"New-Item 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\SystemRestore' -Force -EA 0 | Out-Null
New-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\SystemRestore' -Name SystemRestorePointCreationFrequency -Value 0 -PropertyType DWord -Force -EA 0 | Out-Null
if(-not (Get-Command Checkpoint-Computer -EA 0)){{ 'sem ponto de restauração neste Windows'; return }}
Enable-ComputerRestore -Drive "$env:SystemDrive\" -EA 0
Start-Service VSS -EA 0
$j = Start-Job {{ Checkpoint-Computer -Description '{desc}' -RestorePointType MODIFY_SETTINGS -EA Stop; 'ok' }}
if(Wait-Job $j -Timeout {secs}){{ try {{ Receive-Job $j -EA Stop }} catch {{ 'falhou: ' + $_.Exception.Message }} }} else {{ Stop-Job $j -EA 0; 'demorou demais (pulado)' }}
Remove-Job $j -Force -EA 0"#)
}

fn today() -> String {
    format!("{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() / 86400).unwrap_or(0))
}

/// Ponto de restauração antes de aplicar (uma vez por dia, no máximo 90 s).
#[tauri::command]
async fn restore_point_now(app: TState<'_, App>) -> Result<String, String> {
    if app.st.lock().unwrap().restore_day == today() {
        return Ok("já criado hoje".into());
    }
    let out = tauri::async_runtime::spawn_blocking(|| ps(&restore_ps("Foguete - antes de otimizar", 90))).await.map_err(|e| e.to_string())??;
    util::log(&format!("ponto de restauração: {out}"));
    if out.trim() == "ok" {
        let mut st = app.st.lock().unwrap();
        st.restore_day = today();
        st.save();
    }
    Ok(out)
}

#[tauri::command]
async fn apply_tweak(handle: AppHandle, id: String, on: bool) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let app = handle.state::<App>();
        let t = tweak(&id).ok_or("otimização desconhecida")?;
        let kind = t["kind"].as_str().unwrap_or("toggle");
        let script = if on { t["apply"].as_str() } else { t["revert"].as_str() }.unwrap_or("");
        let out = if script.is_empty() { String::new() } else { ps(script)? };
        // efeitos que o próprio app mantém vivos
        match id.as_str() {
            "timer" => util::set_timer(on),
            "standby" => app.hw.lock().unwrap().standby_on = on,
            _ => {}
        }
        if kind == "toggle" {
            let mut st = app.st.lock().unwrap();
            st.active.retain(|a| a != &id);
            if on {
                st.active.push(id.clone());
            }
            st.save();
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn run_check(kind: String) -> Result<Value, String> {
    let script = match kind.as_str() {
        "ram" => r#"$m=Get-CimInstance Win32_PhysicalMemory; @{cur=($m|Select -First 1).ConfiguredClockSpeed; max=($m|Select -First 1).Speed; sticks=@($m).Count; part=($m|Select -First 1).PartNumber.Trim()} | ConvertTo-Json -Compress"#,
        "rebar" => r#"if(-not (Get-Command nvidia-smi -EA 0)){ throw 'nvidia-smi não encontrado (driver NVIDIA instalado?)' }; $q=nvidia-smi -q -d MEMORY | Out-String; $b=[regex]::Match($q,'BAR1 Memory Usage\s+Total\s+:\s+(\d+)'); $f=[regex]::Match($q,'FB Memory Usage\s+Total\s+:\s+(\d+)'); @{bar=[int]$b.Groups[1].Value; vram=[int]$f.Groups[1].Value} | ConvertTo-Json -Compress"#,
        "ssd" => r#"$d=Get-PSDrive ($env:SystemDrive.TrimEnd(':')); $top=Get-ChildItem "$env:SystemDrive\" -Directory -Force -EA 0 | % { @{n=$_.Name; gb=[math]::Round(((Get-ChildItem $_.FullName -Recurse -Force -File -EA 0 | Measure Length -Sum).Sum)/1GB,1)} } | Sort {$_.gb} -Desc | Select -First 6; @{free=[math]::Round($d.Free/1GB,1); used=[math]::Round($d.Used/1GB,1); top=@($top)} | ConvertTo-Json -Compress -Depth 3"#,
        _ => return Err("verificação desconhecida".into()),
    };
    let out = tauri::async_runtime::spawn_blocking(move || ps(script)).await.map_err(|e| e.to_string())??;
    serde_json::from_str(&out).map_err(|e| e.to_string())
}

/* ---------------- processos e inicialização ---------------- */
#[tauri::command]
async fn processes() -> Vec<Value> {
    tauri::async_runtime::spawn_blocking(|| {
        use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
        let mut sys = System::new();
        let kind = ProcessRefreshKind::new().with_cpu().with_memory();
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, kind);
        std::thread::sleep(std::time::Duration::from_millis(400));
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, kind);
        let cores = sys.cpus().len().max(1) as f32;
        let mut agg: HashMap<String, (u64, f32, u32)> = HashMap::new();
        for p in sys.processes().values() {
            let e = agg.entry(p.name().to_string_lossy().to_string()).or_default();
            e.0 += p.memory();
            e.1 += p.cpu_usage() / cores;
            e.2 += 1;
        }
        let mut v: Vec<_> = agg.into_iter().collect();
        v.sort_by(|a, b| b.1 .0.cmp(&a.1 .0));
        v.into_iter().take(25).map(|(n, (m, c, k))| json!({"name": n, "mb": m / 1_048_576, "cpu": (c * 10.0).round() / 10.0, "n": k})).collect()
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
async fn kill_process(name: String) -> Result<String, String> {
    if name.contains(['"', '\'', ';', '|', '&']) {
        return Err("nome inválido".into());
    }
    let n = name.trim_end_matches(".exe").to_string();
    tauri::async_runtime::spawn_blocking(move || ps(&format!("Stop-Process -Name '{n}' -Force; 'ok'"))).await.map_err(|e| e.to_string())?
}

const STARTUP_PS: &str = r#"
$ErrorActionPreference='SilentlyContinue'
function St($root,$sub,$n){ $k="$root\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\$sub"; $b=(Get-ItemProperty $k -Name $n -EA 0).$n; if($b){ $b[0] % 2 -eq 0 } else { $true } }
$r=@()
foreach($x in @(@('HKCU:','Run'),@('HKLM:','Run'),@('HKLM:','Run32'))){
  $k = if($x[1] -eq 'Run32'){"$($x[0])\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run"}else{"$($x[0])\Software\Microsoft\Windows\CurrentVersion\Run"}
  $p=Get-ItemProperty $k -EA 0; if(-not $p){continue}
  foreach($n in $p.PSObject.Properties.Name | ? {$_ -notlike 'PS*'}){ $r+=@{name=$n; cmd=[string]$p.$n; root=$x[0]; sub=$x[1]; on=(St $x[0] $x[1] $n)} }
}
foreach($f in @(@("$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup",'HKCU:'),@("$env:ProgramData\Microsoft\Windows\Start Menu\Programs\StartUp",'HKLM:'))){
  Get-ChildItem $f[0] -File -EA 0 | ? Name -ne 'desktop.ini' | % { $r+=@{name=$_.Name; cmd=$_.FullName; root=$f[1]; sub='StartupFolder'; on=(St $f[1] 'StartupFolder' $_.Name)} }
}
ConvertTo-Json @($r) -Compress
"#;

#[tauri::command]
async fn startup_list() -> Result<Value, String> {
    let out = tauri::async_runtime::spawn_blocking(|| ps(STARTUP_PS)).await.map_err(|e| e.to_string())??;
    serde_json::from_str(if out.is_empty() { "[]" } else { &out }).map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_startup(name: String, root: String, sub: String, on: bool) -> Result<String, String> {
    if !["HKCU:", "HKLM:"].contains(&root.as_str()) || !["Run", "Run32", "StartupFolder"].contains(&sub.as_str()) {
        return Err("local inválido".into());
    }
    let n = name.replace('\'', "''");
    let b = if on { 2 } else { 3 };
    let script = format!(
        "$k='{root}\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\{sub}'; if(-not(Test-Path $k)){{New-Item $k -Force|Out-Null}}; $v=[byte[]](@({b})+@(0)*11); New-ItemProperty $k -Name '{n}' -Value $v -PropertyType Binary -Force | Out-Null; 'ok'"
    );
    tauri::async_runtime::spawn_blocking(move || ps(&script)).await.map_err(|e| e.to_string())?
}

/* ---------------- fans ---------------- */
#[tauri::command]
fn get_curves(app: TState<'_, App>) -> HashMap<String, Curve> {
    app.st.lock().unwrap().curves.clone()
}

#[tauri::command]
fn set_curves(app: TState<'_, App>, curves: HashMap<String, Curve>) {
    hw::set_curves(&app.hw, curves.clone());
    let mut st = app.st.lock().unwrap();
    st.curves = curves;
    st.save();
}

#[tauri::command]
fn set_sensors(app: TState<'_, App>, off: bool) {
    let mut st = app.st.lock().unwrap();
    st.sensors_off = off;
    st.save();
}

/* ---------------- overlay ---------------- */
fn overlay_toggle(handle: &AppHandle, on: Option<bool>) -> bool {
    let app = handle.state::<App>();
    let on = on.unwrap_or(!app.hw.lock().unwrap().overlay);
    app.hw.lock().unwrap().overlay = on;
    if on {
        if handle.get_webview_window("overlay").is_none() {
            // posição salva (canto superior esquerdo por padrão)
            match WebviewWindowBuilder::new(handle, "overlay", WebviewUrl::App("overlay.html".into()))
                .title("Foguete Overlay")
                .transparent(true)
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .shadow(false)
                .focused(false)
                .inner_size(190.0, 280.0)
                .position(14.0, 14.0)
                .build()
            {
                Ok(w) => {
                    util::log("overlay aberto");
                    if let Err(e) = w.set_ignore_cursor_events(true) { util::log(&format!("overlay ignore_cursor: {e}")); }
                }
                Err(e) => {
                    util::log(&format!("overlay falhou: {e}"));
                    app.hw.lock().unwrap().live.fps_err = Some(format!("overlay não abriu: {e}"));
                }
            }
        } else if let Some(w) = handle.get_webview_window("overlay") {
            let _ = w.show();
        }
    } else if let Some(w) = handle.get_webview_window("overlay") {
        let _ = w.close();
    }
    on
}

#[tauri::command]
async fn set_overlay(handle: AppHandle, on: bool) -> bool {
    overlay_toggle(&handle, Some(on))
}

#[tauri::command]
async fn overlay_edit(handle: AppHandle, on: bool) {
    if let Some(w) = handle.get_webview_window("overlay") {
        let _ = w.set_ignore_cursor_events(!on);
        if on {
            let _ = w.set_focus();
        }
    }
}

/* ---------------- comparador de jogos ---------------- */
fn slug(s: &str) -> String {
    let s: String = s.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { '-' }).collect();
    s.split('-').filter(|x| !x.is_empty()).collect::<Vec<_>>().join("-")
}

#[tauri::command]
fn load_tests() -> Value {
    let mut m = serde_json::Map::new();
    if let Ok(rd) = std::fs::read_dir(util::tests_dir()) {
        for e in rd.flatten() {
            if e.path().extension().is_some_and(|x| x == "json") {
                if let Ok(v) = std::fs::read_to_string(e.path()).map(|s| serde_json::from_str::<Value>(&s)) {
                    if let Ok(v) = v {
                        m.insert(e.path().file_stem().unwrap().to_string_lossy().to_string(), v);
                    }
                }
            }
        }
    }
    Value::Object(m)
}

#[tauri::command]
fn save_game(game: Value) -> Result<String, String> {
    let name = game["name"].as_str().ok_or("sem nome")?;
    let key = slug(name);
    if key.is_empty() {
        return Err("nome inválido".into());
    }
    let p = util::tests_dir().join(format!("{key}.json"));
    std::fs::write(&p, serde_json::to_string_pretty(&game).unwrap()).map_err(|e| e.to_string())?;
    Ok(key)
}

#[tauri::command]
fn delete_game(key: String) -> Result<(), String> {
    let p = util::tests_dir().join(format!("{}.json", slug(&key)));
    std::fs::remove_file(p).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_tests_folder() {
    let _ = util::hidden(std::process::Command::new("explorer.exe").arg(util::tests_dir())).spawn();
}

/* ---------------- atualização (Supabase) ---------------- */
#[tauri::command]
async fn check_update() -> Result<Value, String> {
    let script = format!(
        "$h=@{{apikey='{SUPA_KEY}'}}; $r=Invoke-RestMethod -Uri '{SUPA_URL}/rest/v1/foguete_releases?select=version,notes,url,size_mb,created_at&order=created_at.desc&limit=1' -Headers $h -TimeoutSec 8; $r | ConvertTo-Json -Compress"
    );
    let out = tauri::async_runtime::spawn_blocking(move || ps(&script)).await.map_err(|e| e.to_string())??;
    let v: Value = serde_json::from_str(&out).map_err(|e| e.to_string())?;
    Ok(json!({ "current": env!("CARGO_PKG_VERSION"), "latest": v }))
}

#[tauri::command]
async fn install_update(handle: AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("https://github.com/fehhbarros2016-tech/foguete/releases/download/") {
        return Err("link de atualização não confiável".into());
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe = exe.to_string_lossy().replace('\'', "''");
    let dl = format!("$f=\"$env:TEMP\\Foguete-setup.exe\"; Invoke-WebRequest -Uri '{url}' -OutFile $f -UseBasicParsing; if((Get-Item $f).Length -lt 1MB){{throw 'download incompleto'}}; 'ok'");
    tauri::async_runtime::spawn_blocking(move || ps(&dl)).await.map_err(|e| e.to_string())??;
    // instala em silêncio depois que o app fechar e reabre
    let after = format!("Start-Sleep 2; Start-Process \"$env:TEMP\\Foguete-setup.exe\" -ArgumentList '/S' -Wait; Start-Process '{exe}'");
    let utf16: Vec<u8> = after.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    let _ = util::hidden(std::process::Command::new("powershell.exe").args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &b64(&utf16)])).spawn();
    let app = handle.state::<App>();
    hw::shutdown(&app.hw);
    handle.exit(0);
    Ok(())
}

fn b64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for (i, sh) in [18, 12, 6, 0].iter().enumerate() {
            out.push(if i <= c.len() { T[(n >> sh) as usize & 63] as char } else { '=' });
        }
    }
    out
}

/// Primeira leitura: ponto de restauração inicial (sem limite de 24 h) e registro do estado.
#[tauri::command]
async fn baseline(app: TState<'_, App>) -> Result<String, String> {
    let active = app.st.lock().unwrap().active.clone();
    let out = tauri::async_runtime::spawn_blocking(|| ps(&restore_ps("Foguete - como era antes", 90))).await.map_err(|e| e.to_string())??;
    let info = json!({ "date": std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0), "restore_point": out, "active_before": active });
    let _ = std::fs::write(util::data_dir().join("baseline.json"), serde_json::to_string_pretty(&info).unwrap());
    Ok(out)
}

fn hash_encode(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~ ".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Janelinha de alerta por cima de tudo (inclusive do jogo em janela/sem borda).
#[tauri::command]
async fn alert_popup(handle: AppHandle, title: String, text: String) {
    if let Some(w) = handle.get_webview_window("alert") {
        let _ = w.close();
    }
    let (mut x, y) = (1500.0, 20.0);
    if let Ok(Some(m)) = handle.primary_monitor() {
        let sc = m.scale_factor();
        x = m.size().width as f64 / sc - 370.0;
    }
    let url = format!("alert.html#{}", hash_encode(&format!("{title}\n{text}")));
    let r = WebviewWindowBuilder::new(&handle, "alert", WebviewUrl::App(url.into()))
        .title("Foguete alerta")
        .transparent(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        .inner_size(360.0, 90.0)
        .position(x, y)
        .build();
    if let Err(e) = r { util::log(&format!("alerta falhou: {e}")); }
}

#[tauri::command]
fn set_tray_close(app: TState<'_, App>, on: bool) {
    let mut st = app.st.lock().unwrap();
    st.tray_off = !on;
    st.save();
}

#[tauri::command]
fn export_profile(data: String) -> Result<String, String> {
    let d = util::tests_dir().parent().map(|p| p.to_path_buf()).unwrap_or_else(util::data_dir);
    let p = d.join("configuracao-foguete.json");
    std::fs::write(&p, data).map_err(|e| e.to_string())?;
    let _ = util::hidden(std::process::Command::new("explorer.exe").arg(format!("/select,{}", p.display()))).spawn();
    Ok(p.display().to_string())
}

/* ---------------- v0.3: por jogo, FPS, agendador, programas, ping ---------------- */
fn psq(s: &str) -> String { s.replace('\'', "''") }
fn safe_path(p: &str) -> Result<(), String> {
    let ok = p.len() > 4 && p.to_ascii_lowercase().ends_with(".exe") && !p.contains(['"', '\n', '\r', '`', '$']) && (p.chars().nth(1) == Some(':'));
    if ok { Ok(()) } else { Err("caminho de programa inválido".into()) }
}

#[tauri::command]
async fn running_apps() -> Result<Value, String> {
    let out = tauri::async_runtime::spawn_blocking(|| ps(r#"$ErrorActionPreference='SilentlyContinue'
$r = Get-Process | ? { $_.MainWindowHandle -ne 0 -and $_.Path } | Sort-Object WorkingSet64 -Desc | Select -First 30 | % { @{name=$_.ProcessName; path=$_.Path; title=$_.MainWindowTitle; mb=[math]::Round($_.WorkingSet64/1MB)} }
ConvertTo-Json @($r) -Compress"#)).await.map_err(|e| e.to_string())??;
    serde_json::from_str(if out.is_empty() { "[]" } else { &out }).map_err(|e| e.to_string())
}

#[tauri::command]
async fn game_tweak(path: String, kind: String, on: bool) -> Result<String, String> {
    safe_path(&path)?;
    let p = psq(&path);
    let exe = psq(std::path::Path::new(&path).file_name().map(|f| f.to_string_lossy().to_string()).unwrap_or_default().as_str());
    let script = match (kind.as_str(), on) {
        ("prio", true) => format!("$k='HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\{exe}\\PerfOptions'; New-Item $k -Force | Out-Null; New-ItemProperty $k -Name CpuPriorityClass -Value 3 -PropertyType DWord -Force | Out-Null; New-ItemProperty $k -Name IoPriority -Value 3 -PropertyType DWord -Force | Out-Null; 'ok'"),
        ("prio", false) => format!("Remove-Item 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\{exe}\\PerfOptions' -Recurse -Force -EA 0; 'ok'"),
        ("fso", true) => format!("$k='HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers'; New-Item $k -Force -EA 0 | Out-Null; New-ItemProperty $k -Name '{p}' -Value '~ DISABLEDXMAXIMIZEDWINDOWEDMODE' -PropertyType String -Force | Out-Null; 'ok'"),
        ("fso", false) => format!("Remove-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers' -Name '{p}' -EA 0; 'ok'"),
        ("gpu", true) => format!("$k='HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences'; New-Item $k -Force -EA 0 | Out-Null; New-ItemProperty $k -Name '{p}' -Value 'GpuPreference=2;' -PropertyType String -Force | Out-Null; 'ok'"),
        ("gpu", false) => format!("Remove-ItemProperty 'HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences' -Name '{p}' -EA 0; 'ok'"),
        _ => return Err("ajuste desconhecido".into()),
    };
    tauri::async_runtime::spawn_blocking(move || ps(&script)).await.map_err(|e| e.to_string())?
}

/// Limitador de FPS do driver NVIDIA (Frame Rate Limiter V3, perfil global). 0 = desligado.
#[tauri::command]
async fn fps_limit(handle: AppHandle, fps: u32) -> Result<String, String> {
    if fps != 0 && !(20..=500).contains(&fps) {
        return Err("valor fora do limite (20 a 500)".into());
    }
    let npi = handle.path().resource_dir().map_err(|e| e.to_string())?.join("bin").join("npi").join("nvidiaProfileInspector.exe");
    if !npi.exists() {
        return Err("NVIDIA Profile Inspector não veio na instalação".into());
    }
    let dir = util::data_dir();
    let nip = dir.join("fps-limit.nip");
    let xml = format!("<?xml version=\"1.0\" encoding=\"utf-16\"?>\r\n<ArrayOfProfile>\r\n  <Profile>\r\n    <ProfileName>Base Profile</ProfileName>\r\n    <Executeables />\r\n    <Settings>\r\n      <ProfileSetting>\r\n        <SettingNameInfo>Frame Rate Limiter V3</SettingNameInfo>\r\n        <SettingID>277041154</SettingID>\r\n        <SettingValue>{fps}</SettingValue>\r\n        <ValueType>Dword</ValueType>\r\n      </ProfileSetting>\r\n    </Settings>\r\n  </Profile>\r\n</ArrayOfProfile>\r\n");
    let utf16: Vec<u8> = [0xFFu8, 0xFE].into_iter().chain(xml.encode_utf16().flat_map(|u| u.to_le_bytes())).collect();
    std::fs::write(&nip, utf16).map_err(|e| e.to_string())?;
    let (npi, nip) = (psq(&npi.to_string_lossy()), psq(&nip.to_string_lossy()));
    let bk = psq(&dir.join("npi-backup").to_string_lossy());
    let script = format!("$d='{bk}'; if(-not (Test-Path $d)){{ New-Item $d -ItemType Directory -Force | Out-Null; Push-Location (Split-Path '{npi}'); Start-Process '{npi}' -ArgumentList '-exportCustomized' -Wait -WindowStyle Hidden; Get-ChildItem (Split-Path '{npi}') -Filter '*.nip' | Move-Item -Destination $d -Force -EA 0; Pop-Location }}; Start-Process '{npi}' -ArgumentList '-silentImport',('\"'+'{nip}'+'\"') -Wait -WindowStyle Hidden; 'ok'");
    tauri::async_runtime::spawn_blocking(move || ps(&script)).await.map_err(|e| e.to_string())?
}

/* agendador: só tarefas de manutenção conhecidas do catálogo */
const SCHED_IDS: &[&str] = &["clean", "trim", "defrag", "shader"];

#[tauri::command]
async fn schedule_list() -> Result<Value, String> {
    let out = tauri::async_runtime::spawn_blocking(|| ps(r#"$ErrorActionPreference='SilentlyContinue'
$r = Get-ScheduledTask -TaskPath '\Foguete\' | % { $t=$_.Triggers[0]; @{id=$_.TaskName; freq=$(if($t.DaysInterval){'daily'}elseif($t.WeeksInterval){'weekly'}else{'?'}); hour=([datetime]$t.StartBoundary).Hour; last=[string](Get-ScheduledTaskInfo $_).LastRunTime} }
ConvertTo-Json @($r) -Compress"#)).await.map_err(|e| e.to_string())??;
    serde_json::from_str(if out.is_empty() { "[]" } else { &out }).map_err(|e| e.to_string())
}

#[tauri::command]
async fn schedule_set(id: String, freq: String, hour: u32) -> Result<String, String> {
    if !SCHED_IDS.contains(&id.as_str()) || hour > 23 || !["off", "daily", "weekly"].contains(&freq.as_str()) {
        return Err("agendamento inválido".into());
    }
    if freq == "off" {
        let s = format!("Unregister-ScheduledTask -TaskPath '\\Foguete\\' -TaskName '{id}' -Confirm:$false -EA 0; 'ok'");
        return tauri::async_runtime::spawn_blocking(move || ps(&s)).await.map_err(|e| e.to_string())?;
    }
    let body = tweak(&id).and_then(|t| t["apply"].as_str().map(String::from)).ok_or("tarefa sem script")?;
    let dir = std::path::PathBuf::from(std::env::var("ProgramData").unwrap_or("C:\\ProgramData".into())).join("Foguete").join("tarefas");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(format!("{id}.ps1"));
    let mut content = vec![0xEFu8, 0xBB, 0xBF];
    content.extend(format!("{}\n{}\n", util::PRELUDE, body).into_bytes());
    std::fs::write(&file, content).map_err(|e| e.to_string())?;
    let f = psq(&file.to_string_lossy());
    let trig = if freq == "daily" { format!("New-ScheduledTaskTrigger -Daily -At '{hour}:00'") } else { format!("New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At '{hour}:00'") };
    let s = format!("$a=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File \"{f}\"'; $t={trig}; $p=New-ScheduledTaskPrincipal -UserId $env:USERNAME -RunLevel Highest -LogonType Interactive; $st=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 3); Register-ScheduledTask -TaskPath '\\Foguete\\' -TaskName '{id}' -Action $a -Trigger $t -Principal $p -Settings $st -Force | Out-Null; 'ok'");
    tauri::async_runtime::spawn_blocking(move || ps(&s)).await.map_err(|e| e.to_string())?
}

/* programas instalados */
const PROGRAMS_PS: &str = r#"$ErrorActionPreference='SilentlyContinue'
$keys='HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
$r = Get-ItemProperty $keys | ? { $_.DisplayName -and $_.UninstallString -and -not $_.SystemComponent -and -not $_.ParentKeyName } | % {
  $d=[string]$_.InstallDate; $date=$(if($d -match '^\d{8}$'){$d.Substring(6,2)+'/'+$d.Substring(4,2)+'/'+$d.Substring(0,4)}else{''})
  @{name=[string]$_.DisplayName; pub=[string]$_.Publisher; ver=[string]$_.DisplayVersion; mb=[math]::Round([double]$_.EstimatedSize/1024); date=$date; key=$_.PSPath -replace '^Microsoft.PowerShell.Core\\Registry::',''} }
ConvertTo-Json @($r | Sort-Object { $_.name } -Unique) -Compress"#;

#[tauri::command]
async fn installed_programs() -> Result<Value, String> {
    let out = tauri::async_runtime::spawn_blocking(|| ps(PROGRAMS_PS)).await.map_err(|e| e.to_string())??;
    serde_json::from_str(if out.is_empty() { "[]" } else { &out }).map_err(|e| e.to_string())
}

#[tauri::command]
async fn uninstall_program(key: String) -> Result<String, String> {
    let k = key.to_ascii_uppercase();
    let ok = (k.starts_with("HKEY_LOCAL_MACHINE\\SOFTWARE\\") || k.starts_with("HKEY_CURRENT_USER\\SOFTWARE\\") || k.starts_with("HKEY_USERS\\")) && k.contains("\\CURRENTVERSION\\UNINSTALL\\") && !key.contains(['\'', '"', '`', '$', '\n']);
    if !ok {
        return Err("programa inválido".into());
    }
    // o Foguete lê o comando de desinstalação do próprio registro e abre o desinstalador do fabricante
    let s = format!("$u=(Get-ItemProperty 'Registry::{key}').UninstallString; if(-not $u){{throw 'sem desinstalador'}}; Start-Process cmd.exe -ArgumentList '/c','start','\"\"',$u -WindowStyle Hidden; 'ok'");
    tauri::async_runtime::spawn_blocking(move || ps(&s)).await.map_err(|e| e.to_string())?
}

/* teste de ping (TCP, 10 tentativas por destino) */
#[tauri::command]
async fn ping_test(hosts: Vec<String>) -> Vec<Value> {
    use std::net::{TcpStream, ToSocketAddrs};
    use std::time::{Duration, Instant};
    tauri::async_runtime::spawn_blocking(move || {
        hosts.into_iter().take(12).map(|h| {
            let target = if h.contains(':') { h.clone() } else { format!("{h}:443") };
            let addr = target.to_socket_addrs().ok().and_then(|mut a| a.next());
            let Some(addr) = addr else { return json!({"host": h, "err": "não encontrado"}) };
            let mut ms: Vec<f64> = vec![];
            let mut lost = 0;
            for _ in 0..10 {
                let t = Instant::now();
                match TcpStream::connect_timeout(&addr, Duration::from_millis(1500)) {
                    Ok(_) => ms.push(t.elapsed().as_secs_f64() * 1000.0),
                    Err(_) => lost += 1,
                }
                std::thread::sleep(Duration::from_millis(80));
            }
            if ms.is_empty() { return json!({"host": h, "ip": addr.ip().to_string(), "loss": 100}) }
            let avg = ms.iter().sum::<f64>() / ms.len() as f64;
            let jit = ms.windows(2).map(|w| (w[1] - w[0]).abs()).sum::<f64>() / (ms.len().max(2) - 1) as f64;
            let (mn, mx) = ms.iter().fold((f64::MAX, 0f64), |(a, b), &x| (a.min(x), b.max(x)));
            json!({"host": h, "ip": addr.ip().to_string(), "avg": avg.round(), "min": mn.round(), "max": mx.round(), "jitter": (jit * 10.0).round() / 10.0, "loss": lost * 10})
        }).collect()
    }).await.unwrap_or_default()
}

#[tauri::command]
fn overlay_state(app: TState<'_, App>) -> bool {
    app.hw.lock().unwrap().overlay
}

#[tauri::command]
fn version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[tauri::command]
async fn set_autostart(on: bool) -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?.to_string_lossy().replace('\'', "''");
    let script = if on {
        format!("$a=New-ScheduledTaskAction -Execute '{exe}' -Argument '--tray'; $t=New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME; $p=New-ScheduledTaskPrincipal -UserId $env:USERNAME -RunLevel Highest -LogonType Interactive; $s=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit 0; Register-ScheduledTask -TaskName 'Foguete' -Action $a -Trigger $t -Principal $p -Settings $s -Force | Out-Null; 'ok'")
    } else {
        "Unregister-ScheduledTask -TaskName 'Foguete' -Confirm:$false -EA 0; 'ok'".to_string()
    };
    tauri::async_runtime::spawn_blocking(move || ps(&script)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn autostart_on() -> bool {
    tauri::async_runtime::spawn_blocking(|| ps("if(Get-ScheduledTask -TaskName 'Foguete' -EA 0){'1'}else{'0'}").map(|s| s == "1").unwrap_or(false))
        .await
        .unwrap_or(false)
}

fn show_main(h: &AppHandle) {
    if let Some(w) = h.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// `foguete.exe --selftest arquivo.json`: roda as leituras do sistema e grava o resultado (usado no build).
fn selftest(path: &str) {
    let mut r = serde_json::Map::new();
    let checks = [("ram", "run_check ram"), ("rebar", "run_check rebar")];
    for (k, script) in [("info", INFO_PS), ("startup", STARTUP_PS), ("programs", PROGRAMS_PS)] {
        r.insert(k.into(), match ps(script) { Ok(o) => serde_json::from_str::<Value>(&o).map(|v| json!({"ok": true, "len": v.to_string().len(), "value": if k == "info" { v.clone() } else { Value::Null }, "sample": v.to_string().chars().take(400).collect::<String>()})).unwrap_or_else(|e| json!({"ok": false, "json_err": e.to_string(), "raw": o.chars().take(400).collect::<String>()})), Err(e) => json!({"ok": false, "err": e}) });
    }
    let _ = checks;
    for t in serde_json::from_str::<Value>(TWEAKS).unwrap()["items"].as_array().unwrap() {
        // valida só a sintaxe dos scripts (sem executar)
        for f in ["apply", "revert"] {
            if let Some(sc) = t[f].as_str().filter(|x| !x.is_empty()) {
                let chk = format!("$e=$null; [void][System.Management.Automation.Language.Parser]::ParseInput(@'\n{}\n'@, [ref]$null, [ref]$e); if($e){{ throw ($e | % Message) -join '; ' }}; 'ok'", sc.replace("'@", "' @"));
                if let Err(e) = ps(&chk) {
                    r.insert(format!("sintaxe:{}:{}", t["id"].as_str().unwrap_or(""), f), json!(e));
                }
            }
        }
    }
    let _ = std::fs::write(path, serde_json::to_string_pretty(&Value::Object(r)).unwrap());
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if let Some(i) = args.iter().position(|a| a == "--selftest") {
        selftest(args.get(i + 1).map(String::as_str).unwrap_or("selftest.json"));
        return;
    }
    tauri::Builder::default()
        .setup(|app| {
            let st = State::load();
            let res = app.path().resource_dir().unwrap_or_default();
            let hw = hw::start(res, st.sensors_off, st.curves.clone());
            // efeitos que precisam ser refeitos a cada boot
            if st.is_on("timer") {
                util::set_timer(true);
            }
            hw.lock().unwrap().standby_on = st.is_on("standby");
            let boot: Vec<String> = st.active.iter().filter(|id| tweak(id).is_some_and(|t| t["boot"] == 1)).cloned().collect();
            std::thread::spawn(move || {
                for id in boot {
                    if let Some(s) = tweak(&id).and_then(|t| t["apply"].as_str().map(String::from)) {
                        let _ = ps(&s);
                    }
                }
            });
            app.manage(App { hw, st: Mutex::new(st), info: Mutex::new(None) });

            // bandeja
            let open = MenuItem::with_id(app, "open", "Abrir Foguete", true, None::<&str>)?;
            let ovl = MenuItem::with_id(app, "ovl", "Overlay liga/desliga", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &ovl, &quit])?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Foguete")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|h, e| match e.id.as_ref() {
                    "open" => show_main(h),
                    "ovl" => {
                        overlay_toggle(h, None);
                    }
                    "quit" => {
                        hw::shutdown(&h.state::<App>().hw);
                        h.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|t, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        show_main(t.app_handle());
                    }
                })
                .build(app)?;

            // atalho global do overlay
            use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
            app.handle().plugin(tauri_plugin_global_shortcut::Builder::new().build())?;
            let _ = app.global_shortcut().on_shortcut("ctrl+shift+f", |h, _s, ev| {
                if ev.state == ShortcutState::Pressed {
                    overlay_toggle(h, None);
                }
            });

            if std::env::args().any(|a| a == "--overlay") {
                overlay_toggle(app.handle(), Some(true));
            }
            if std::env::args().any(|a| a == "--tray") {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
                app.state::<App>().hw.lock().unwrap().main_active = false;
            }
            Ok(())
        })
        .on_window_event(|w, e| {
            if w.label() != "main" {
                return;
            }
            match e {
                WindowEvent::CloseRequested { api, .. } => {
                    if w.state::<App>().st.lock().unwrap().tray_off {
                        hw::shutdown(&w.state::<App>().hw);
                        w.app_handle().exit(0);
                        return;
                    }
                    api.prevent_close();
                    let _ = w.hide();
                    w.state::<App>().hw.lock().unwrap().main_active = false;
                }
                WindowEvent::Focused(f) => {
                    w.state::<App>().hw.lock().unwrap().main_active = *f;
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_info, live, set_active, tweaks_state, apply_tweak, run_check, processes, kill_process, startup_list, set_startup,
            get_curves, set_curves, set_sensors, set_overlay, overlay_edit, load_tests, save_game, delete_game, open_tests_folder,
            check_update, install_update, version, set_autostart, autostart_on, baseline, alert_popup, set_tray_close, export_profile, running_apps, game_tweak, fps_limit, schedule_list, schedule_set, installed_programs, uninstall_program, ping_test, overlay_state, restore_point_now, overlay_state
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Foguete");
}
