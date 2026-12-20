//! Sensores ao vivo: ponte LHM (FogueteHw.exe), PresentMon (FPS), ping e curva de fans.
use crate::util::{hidden, Curve};
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

#[derive(Serialize, Clone, Default)]
pub struct Sensor {
    pub id: String,
    pub name: String,
    pub v: f32,
}

#[derive(Serialize, Clone, Default)]
pub struct Live {
    pub cpu: f32,
    pub cpu_t: Option<f32>,
    pub cpu_clk: Option<f32>,
    pub cpu_w: Option<f32>,
    pub ram_used: f32,
    pub ram_total: f32,
    pub gpu: Option<f32>,
    pub gpu_t: Option<f32>,
    pub gpu_clk: Option<f32>,
    pub gpu_w: Option<f32>,
    pub vram: Option<f32>,
    pub vram_total: Option<f32>,
    pub disks: Vec<Sensor>,
    pub fans: Vec<Sensor>,
    pub controls: Vec<Sensor>,
    pub fps: Option<f32>,
    pub low: Option<f32>,
    pub fps_app: Option<String>,
    pub fps_err: Option<String>,
    pub ping: Option<u32>,
    pub standby_mb: Option<u64>,
    pub sensors: bool,
    pub bridge: String,
    #[serde(skip)]
    pub gpu_name: String,
    pub age_ms: u64,
}

#[derive(Default)]
pub struct Shared {
    pub live: Live,
    pub main_active: bool,
    pub overlay: bool,
    pub curves: HashMap<String, Curve>,
    pub last_fan: HashMap<String, f32>,
    pub standby_on: bool,
    pub stamp: Option<Instant>,
    stdin: Option<ChildStdin>,
    child: Option<Child>,
    pm: Option<Child>,
    frames: VecDeque<(Instant, String, f32)>,
}

pub type Hw = Arc<Mutex<Shared>>;

impl Shared {
    pub fn send(&mut self, line: &str) {
        if let Some(s) = self.stdin.as_mut() {
            if writeln!(s, "{line}").and_then(|_| s.flush()).is_err() {
                self.stdin = None;
            }
        }
    }
    fn wanted_rate(&self) -> u32 {
        if self.main_active || self.overlay {
            1000
        } else if self.curves.values().any(|c| c.on) {
            2000
        } else {
            0
        }
    }
}

pub fn start(res: PathBuf, sensors_off: bool, curves: HashMap<String, Curve>) -> Hw {
    let hw: Hw = Arc::new(Mutex::new(Shared { curves, main_active: true, ..Default::default() }));
    if !sensors_off {
        spawn_bridge(&hw, res.join("bin").join("hw").join("FogueteHw.exe"));
    } else {
        hw.lock().unwrap().live.bridge = "sensores desligados nas Configurações".into();
    }
    // sysinfo + ping + fans + standby + pausa
    let h = hw.clone();
    thread::spawn(move || sampler(h));
    let h = hw.clone();
    thread::spawn(move || pm_supervisor(h, res.join("bin").join("PresentMon.exe")));
    hw
}

fn spawn_bridge(hw: &Hw, exe: PathBuf) {
    if !exe.exists() {
        hw.lock().unwrap().live.bridge = format!("ponte de sensores não encontrada em {}", exe.display());
        return;
    }
    let child = hidden(Command::new(&exe).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped())).spawn();
    let mut child = match child {
        Ok(c) => c,
        Err(e) => {
            hw.lock().unwrap().live.bridge = format!("ponte de sensores não abriu: {e}");
            return;
        }
    };
    hw.lock().unwrap().live.bridge = "iniciando sensores…".into();
    let out = child.stdout.take().unwrap();
    if let Some(err) = child.stderr.take() {
        let h = hw.clone();
        thread::spawn(move || {
            for line in BufReader::new(err).lines().map_while(Result::ok) {
                if !line.trim().is_empty() {
                    h.lock().unwrap().live.bridge = format!("sensores: {}", line.chars().take(200).collect::<String>());
                }
            }
        });
    }
    {
        let mut g = hw.lock().unwrap();
        g.stdin = child.stdin.take();
        g.child = Some(child);
        let r = g.wanted_rate();
        g.send(&format!("rate {r}"));
    }
    let h = hw.clone();
    thread::spawn(move || {
        for line in BufReader::new(out).lines().map_while(Result::ok) {
            let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
            let mut g = h.lock().unwrap();
            parse_lhm(&v, &mut g.live);
            g.live.sensors = true;
            if g.live.bridge.starts_with("iniciando") {
                g.live.bridge = "ok".into();
            }
            g.stamp = Some(Instant::now());
        }
        let mut g = h.lock().unwrap();
        g.live.sensors = false;
        if g.live.bridge == "ok" || g.live.bridge.starts_with("iniciando") {
            g.live.bridge = "a ponte de sensores fechou sozinha".into();
        }
    });
}

