//! The Telegram bot process.
//!
//! The handle lives here rather than in the interface, so it survives tab
//! changes and the bot can be stopped when the app quits. Only a process this
//! app started is ever signalled.

use std::io::{self, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::State;

const APP_ID: &str = "com.moeez.kendall";
const PORT: u16 = 3721;
const STOP_GRACE: Duration = Duration::from_millis(1500);
const PROBE_TIMEOUT: Duration = Duration::from_millis(500);

/// Mirrored by BotStatus in src/lib/native.ts.
#[derive(Serialize, Debug, PartialEq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub enum BotStatus {
    Stopped,
    Starting,
    Running,
    /// The bot we started ended on its own.
    Failed,
    /// A Kendall bot answers on the port, but this app didn't start it.
    External,
    /// Another program holds the port.
    PortInUse,
}

#[derive(Default)]
struct Process {
    child: Option<Child>,
    failed: bool,
}

impl Process {
    /// Whether our bot is running. Notices if it has ended.
    fn alive(&mut self) -> bool {
        let Some(child) = self.child.as_mut() else {
            return false;
        };
        if matches!(child.try_wait(), Ok(Some(_))) {
            self.child = None;
            self.failed = true;
        }
        self.child.is_some()
    }
}

pub struct Bot {
    port: u16,
    process: Mutex<Process>,
}

impl Default for Bot {
    fn default() -> Self {
        Self::on_port(PORT)
    }
}

