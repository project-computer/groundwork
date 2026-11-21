use std::io::{BufRead, BufReader, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use chrono::Utc;
use db::Db;
use serde_json::Value;
use tauri::Manager;
use uuid::Uuid;

pub mod clinic;
pub mod db;

/// Longest wait for a service's stdout announcement. Generous enough for a
/// slow first start (Windows AV scans), short enough that a broken binary
/// degrades to the in-process path quickly. Expiry is fatal (R-1): the
/// silent child is killed instead of being kept alive half-configured.
const ANNOUNCE_TIMEOUT: Duration = Duration::from_secs(15);

/// How long Drop waits after POST /shutdown before killing the child (R-1).
const DRAIN_PERIOD: Duration = Duration::from_secs(3);

/// Carries the per-launch secret (ADR 0020) — mirrors the sidecar's
/// `LoopbackSecretHeader`.
const LOOPBACK_SECRET_HEADER: &str = "X-VetCare-Loopback-Secret";

/// Owns a spawned loopback service: the loopback URL it announced and the
/// per-launch secret shared with it (ADR 0020). Two of these run side by
/// side — `Sidecar` (clinic-core, the document store) and `Vetcare`
/// (vetcare, the normalized REST backend) — each as its own Tauri-managed
/// type, because Tauri resolves state by type.
struct ManagedProcess {
    base_url: Arc<Mutex<Option<String>>>,
    /// Freshly generated for every launch and handed to the service through
    /// the environment. Reused across watchdog respawns so the webview's
    /// cached `*_secret` stays valid. `None` only when the service is
    /// unavailable.
    secret: Option<String>,
    /// Shared with the supervision thread so a respawn can replace the
    /// child and Drop can coordinate shutdown with it.
    child: Arc<Mutex<Option<Child>>>,
}

impl Drop for ManagedProcess {
    fn drop(&mut self) {
        // Graceful first (R-1): POST /shutdown lets the service drain
        // in-flight requests — the only cross-platform stop signal, since
        // Windows has no usable SIGTERM. Anything that survives the drain
        // period is killed below.
        let url = self.base_url.lock().ok().and_then(|guard| guard.clone());
        if let (Some(url), Some(secret)) = (url, self.secret.clone()) {
            request_shutdown(&url, &secret);
            let deadline = Instant::now() + DRAIN_PERIOD;
            if let Ok(mut guard) = self.child.lock() {
                loop {
                    match guard.as_mut().map(|child| child.try_wait()) {
                        None | Some(Ok(Some(_))) | Some(Err(_)) => break,
                        Some(Ok(None)) if Instant::now() >= deadline => break,
                        Some(Ok(None)) => std::thread::sleep(Duration::from_millis(50)),
                    }
                }
                // A clean exit empties the cell, which also stops the
                // supervision thread.
                let exited = match guard.as_mut() {
                    None => true,
                    Some(child) => matches!(child.try_wait(), Ok(Some(_))),
                };
                if exited {
                    guard.take();
                }
            }
        }
        // Fallback: kill whatever remains (no URL, drain timeout, poisoned).
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

/// Owns the clinic-core sidecar process (document store + sync, ADR 0012).
pub struct Sidecar(ManagedProcess);

/// Owns the vetcare REST backend process (normalized schema, ADR 0023).
/// Absent on machines where the binary was not bundled — the webview then
/// stays on the document path.
pub struct Vetcare(ManagedProcess);

/// What spawn_service needs to launch one loopback binary.
struct ServiceSpec {
    /// Human name for logs ("clinic-core" / "vetcare").
    name: &'static str,
    /// SQLite file under the app data dir ("clinic.db" / "vetcare.db").
    db_file: &'static str,
    /// Environment variable overriding the binary path (dev/staging).
    env_bin: &'static str,
    /// Binary name looked up next to the running executable in production.
    prod_bin: &'static str,
    /// Development fallback path, relative to the repo root.
    dev_bin: &'static str,
}

const CLINIC_CORE: ServiceSpec = ServiceSpec {
    name: "clinic-core",
    db_file: "clinic.db",
    env_bin: "VET_SIDECAR_BIN",
    prod_bin: "clinic-core",
    dev_bin: "apps/sidecar/bin/clinic-core",
};

const VETCARE: ServiceSpec = ServiceSpec {
    name: "vetcare",
    db_file: "vetcare.db",
    env_bin: "VETCARE_BIN",
    prod_bin: "vetcare",
    dev_bin: "server/bin/vetcare",
};

/// The per-launch loopback secret (ADR 0020): two UUIDv4s ≈ 244 bits of OS
/// randomness, hex-encoded. Well above the 128-bit floor.
fn generate_secret() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

/// Parses the stdout announcement every Go service makes when its listener
/// is bound ("LISTENING http://127.0.0.1:port").
fn parse_announcement(line: &str) -> Option<String> {
    let addr = line.strip_prefix("LISTENING ")?.trim();
    if addr.is_empty() {
        None
    } else {
        Some(addr.to_string())
    }
}

fn resolve_binary(spec: &ServiceSpec) -> Option<PathBuf> {
    if let Ok(path) = std::env::var(spec.env_bin) {
        let path = PathBuf::from(path);
        if path.exists() {
            return Some(path);
        }
    }

    // Production: Tauri copies external binaries next to the app executable.
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let candidate = dir
                .join(spec.prod_bin)
                .with_extension(std::env::consts::EXE_SUFFIX);
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }

    // Development: the build produced by the Makefile.
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../")
        .join(spec.dev_bin);
    if dev.exists() {
        return Some(dev);
    }

    None
}

/// Best-effort append to <data dir>/logs/shell.log with a simple size cap
/// (issue 0017). Logging must never break the shell: all errors are ignored.
fn append_shell_log(data_dir: &Path, message: &str) {
    let logs_dir = data_dir.join("logs");
    if std::fs::create_dir_all(&logs_dir).is_err() {
        return;
    }
    let path = logs_dir.join("shell.log");
    const MAX_BYTES: u64 = 5 * 1024 * 1024;
    if let Ok(meta) = std::fs::metadata(&path) {
        if meta.len() > MAX_BYTES {
            let _ = std::fs::rename(&path, logs_dir.join("shell.log.1"));
        }
    }
    let stamp = Utc::now().format("%Y-%m-%dT%H:%M:%SZ");
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
    {
        let _ = writeln!(file, "{stamp} {message}");
    }
}

/// Everything needed to launch one service instance — the initial spawn and
/// a watchdog respawn use the exact same path so restart behaviour can never
/// drift from startup behaviour (R-1).
struct LaunchParams<'a> {
    name: &'static str,
    binary: &'a Path,
    args: &'a [&'a str],
    data_dir: &'a Path,
    db_file: &'a str,
    secret: &'a str,
    base_url: &'a Arc<Mutex<Option<String>>>,
    child_cell: &'a Arc<Mutex<Option<Child>>>,
    announce_timeout: Duration,
}