fn f(v: &Value) -> f32 {
    v.get("v").and_then(Value::as_f64).unwrap_or(0.0) as f32
}
fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

fn parse_lhm(v: &Value, l: &mut Live) {
    l.disks.clear();
    l.fans.clear();
    l.controls.clear();
    l.cpu_t = None;
    let mut core_max: Option<f32> = None;
    let mut clk_max = 0f32;
    for h in v["hw"].as_array().into_iter().flatten() {
        let ty = s(h, "type");
        let hn = s(h, "name");
        let sens = h["s"].as_array().cloned().unwrap_or_default();
        let find = |t: &str, n: &str| sens.iter().find(|x| s(x, "t") == t && s(x, "n") == n).map(f);
        match ty {
            "Cpu" => {
                l.cpu_t = find("Temperature", "CPU Package").or(l.cpu_t);
                core_max = find("Temperature", "Core Max").or(core_max);
                l.cpu_w = find("Power", "CPU Package");
                for x in sens.iter().filter(|x| s(x, "t") == "Clock" && s(x, "n").starts_with("Core #")) {
                    clk_max = clk_max.max(f(x));
                }
            }
            t if t.starts_with("Gpu") => {
                l.gpu_name = hn.to_string();
                l.gpu_t = find("Temperature", "GPU Core");
                l.gpu = find("Load", "GPU Core");
                l.gpu_clk = find("Clock", "GPU Core");
                l.gpu_w = find("Power", "GPU Package").or(find("Power", "GPU Power"));
                l.vram = find("SmallData", "GPU Memory Used");
                l.vram_total = find("SmallData", "GPU Memory Total");
            }
            "Storage" => {
                if let Some(t) = sens.iter().find(|x| s(x, "t") == "Temperature") {
                    l.disks.push(Sensor { id: s(t, "id").into(), name: hn.into(), v: f(t) });
                }
            }
            _ => {}
        }
        for x in &sens {
            let item = || Sensor { id: s(x, "id").into(), name: format!("{} · {}", short(hn), s(x, "n")), v: f(x) };
            match s(x, "t") {
                "Fan" => l.fans.push(item()),
                "Control" => l.controls.push(item()),
                _ => {}
            }
        }
    }
    if l.cpu_t.is_none() {
        l.cpu_t = core_max;
    }
    l.cpu_clk = (clk_max > 0.0).then_some(clk_max);
}

fn short(n: &str) -> String {
    if n.contains("NVIDIA") || n.contains("GeForce") {
        "GPU".into()
    } else if n.starts_with("Nuvoton") || n.starts_with("ITE") || n.starts_with("Fintek") {
        "Placa-mãe".into()
    } else {
        n.chars().take(22).collect()
    }
}

