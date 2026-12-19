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
$os=Get-CimInstance Win32_OperatingSystem; $cv=Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$cpu=Get-CimInstance Win32_Processor | Select -First 1
$gpus=@(Get-CimInstance Win32_VideoController | ? { $_.Name -notmatch 'Basic|Remote|Virtual|Parsec|Meta' })
$gpu=$gpus | Sort-Object @{e={ if($_.Name -match 'NVIDIA|GeForce|RTX|GTX'){0}elseif($_.Name -match 'AMD|Radeon'){1}else{2} }} | Select -First 1
$mb=Get-CimInstance Win32_BaseBoard; $bios=Get-CimInstance Win32_BIOS
$ram=Get-CimInstance Win32_PhysicalMemory
$disks=Get-PhysicalDisk | % { $t=[string]$_.MediaType; if(($t -eq 'Unspecified' -or -not $t) -and [string]$_.BusType -eq 'NVMe'){$t='SSD'}; @{name=$_.FriendlyName; type=$t; bus=[string]$_.BusType; gb=[math]::Round($_.Size/1GB)} }
$nics=@(Get-NetAdapter -Physical)
$up=$nics | ? Status -eq 'Up' | Sort-Object ifIndex | Select -First 1
$isWifi={ param($n) [string]$n.PhysicalMediaType -match '802\.11' -or [string]$n.InterfaceDescription -match 'Wi-?Fi|Wireless|WLAN|802\.11' }
$sysd=Get-PSDrive ($env:SystemDrive.TrimEnd(':'))
$drv=(nvidia-smi --query-gpu=driver_version --format=csv,noheader 2>$null)
$gv=if($gpu.Name -match 'NVIDIA|GeForce'){'nvidia'}elseif($gpu.Name -match 'AMD|Radeon'){'amd'}elseif($gpu.Name -match 'Intel'){'intel'}else{'outro'}
@{
 pcName=$env:COMPUTERNAME
 os=("$($os.Caption) $($cv.DisplayVersion)").Replace('Microsoft ','')
 build=[int]$os.BuildNumber
 cpu=$cpu.Name.Trim(); cpuVendor=$(if($cpu.Manufacturer -match 'AMD'){'amd'}else{'intel'})
 cores="$($cpu.NumberOfCores) núcleos / $($cpu.NumberOfLogicalProcessors) threads"; cpuMax=$cpu.MaxClockSpeed
 gpu=$gpu.Name; gpuVendor=$gv; gpus=@($gpus | % Name)
 drv=$(if($drv -and $gv -eq 'nvidia'){"NVIDIA $drv"}else{$gpu.DriverVersion})
 mb="$($mb.Manufacturer) $($mb.Product)".Replace('ASUSTeK COMPUTER INC.','ASUS').Replace('Micro-Star International Co., Ltd.','MSI').Replace('Gigabyte Technology Co., Ltd.','Gigabyte')
 bios=$bios.SMBIOSBIOSVersion
 ramGb=[math]::Round(($ram|Measure Capacity -Sum).Sum/1GB); ramSpd=($ram|Select -First 1).ConfiguredClockSpeed; ramMax=($ram|Select -First 1).Speed; ramSticks=@($ram).Count
 disks=@($disks)
 net=$(if($up){"$($up.InterfaceDescription) · $($up.LinkSpeed)"}else{'sem conexão'})
 netType=$(if(-not $up){'none'}elseif(& $isWifi $up){'wifi'}else{'ethernet'})
 hasWifi=[bool]($nics | ? { & $isWifi $_ })
 laptop=[bool](Get-CimInstance Win32_Battery)
 sysFree=[math]::Round($sysd.Free/1GB,1); sysUsed=[math]::Round($sysd.Used/1GB,1)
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
    let v: Value = serde_json::from_str(&out).map_err(|e| format!("info: {e}"))?;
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

fn restore_point(app: &App) {
    let today = format!("{:?}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() / 86400).unwrap_or(0));
    if app.st.lock().unwrap().restore_day == today {
        return;
    }
    let r = ps(r#"New-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\SystemRestore' -Name SystemRestorePointCreationFrequency -Value 0 -PropertyType DWord -Force | Out-Null
Enable-ComputerRestore -Drive "$env:SystemDrive\" -EA 0
Checkpoint-Computer -Description 'Foguete - antes de otimizar' -RestorePointType MODIFY_SETTINGS"#);
    if r.is_ok() {
        let mut st = app.st.lock().unwrap();
        st.restore_day = today;
        st.save();
    }
}

#[tauri::command]
async fn apply_tweak(handle: AppHandle, id: String, on: bool) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let app = handle.state::<App>();
        let t = tweak(&id).ok_or("otimização desconhecida")?;
        let kind = t["kind"].as_str().unwrap_or("toggle");
        if on && kind != "check" {
            restore_point(&app);
        }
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
        "rebar" => r#"$q=nvidia-smi -q -d MEMORY | Out-String; $b=[regex]::Match($q,'BAR1 Memory Usage\s+Total\s+:\s+(\d+)'); $f=[regex]::Match($q,'FB Memory Usage\s+Total\s+:\s+(\d+)'); @{bar=[int]$b.Groups[1].Value; vram=[int]$f.Groups[1].Value} | ConvertTo-Json -Compress"#,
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
            if let Ok(w) = WebviewWindowBuilder::new(handle, "overlay", WebviewUrl::App("overlay.html".into()))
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
                let _ = w.set_ignore_cursor_events(true);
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
fn set_overlay(handle: AppHandle, on: bool) -> bool {
    overlay_toggle(&handle, Some(on))
}

#[tauri::command]
fn overlay_edit(handle: AppHandle, on: bool) {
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
    let out = tauri::async_runtime::spawn_blocking(|| {
        ps(r#"New-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\SystemRestore' -Name SystemRestorePointCreationFrequency -Value 0 -PropertyType DWord -Force | Out-Null
Enable-ComputerRestore -Drive "$env:SystemDrive\" -EA 0
try { Checkpoint-Computer -Description 'Foguete - como era antes' -RestorePointType MODIFY_SETTINGS; 'ok' } catch { 'sem ponto: ' + $_.Exception.Message }"#)
    })
    .await
    .map_err(|e| e.to_string())??;
    let info = json!({ "date": std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0), "restore_point": out, "active_before": active });
    let _ = std::fs::write(util::data_dir().join("baseline.json"), serde_json::to_string_pretty(&info).unwrap());
    Ok(out)
}

fn hash_encode(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~ ".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Janelinha de alerta por cima de tudo (inclusive do jogo em janela/sem borda).
#[tauri::command]
fn alert_popup(handle: AppHandle, title: String, text: String) {
    if let Some(w) = handle.get_webview_window("alert") {
        let _ = w.close();
    }
    let (mut x, y) = (1500.0, 20.0);
    if let Ok(Some(m)) = handle.primary_monitor() {
        let sc = m.scale_factor();
        x = m.size().width as f64 / sc - 370.0;
    }
    let url = format!("alert.html#{}", hash_encode(&format!("{title}\n{text}")));
    let _ = WebviewWindowBuilder::new(&handle, "alert", WebviewUrl::App(url.into()))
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

fn main() {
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
            check_update, install_update, version, set_autostart, autostart_on, baseline, alert_popup, set_tray_close, export_profile
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Foguete");
}