/// Spawns the service binary and wires its stdout announcement into
/// `base_url`. The child is stored in `child_cell` before anything can
/// fail, so no path can orphan it. On any failure the child (if started)
/// is killed and the cell is left empty — callers and the supervision
/// thread converge on "not running".
fn start_process(params: LaunchParams<'_>) -> Result<(), String> {
    let LaunchParams {
        name,
        binary,
        args,
        data_dir,
        db_file,
        secret,
        base_url,
        child_cell,
        announce_timeout,
    } = params;

    let mut command = Command::new(binary);
    command
        .args(args)
        .env("VET_DB", data_dir.join(db_file))
        .env("VET_PORT", "0")
        .env("VETCARE_LOOPBACK_SECRET", secret)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    // A windowed (non-console) app must not flash a console host for its
    // sidecars (R-1).
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            let message = format!("{name} spawn failed: {error}");
            eprintln!("{message}");
            append_shell_log(data_dir, &message);
            return Err(message);
        }
    };
    append_shell_log(data_dir, &format!("spawned {name}"));
    if let Ok(mut guard) = child_cell.lock() {
        *guard = Some(child);
    }

    // Service stderr goes to the shell log (and stderr) so support has a
    // persistent trail even when the webview never opens.
    let stderr = child_cell
        .lock()
        .ok()
        .and_then(|mut guard| guard.as_mut().map(|child| child.stderr.take()))
        .flatten();
    if let Some(stderr) = stderr {
        let log_dir = data_dir.to_path_buf();
        let drain_name = name;
        std::thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines().map_while(Result::ok) {
                eprintln!("{drain_name}: {line}");
                append_shell_log(&log_dir, &format!("{drain_name}: {line}"));
            }
        });
    }

    let stdout = child_cell
        .lock()
        .ok()
        .and_then(|mut guard| guard.as_mut().map(|child| child.stdout.take()))
        .flatten();
    let Some(stdout) = stdout else {
        // Never reachable with piped stdout, but if it ever happens the
        // child must not be orphaned (R-1).
        kill_child(child_cell);
        let message = format!("{name} produced no stdout pipe");
        eprintln!("{message}");
        append_shell_log(data_dir, &message);
        return Err(message);
    };

    let (tx, rx) = mpsc::channel::<String>();
    let shared = Arc::clone(base_url);
    let announce_dir = data_dir.to_path_buf();
    let stdout_name = name;

    std::thread::spawn(move || {
        let reader = BufReader::new(stdout);
        for line in reader.lines().map_while(Result::ok) {
            if let Some(url) = parse_announcement(&line) {
                if let Ok(mut guard) = shared.lock() {
                    *guard = Some(url.clone());
                }
                append_shell_log(&announce_dir, &format!("sidecar listening at {url}"));
                let _ = tx.send(url);
            } else if !line.trim().is_empty() {
                eprintln!("{}: {line}", stdout_name);
            }
        }
    });

    match rx.recv_timeout(announce_timeout) {
        Ok(url) => {
            println!("{name} listening at {url}");
            Ok(())
        }
        Err(_) => {
            let message = format!("{name} did not report a listening address");
            eprintln!("{message}");
            append_shell_log(data_dir, &message);
            // Fatal (R-1): kill the silent child so nothing lingers
            // half-configured; the shell takes its degraded path.
            kill_child(child_cell);
            Err(message)
        }
    }
}