fn sampler(hw: Hw) {
    use sysinfo::System;
    let mut sys = System::new();
    let mut last_rate = u32::MAX;
    let mut tick = 0u64;
    loop {
        tick += 1;
        let (active, rate, standby_on) = {
            let g = hw.lock().unwrap();
            (g.main_active || g.overlay, g.wanted_rate(), g.standby_on)
        };
        if rate != last_rate {
            hw.lock().unwrap().send(&format!("rate {rate}"));
            last_rate = rate;
        }
        if active {
            sys.refresh_cpu_usage();
            sys.refresh_memory();
            let ping = if tick % 3 == 0 { ping_ms() } else { None };
            let mut g = hw.lock().unwrap();
            g.live.cpu = sys.global_cpu_usage();
            g.live.ram_used = sys.used_memory() as f32 / 1_073_741_824.0;
            g.live.ram_total = sys.total_memory() as f32 / 1_073_741_824.0;
            if ping.is_some() {
                g.live.ping = ping;
            }
            g.live.age_ms = g.stamp.map(|s| s.elapsed().as_millis() as u64).unwrap_or(u64::MAX);
        }
        if tick % 2 == 0 {
            apply_curves(&hw);
        }
        if tick % 15 == 0 {
            if let Some((standby, free)) = crate::util::mem_lists() {
                hw.lock().unwrap().live.standby_mb = Some(standby);
                // estilo ISLC: standby > 4 GB e livre < 2 GB
                if standby_on && standby > 4096 && free < 2048 {
                    crate::util::purge_standby();
                }
            }
        }
        thread::sleep(Duration::from_millis(1000));
    }
}

fn ping_ms() -> Option<u32> {
    let addr: SocketAddr = "1.1.1.1:443".parse().ok()?;
    let t = Instant::now();
    TcpStream::connect_timeout(&addr, Duration::from_millis(900)).ok()?;
    Some(t.elapsed().as_millis() as u32)
}

pub fn curve_at(pts: &[(f32, f32)], t: f32) -> f32 {
    if pts.is_empty() {
        return 100.0;
    }
    if t <= pts[0].0 {
        return pts[0].1;
    }
    for w in pts.windows(2) {
        let ((a, b), (c, d)) = (w[0], w[1]);
        if t <= c {
            return b + (d - b) * (t - a) / (c - a).max(0.1);
        }
    }
    pts[pts.len() - 1].1
}

fn apply_curves(hw: &Hw) {
    let mut g = hw.lock().unwrap();
    if g.stdin.is_none() {
        return;
    }
    let (ct, gt) = (g.live.cpu_t, g.live.gpu_t);
    let jobs: Vec<(String, f32)> = g
        .curves
        .iter()
        .filter(|(_, c)| c.on)
        .filter_map(|(id, c)| {
            let t = match c.src.as_str() {
                "gpu" => gt,
                "max" => match (ct, gt) {
                    (Some(a), Some(b)) => Some(a.max(b)),
                    (a, b) => a.or(b),
                },
                _ => ct,
            }?;
            let mut p = curve_at(&c.pts, t);
            if c.src != "gpu" {
                p = p.max(20.0); // fan de CPU nunca para
            }
            if t >= 90.0 {
                p = 100.0; // trava de segurança
            }
            Some((id.clone(), p.round()))
        })
        .collect();
    for (id, p) in jobs {
        let last = g.last_fan.get(&id).copied().unwrap_or(-10.0);
        if (p - last).abs() >= 2.0 {
            g.send(&format!("fan {id} {p}"));
            g.last_fan.insert(id, p);
        }
    }
}

pub fn set_curves(hw: &Hw, curves: HashMap<String, Curve>) {
    let mut g = hw.lock().unwrap();
    let off: Vec<String> = g.curves.iter().filter(|(k, c)| c.on && !curves.get(*k).map(|n| n.on).unwrap_or(false)).map(|(k, _)| k.clone()).collect();
    for id in off {
        g.send(&format!("auto {id}"));
        g.last_fan.remove(&id);
    }
    g.curves = curves;
    g.last_fan.clear();
}

pub fn shutdown(hw: &Hw) {
    let mut g = hw.lock().unwrap();
    g.send("quit");
    if let Some(mut p) = g.pm.take() {
        let _ = p.kill();
    }
}