impl Bot {
    fn on_port(port: u16) -> Self {
        Self {
            port,
            process: Mutex::default(),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Process> {
        self.process.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn status(&self) -> BotStatus {
        let (alive, failed) = {
            let mut process = self.lock();
            (process.alive(), process.failed)
        };
        match (alive, probe(self.port)) {
            (true, Probe::Bot) => BotStatus::Running,
            (true, _) => BotStatus::Starting,
            (false, Probe::Bot) => BotStatus::External,
            (false, Probe::Other) => BotStatus::PortInUse,
            (false, Probe::Free) if failed => BotStatus::Failed,
            (false, Probe::Free) => BotStatus::Stopped,
        }
    }

    fn start(&self, command: &mut Command) -> Result<(), String> {
        let mut process = self.lock();
        if process.alive() {
            return Ok(());
        }
        if probe(self.port) != Probe::Free {
            return Err(format!(
                "Port {} is in use by something Kendall didn't start.",
                self.port
            ));
        }
        process.failed = false;
        let child = command.spawn().map_err(|e| match e.kind() {
            io::ErrorKind::NotFound => "The bot needs Node.js, which wasn't found.".to_string(),
            _ => format!("The bot couldn't start: {e}"),
        })?;
        process.child = Some(child);
        Ok(())
    }

    /// Stops the bot if this app started one, and waits until it has ended.
    pub fn stop(&self) {
        let mut process = self.lock();
        process.failed = false;
        let Some(mut child) = process.child.take() else {
            return;
        };
        ask_to_quit(&mut child);
        let deadline = Instant::now() + STOP_GRACE;
        while Instant::now() < deadline {
            if matches!(child.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[cfg(unix)]
fn ask_to_quit(child: &mut Child) {
    // A process that has ended but isn't reaped keeps its id, so while try_wait
    // says it is running the id can't belong to anything else.
    if matches!(child.try_wait(), Ok(None)) {
        // SAFETY: kill has no memory safety requirements.
        unsafe { libc::kill(child.id() as libc::pid_t, libc::SIGTERM) };
    }
}

#[cfg(not(unix))]
fn ask_to_quit(child: &mut Child) {
    let _ = child.kill();
}

#[derive(PartialEq)]
enum Probe {
    Free,
    Bot,
    Other,
}

fn probe(port: u16) -> Probe {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, PROBE_TIMEOUT) else {
        return Probe::Free;
    };
    let mut response = Vec::new();
    let _ = stream.set_read_timeout(Some(PROBE_TIMEOUT));
    let _ = stream.set_write_timeout(Some(PROBE_TIMEOUT));
    let request = "GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n";
    if stream.write_all(request.as_bytes()).is_ok() {
        let _ = stream.take(4096).read_to_end(&mut response);
    }
    let response = String::from_utf8_lossy(&response);
    if response.starts_with("HTTP/1.1 200") && response.contains(r#""status":"running""#) {
        Probe::Bot
    } else {
        Probe::Other
    }
}

// ── Commands ──

fn script_path() -> Result<PathBuf, String> {
    Ok(Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .ok_or("could not resolve project root")?
        .join("server")
        .join("index.js"))
}

#[tauri::command]
pub fn server_script_path() -> Result<String, String> {
    Ok(script_path()?.to_string_lossy().into_owned())
}

#[tauri::command(async)]
pub fn bot_status(bot: State<'_, Bot>) -> BotStatus {
    bot.status()
}

#[tauri::command(async)]
pub fn start_bot(bot: State<'_, Bot>) -> Result<(), String> {
    let script = script_path()?;
    if !script.is_file() {
        return Err("The Telegram bot isn't included in this version of Kendall.".into());
    }
    // The bot reads its token, user id and AI settings from Kendall's database.
    bot.start(
        Command::new("node")
            .arg(script)
            .env("KENDALL_APP_ID", APP_ID)
            .env("STATUS_PORT", PORT.to_string()),
    )
}

#[tauri::command(async)]
pub fn stop_bot(bot: State<'_, Bot>) {
    bot.stop();
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::net::TcpListener;

    fn free_port() -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.local_addr().unwrap().port()
    }

    fn exists(pid: u32) -> bool {
        // SAFETY: signal 0 only checks that the process exists.
        unsafe { libc::kill(pid as libc::pid_t, 0) == 0 }
    }

    fn pid(bot: &Bot) -> u32 {
        bot.lock().child.as_ref().unwrap().id()
    }

    #[test]
    fn starts_once_and_stops() {
        let bot = Bot::on_port(free_port());
        assert_eq!(bot.status(), BotStatus::Stopped);
        bot.start(Command::new("sleep").arg("60")).unwrap();
        let first = pid(&bot);
        bot.start(Command::new("sleep").arg("60")).unwrap();
        assert_eq!(pid(&bot), first);
        assert_eq!(bot.status(), BotStatus::Starting);
        bot.stop();
        assert!(!exists(first));
        assert_eq!(bot.status(), BotStatus::Stopped);
    }

    #[test]
    fn force_quits_a_bot_that_ignores_the_request() {
        let bot = Bot::on_port(free_port());
        bot.start(Command::new("sh").args(["-c", "trap '' TERM; while :; do sleep 0.1; done"]))
            .unwrap();
        let id = pid(&bot);
        std::thread::sleep(Duration::from_millis(300));
        bot.stop();
        assert!(!exists(id));
    }

    #[test]
    fn reports_a_bot_that_ends_by_itself() {
        let bot = Bot::on_port(free_port());
        bot.start(&mut Command::new("false")).unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while bot.status() == BotStatus::Starting && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert_eq!(bot.status(), BotStatus::Failed);
    }

    #[test]
    fn leaves_other_programs_on_the_port_alone() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let bot = Bot::on_port(listener.local_addr().unwrap().port());
        assert_eq!(bot.status(), BotStatus::PortInUse);
        assert!(bot.start(Command::new("sleep").arg("60")).is_err());
        assert!(bot.lock().child.is_none());
        bot.stop();
        assert_eq!(bot.status(), BotStatus::PortInUse);
    }

    #[test]
    fn recognises_a_healthy_bot() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let bot = Bot::on_port(listener.local_addr().unwrap().port());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let _ = stream.read(&mut [0; 1024]);
                let _ = stream.write_all(
                    b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n{\"status\":\"running\",\"port\":3721}",
                );
            }
        });
        assert_eq!(bot.status(), BotStatus::External);
        bot.lock().child = Some(Command::new("sleep").arg("60").spawn().unwrap());
        assert_eq!(bot.status(), BotStatus::Running);
        bot.stop();
        assert_eq!(bot.status(), BotStatus::External);
    }
}
