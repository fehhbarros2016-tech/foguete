//! Utilidades: PowerShell, arquivos de estado, timer e memória standby.
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::{Command, Stdio};

pub const PRELUDE: &str = include_str!("../prelude.ps1");

/// Esconde a janela preta do console nos processos filhos.
pub fn hidden(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd
}

fn b64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len() * 4 / 3 + 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

/// Roda um script PowerShell (com as funções de backup) e devolve a saída.
pub fn ps(script: &str) -> Result<String, String> {
    // try/catch garante código de saída certo e erro em texto puro (sem CLIXML)
    let full = format!("{PRELUDE}\ntry {{\n{script}\n}} catch {{ [Console]::Error.WriteLine('ERRO: ' + $_.Exception.Message); exit 1 }}\nexit 0");
    let utf16: Vec<u8> = full.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    let out = hidden(
        Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand"])
            .arg(b64(&utf16))
            .stdin(Stdio::null()),
    )
    .output()
    .map_err(|e| format!("PowerShell não abriu: {e}"))?;
    let so = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let se = String::from_utf8_lossy(&out.stderr).trim().to_string();
    if out.status.success() {
        Ok(so)
    } else {
        let msg = se.lines().find(|l| l.starts_with("ERRO: ")).map(|l| l.trim_start_matches("ERRO: ").to_string())
            .or_else(|| se.lines().find(|l| !l.trim().is_empty() && !l.starts_with('#') && !l.starts_with('<')).map(String::from))
            .unwrap_or_else(|| format!("PowerShell saiu com código {}", out.status.code().unwrap_or(-1)));
        Err(msg)
    }
}

pub fn data_dir() -> PathBuf {
    let d = dirs::config_dir().unwrap_or_else(std::env::temp_dir).join("Foguete");
    let _ = std::fs::create_dir_all(&d);
    d
}

pub fn tests_dir() -> PathBuf {
    let d = dirs::document_dir().unwrap_or_else(data_dir).join("Foguete").join("testes");
    let _ = std::fs::create_dir_all(&d);
    d
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Curve {
    pub pts: Vec<(f32, f32)>,
    #[serde(default = "src_def")]
    pub src: String,
    #[serde(default)]
    pub on: bool,
}
fn src_def() -> String {
    "cpu".into()
}

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
pub struct State {
    #[serde(default)]
    pub active: Vec<String>,
    #[serde(default)]
    pub curves: HashMap<String, Curve>,
    #[serde(default)]
    pub restore_day: String,
    #[serde(default)]
    pub sensors_off: bool,
    #[serde(default)]
    pub tray_off: bool,
}

impl State {
    pub fn load() -> Self {
        std::fs::read_to_string(data_dir().join("state.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }
    pub fn save(&self) {
        if let Ok(s) = serde_json::to_string_pretty(self) {
            let p = data_dir().join("state.json");
            let tmp = p.with_extension("tmp");
            if std::fs::write(&tmp, s).is_ok() {
                let _ = std::fs::rename(tmp, p);
            }
        }
    }
    pub fn is_on(&self, id: &str) -> bool {
        self.active.iter().any(|a| a == id)
    }
}

/// Timer do sistema a 1 ms enquanto o app roda (bloco "timer").
pub fn set_timer(on: bool) {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::Media::{timeBeginPeriod, timeEndPeriod};
        if on {
            timeBeginPeriod(1);
        } else {
            timeEndPeriod(1);
        }
    }
    let _ = on;
}

/// Memória: (standby MB, livre MB). Só Windows.
#[cfg(windows)]
mod mem {
    #[repr(C)]
    #[derive(Default)]
    struct MemList {
        zero: usize,
        free: usize,
        modified: usize,
        modified_no_write: usize,
        bad: usize,
        by_prio: [usize; 8],
        repurposed: [usize; 8],
        modified_pf: usize,
    }
    #[link(name = "ntdll")]
    extern "system" {
        fn NtQuerySystemInformation(class: u32, info: *mut core::ffi::c_void, len: u32, ret: *mut u32) -> i32;
        fn NtSetSystemInformation(class: u32, info: *mut core::ffi::c_void, len: u32) -> i32;
    }
    const SYSTEM_MEMORY_LIST_INFORMATION: u32 = 80;

    pub fn lists() -> Option<(u64, u64)> {
        let mut m = MemList::default();
        let mut r = 0u32;
        let st = unsafe {
            NtQuerySystemInformation(SYSTEM_MEMORY_LIST_INFORMATION, &mut m as *mut _ as _, core::mem::size_of::<MemList>() as u32, &mut r)
        };
        if st < 0 {
            return None;
        }
        let page = 4096u64;
        let standby: u64 = m.by_prio.iter().map(|&x| x as u64).sum();
        Some((standby * page / 1_048_576, (m.zero + m.free) as u64 * page / 1_048_576))
    }

    fn enable_privilege(name: &str) -> bool {
        use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, LUID};
        use windows_sys::Win32::Security::*;
        use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
        unsafe {
            let mut tok: HANDLE = core::ptr::null_mut();
            if OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &mut tok) == 0 {
                return false;
            }
            let w: Vec<u16> = name.encode_utf16().chain(Some(0)).collect();
            let mut luid = LUID { LowPart: 0, HighPart: 0 };
            let ok = LookupPrivilegeValueW(core::ptr::null(), w.as_ptr(), &mut luid) != 0 && {
                let tp = TOKEN_PRIVILEGES { PrivilegeCount: 1, Privileges: [LUID_AND_ATTRIBUTES { Luid: luid, Attributes: SE_PRIVILEGE_ENABLED }] };
                AdjustTokenPrivileges(tok, 0, &tp, 0, core::ptr::null_mut(), core::ptr::null_mut()) != 0
            };
            CloseHandle(tok);
            ok
        }
    }

    pub fn purge_standby() -> bool {
        if !enable_privilege("SeProfileSingleProcessPrivilege") {
            return false;
        }
        let mut cmd: u32 = 4; // MemoryPurgeStandbyList
        unsafe { NtSetSystemInformation(SYSTEM_MEMORY_LIST_INFORMATION, &mut cmd as *mut _ as _, 4) >= 0 }
    }
}

#[cfg(windows)]
pub use mem::{lists as mem_lists, purge_standby};
#[cfg(not(windows))]
pub fn mem_lists() -> Option<(u64, u64)> {
    None
}
#[cfg(not(windows))]
pub fn purge_standby() -> bool {
    false
}

/// Log simples em %APPDATA%\\Foguete\\foguete.log
pub fn log(msg: &str) {
    use std::io::Write;
    let p = data_dir().join("foguete.log");
    if std::fs::metadata(&p).map(|m| m.len() > 512_000).unwrap_or(false) {
        let _ = std::fs::remove_file(&p);
    }
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(p) {
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        let _ = writeln!(f, "{t} {msg}");
    }
}