/* -------- PresentMon: só roda com o overlay ligado -------- */
fn pm_supervisor(hw: Hw, exe: PathBuf) {
    let mut last_start: Option<Instant> = None;
    let mut fails = 0u32;
    loop {
        let want = hw.lock().unwrap().overlay && exe.exists();
        let running = hw.lock().unwrap().pm.is_some();
        let wait = Duration::from_secs(if fails > 3 { 30 } else { 3 });
        if want && !running && last_start.is_none_or(|t| t.elapsed() > wait) {
            if last_start.is_some_and(|t| t.elapsed() < Duration::from_secs(10)) { fails += 1 } else { fails = 0 }
            last_start = Some(Instant::now());
            let c = hidden(
                Command::new(&exe)
                    .args(["--output_stdout", "--no_console_stats", "--stop_existing_session", "--session_name", "FogueteFPS", "--v1_metrics"])
                    .stdin(Stdio::null())
                    .stdout(Stdio::piped())
                    .stderr(Stdio::null()),
            )
            .spawn();
            if let Err(e) = &c {
                hw.lock().unwrap().live.fps_err = Some(format!("PresentMon não abriu: {e}"));
            }
            if let Ok(mut c) = c {
                let out = c.stdout.take().unwrap();
                hw.lock().unwrap().pm = Some(c);
                let h = hw.clone();
                thread::spawn(move || pm_reader(h, out));
            }
        } else if !want && running {
            let mut g = hw.lock().unwrap();
            if let Some(mut p) = g.pm.take() {
                let _ = p.kill();
            }
            g.live.fps = None;
            g.live.low = None;
            g.live.fps_app = None;
        }
        if want {
            update_fps(&hw);
        }
        thread::sleep(Duration::from_millis(500));
    }
}

const IGNORE: &[&str] = &["dwm.exe", "foguete.exe", "explorer.exe", "searchhost.exe", "msedgewebview2.exe", "textinputhost.exe", "startmenuexperiencehost.exe", "shellexperiencehost.exe"];

fn pm_reader(hw: Hw, out: std::process::ChildStdout) {
    let mut app_i = None;
    let mut ft_i = None;
    for line in BufReader::new(out).lines().map_while(Result::ok) {
        let cols: Vec<&str> = line.split(',').collect();
        if app_i.is_none() {
            app_i = cols.iter().position(|c| *c == "Application" || *c == "ProcessName");
            ft_i = cols.iter().position(|c| *c == "MsBetweenPresents" || *c == "FrameTime" || *c == "msBetweenPresents");
            continue;
        }
        let (Some(a), Some(fi)) = (app_i, ft_i) else { continue };
        let (Some(app), Some(ft)) = (cols.get(a), cols.get(fi).and_then(|x| x.parse::<f32>().ok())) else { continue };
        let app = app.to_ascii_lowercase();
        if IGNORE.contains(&app.as_str()) || ft <= 0.0 {
            continue;
        }
        let mut g = hw.lock().unwrap();
        g.frames.push_back((Instant::now(), app, ft));
        while g.frames.len() > 20000 {
            g.frames.pop_front();
        }
    }
    let mut g = hw.lock().unwrap();
    g.pm = None;
    if app_i.is_none() {
        g.live.fps_err = Some("PresentMon fechou sem mandar dados".into());
    }
}

fn update_fps(hw: &Hw) {
    let mut g = hw.lock().unwrap();
    let now = Instant::now();
    while g.frames.front().is_some_and(|f| now.duration_since(f.0) > Duration::from_secs(5)) {
        g.frames.pop_front();
    }
    // app com mais quadros no último segundo = o jogo
    let mut count: HashMap<&str, usize> = HashMap::new();
    for f in g.frames.iter().filter(|f| now.duration_since(f.0) <= Duration::from_secs(1)) {
        *count.entry(f.1.as_str()).or_default() += 1;
    }
    let Some((app, _)) = count.into_iter().max_by_key(|x| x.1) else {
        g.live.fps = None;
        g.live.low = None;
        g.live.fps_app = None;
        return;
    };
    let app = app.to_string();
    let mut fts: Vec<f32> = g.frames.iter().filter(|f| f.1 == app).map(|f| f.2).collect();
    let recent: Vec<f32> = g.frames.iter().filter(|f| f.1 == app && now.duration_since(f.0) <= Duration::from_secs(1)).map(|f| f.2).collect();
    if recent.is_empty() {
        return;
    }
    let avg = recent.iter().sum::<f32>() / recent.len() as f32;
    fts.sort_by(|a, b| b.partial_cmp(a).unwrap_or(std::cmp::Ordering::Equal));
    let n = (fts.len() / 100).max(1);
    let worst = fts[..n].iter().sum::<f32>() / n as f32;
    g.live.fps = Some(1000.0 / avg);
    g.live.low = Some(1000.0 / worst);
    g.live.fps_app = Some(app.trim_end_matches(".exe").to_string());
}