/// Kills and reaps the child in `child_cell`, leaving the cell empty.
fn kill_child(child_cell: &Mutex<Option<Child>>) {
    if let Ok(mut guard) = child_cell.lock() {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

/// Best-effort POST /shutdown to a running service (R-1). Returns whether
/// the request was written; the response is drained best-effort.
fn request_shutdown(base_url: &str, secret: &str) -> bool {
    let Some(host) = base_url.strip_prefix("http://") else {
        return false;
    };
    let Some(addr) = host
        .to_socket_addrs()
        .ok()
        .and_then(|mut addrs| addrs.next())
    else {
        return false;
    };
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_secs(1)) else {
        return false;
    };
    let _ = stream.set_write_timeout(Some(Duration::from_secs(1)));
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let request = format!(
        "POST /shutdown HTTP/1.1\r\nHost: {host}\r\n{LOOPBACK_SECRET_HEADER}: {secret}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).is_ok()
}

impl ManagedProcess {
    /// Watches the child and respawns it with bounded retries if it dies
    /// mid-session (R-1). Exits when the cell is empty — Drop (or a failed
    /// respawn) empties it, which is how shutdown reaches this thread.
    fn supervise(
        &self,
        name: &'static str,
        binary: PathBuf,
        data_dir: PathBuf,
        db_file: &'static str,
    ) {
        let base_url = Arc::clone(&self.base_url);
        let child_cell = Arc::clone(&self.child);
        let secret = self.secret.clone();
        std::thread::spawn(move || {
            let Some(secret) = secret.as_deref() else {
                return;
            };
            loop {
                std::thread::sleep(Duration::from_secs(5));
                let exited = match child_cell.lock() {
                    Ok(mut guard) => match guard.as_mut() {
                        None => return,
                        Some(child) => matches!(child.try_wait(), Ok(Some(_))),
                    },
                    Err(_) => return,
                };
                if !exited {
                    continue;
                }
                let message = format!("{name} exited unexpectedly; respawning");
                eprintln!("{message}");
                append_shell_log(&data_dir, &message);
                if let Ok(mut guard) = base_url.lock() {
                    *guard = None;
                }
                let mut restarted = false;
                for attempt in 1..=3u32 {
                    std::thread::sleep(Duration::from_secs(u64::from(attempt) * 2));
                    let params = LaunchParams {
                        name,
                        binary: &binary,
                        args: &[],
                        data_dir: &data_dir,
                        db_file,
                        secret,
                        base_url: &base_url,
                        child_cell: &child_cell,
                        announce_timeout: ANNOUNCE_TIMEOUT,
                    };
                    if start_process(params).is_ok() {
                        restarted = true;
                        break;
                    }
                }
                if !restarted {
                    let message =
                        format!("{name} respawn failed three times; giving up for this launch");
                    eprintln!("{message}");
                    append_shell_log(&data_dir, &message);
                    if let Ok(mut guard) = base_url.lock() {
                        *guard = None;
                    }
                    return;
                }
            }
        });
    }
}

fn spawn_service(app: &tauri::AppHandle, spec: &ServiceSpec) -> Option<ManagedProcess> {
    let binary = resolve_binary(spec)?;
    let data_dir = app.path().app_data_dir().ok()?;
    let secret = generate_secret();
    let base_url = Arc::new(Mutex::new(None));
    let child_cell: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(None));

    let params = LaunchParams {
        name: spec.name,
        binary: &binary,
        args: &[],
        data_dir: &data_dir,
        db_file: spec.db_file,
        secret: &secret,
        base_url: &base_url,
        child_cell: &child_cell,
        announce_timeout: ANNOUNCE_TIMEOUT,
    };
    start_process(params).ok()?;

    let process = ManagedProcess {
        base_url,
        secret: Some(secret),
        child: child_cell,
    };
    process.supervise(spec.name, binary, data_dir, spec.db_file);
    Some(process)
}

#[tauri::command]
fn backend_url(sidecar: tauri::State<Sidecar>) -> Option<String> {
    sidecar
        .0
        .base_url
        .lock()
        .ok()
        .and_then(|guard| guard.clone())
}

/// The per-launch secret paired with `backend_url` (ADR 0020). `None` sends
/// the webview down the existing degraded-adapter path.
#[tauri::command]
fn backend_secret(sidecar: tauri::State<Sidecar>) -> Option<String> {
    sidecar.0.secret.clone()
}

/// The vetcare REST backend's loopback URL (ADR 0023). `None` when the
/// binary is not bundled — the webview then stays on the document path.
#[tauri::command]
fn vetcare_url(vetcare: tauri::State<Vetcare>) -> Option<String> {
    vetcare
        .0
        .base_url
        .lock()
        .ok()
        .and_then(|guard| guard.clone())
}

/// The per-launch secret paired with `vetcare_url` (ADR 0020).
#[tauri::command]
fn vetcare_secret(vetcare: tauri::State<Vetcare>) -> Option<String> {
    vetcare.0.secret.clone()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data dir");
            let database =
                db::open(&data_dir.join("clinic.db")).expect("failed to initialize local database");
            app.manage(database);

            match spawn_service(app.handle(), &CLINIC_CORE) {
                Some(process) => {
                    app.manage(Sidecar(process));
                }
                None => {
                    eprintln!(
                        "clinic-core unavailable; falling back to in-process SQLite commands"
                    );
                    append_shell_log(&data_dir, "falling back to in-process SQLite commands");
                    app.manage(Sidecar(ManagedProcess {
                        base_url: Arc::new(Mutex::new(None)),
                        secret: None,
                        child: Arc::new(Mutex::new(None)),
                    }));
                }
            }

            // The REST backend is optional: without its binary the app keeps
            // running on the document path and the webview simply never
            // configures the REST client.
            match spawn_service(app.handle(), &VETCARE) {
                Some(process) => {
                    append_shell_log(&data_dir, "vetcare REST backend available");
                    app.manage(Vetcare(process));
                }
                None => {
                    eprintln!("vetcare unavailable; REST API not configured this launch");
                    append_shell_log(&data_dir, "vetcare unavailable; REST API not configured");
                    app.manage(Vetcare(ManagedProcess {
                        base_url: Arc::new(Mutex::new(None)),
                        secret: None,
                        child: Arc::new(Mutex::new(None)),
                    }));
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            state_load_command,
            state_save_command,
            backend_url,
            backend_secret,
            vetcare_url,
            vetcare_secret,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[tauri::command]
fn state_load_command(db: tauri::State<Db>) -> Result<Value, String> {
    clinic::state_load(&db)
}

#[tauri::command]
fn state_save_command(db: tauri::State<Db>, state: Value) -> Result<(), String> {
    clinic::state_save(&db, &state)
}

#[cfg(test)]
mod tests {
    use super::{generate_secret, parse_announcement, ServiceSpec, CLINIC_CORE, VETCARE};

    #[test]
    fn secret_is_long_hex_and_unique() {
        let a = generate_secret();
        let b = generate_secret();
        assert_eq!(a.len(), 64, "two simple UUIDs are 64 hex chars");
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, b, "each launch must receive a fresh secret");
    }

    #[test]
    fn announcement_parses_the_listening_contract() {
        assert_eq!(
            parse_announcement("LISTENING http://127.0.0.1:51731"),
            Some("http://127.0.0.1:51731".to_string())
        );
        // Both services announce the same contract; whitespace after the
        // address is trimmed.
        assert_eq!(
            parse_announcement("LISTENING http://127.0.0.1:9 \n"),
            Some("http://127.0.0.1:9".to_string())
        );
        assert_eq!(parse_announcement("clinic-core: stopped"), None);
        assert_eq!(parse_announcement("LISTENING "), None, "empty address");
        assert_eq!(parse_announcement(""), None);
    }

    #[test]
    fn service_specs_target_distinct_databases() {
        // Coexistence by design (ADR 0023): the document store and the REST
        // backend never share a SQLite file.
        assert_ne!(CLINIC_CORE.db_file, VETCARE.db_file);
        assert_ne!(CLINIC_CORE.env_bin, VETCARE.env_bin);
        let check = |spec: &ServiceSpec| {
            assert!(!spec.name.is_empty());
            assert!(spec.db_file.ends_with(".db"));
            assert!(spec.env_bin.starts_with("VET"));
            assert!(!spec.prod_bin.is_empty());
            assert!(spec.dev_bin.contains('/'));
        };
        check(&CLINIC_CORE);
        check(&VETCARE);
    }

    #[cfg(unix)]
    mod lifecycle {
        use super::super::{kill_child, start_process, LaunchParams, ManagedProcess};
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::process::{Command, Stdio};
        use std::sync::{Arc, Mutex};
        use std::time::{Duration, Instant};

        fn temp_dir() -> std::path::PathBuf {
            let dir = std::env::temp_dir().join(format!(
                "vetcare-lifecycle-{}",
                uuid::Uuid::new_v4().simple()
            ));
            std::fs::create_dir_all(&dir).expect("create temp dir");
            dir
        }

        fn sh_child(script: &str) -> std::process::Child {
            Command::new("sh")
                .arg("-c")
                .arg(script)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .expect("spawn sh child")
        }

        #[test]
        fn graceful_drop_posts_shutdown_and_does_not_wait_for_the_child() {
            let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
            let addr = listener.local_addr().expect("addr");
            let server = std::thread::spawn(move || {
                let (mut stream, _) = listener.accept().expect("accept");
                let mut buffer = Vec::new();
                let mut chunk = [0u8; 1024];
                loop {
                    let read = stream.read(&mut chunk).expect("read");
                    buffer.extend_from_slice(&chunk[..read]);
                    if buffer.windows(4).any(|window| window == b"\r\n\r\n") || read == 0 {
                        break;
                    }
                }
                let _ = stream.write_all(
                    b"HTTP/1.1 202 Accepted\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                );
                String::from_utf8_lossy(&buffer).to_string()
            });

            let child = sh_child("sleep 30");
            let process = ManagedProcess {
                base_url: Arc::new(Mutex::new(Some(format!("http://{addr}")))),
                secret: Some("test-secret".to_string()),
                child: Arc::new(Mutex::new(Some(child))),
            };
            let started = Instant::now();
            drop(process);

            let request = server.join().expect("listener thread");
            assert!(
                request.starts_with("POST /shutdown"),
                "drop must request the graceful endpoint, got: {request}"
            );
            assert!(
                request.contains("X-VetCare-Loopback-Secret: test-secret"),
                "the shutdown request must carry the launch secret, got: {request}"
            );
            // The child was a 30 s sleep: graceful stop must not have waited
            // for it — drain period + kill, well under the sleep.
            assert!(
                started.elapsed() < Duration::from_secs(10),
                "drop waited {:?}; drain period is bounded",
                started.elapsed()
            );
        }

        #[test]
        fn announcement_timeout_is_fatal_to_the_child() {
            let data_dir = temp_dir();
            let base_url = Arc::new(Mutex::new(None));
            let child_cell: Arc<Mutex<Option<std::process::Child>>> = Arc::new(Mutex::new(None));
            let params = LaunchParams {
                name: "test-core",
                binary: std::path::Path::new("sh"),
                args: &["-c", "sleep 30"],
                data_dir: &data_dir,
                db_file: "test.db",
                secret: "s",
                base_url: &base_url,
                child_cell: &child_cell,
                announce_timeout: Duration::from_millis(400),
            };
            let result = start_process(params);
            assert!(result.is_err(), "a silent child must fail the launch");
            assert!(
                child_cell.lock().expect("cell").is_none(),
                "the timed-out child must be killed, not left half-configured"
            );
            assert!(
                base_url.lock().expect("url").is_none(),
                "no announcement means no base url"
            );
            std::fs::remove_dir_all(&data_dir).ok();
        }

        #[test]
        fn announcement_within_timeout_publishes_the_url() {
            let data_dir = temp_dir();
            let base_url = Arc::new(Mutex::new(None));
            let child_cell: Arc<Mutex<Option<std::process::Child>>> = Arc::new(Mutex::new(None));
            let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
            let addr = listener.local_addr().expect("addr");
            drop(listener); // just need a free port to announce
            let params = LaunchParams {
                name: "test-core",
                binary: std::path::Path::new("sh"),
                args: &[
                    "-c",
                    &format!("printf 'LISTENING http://{addr}\\n'; sleep 30"),
                ],
                data_dir: &data_dir,
                db_file: "test.db",
                secret: "s",
                base_url: &base_url,
                child_cell: &child_cell,
                announce_timeout: Duration::from_secs(5),
            };
            let result = start_process(params);
            assert!(result.is_ok(), "announcing child must start: {result:?}");
            assert_eq!(
                base_url.lock().expect("url").as_deref(),
                Some(format!("http://{addr}").as_str())
            );
            // Kill the sleeper directly; no graceful URL means Drop's kill
            // fallback handles a real ManagedProcess.
            kill_child(&child_cell);
            std::fs::remove_dir_all(&data_dir).ok();
        }
    }
}
