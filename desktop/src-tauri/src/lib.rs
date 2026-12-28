//! FrescoKit as a desktop app (DECISIONS.md D111).
//!
//! A small Rust shell around the platform: it starts the platform's own server on the Node.js the app
//! bundles (a sidecar), shows a splash meanwhile, then opens the platform's address in the window: the
//! very screens the browser shows, so the app and the web version are the same. Links to other sites
//! open in the browser. Closing the app asks the server to stop what it runs (projects, the local
//! database), then ends it. Updates come from the GitHub releases (the updater plugin), checked from
//! the platform's Settings.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{
    Listener, Manager, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

/// The fixed port first: the platform keeps its choices (theme, language, layout) per address, and a
/// new port at every launch would forget them.
const PREFERRED_PORT: u16 = 4472;

#[derive(Default)]
struct Server {
    child: Mutex<Option<CommandChild>>,
    /// The platform's address and this launch's token, once it answers.
    address: Mutex<Option<(u16, String)>>,
    /// Whether the page took up the last × (D202).
    heard: AtomicBool,
}

fn free_port() -> u16 {
    TcpListener::bind(("127.0.0.1", PREFERRED_PORT))
        .or_else(|_| TcpListener::bind(("127.0.0.1", 0)))
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .unwrap_or(PREFERRED_PORT)
}

/// The address line the platform prints: `FrescoKit platform: http://localhost:4472/?token=…`.
fn platform_url(line: &str) -> Option<(u16, String, String)> {
    let start = line.find("http://localhost:")?;
    let url = line[start..].trim();
    let parsed = Url::parse(url).ok()?;
    let token = parsed
        .query_pairs()
        .find(|(k, _)| k == "token")?
        .1
        .to_string();
    Some((parsed.port()?, token, url.to_string()))
}

/// Asks the platform to stop what it runs and end. It answers once all of it has stopped, the database too (D202).
fn quit_server(port: u16, token: &str) {
    if let Ok(mut s) =
        TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_secs(2))
    {
        let _ = s.set_read_timeout(Some(Duration::from_secs(30)));
        let req = format!(
            "POST /api/quit HTTP/1.1\r\nHost: localhost:{port}\r\nAuthorization: Bearer {token}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        );
        if s.write_all(req.as_bytes()).is_ok() {
            let mut out = Vec::new();
            let _ = s.read_to_end(&mut out);
        }
    }
}

fn show_failure(window: &WebviewWindow, text: &str) {
    // the platform's own bar is not there to close the window with
    let _ = window.set_decorations(true);
    let text = serde_json::to_string(text).unwrap_or_default();
    let _ = window.eval(&format!("window.fkFailed && window.fkFailed({text})"));
}

/// Windows hands the app's folder as an extended-length path (\\?\C:\…), which Node 22 cannot
/// start a script from (EISDIR on "C:"): give Node the plain path.
fn plain_path(p: PathBuf) -> PathBuf {
    let s = p.to_string_lossy().into_owned();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        p
    }
}

/// What the platform's own pages may ask of the app (updates, the folder picker, system notifications (D136), opening links,
/// restarting, a window for a preview), granted to its address only once its port is known (D115):
/// pages previewed in the Atelier's browser run on other local ports and get none of it.
fn grant_platform(app: &tauri::AppHandle, port: u16) {
    let capability = tauri::ipc::CapabilityBuilder::new("platform")
        .window("main")
        .remote(format!("http://localhost:{port}/*"))
        .remote(format!("http://127.0.0.1:{port}/*"))
        .permission("core:default")
        .permission("updater:default")
        .permission("dialog:allow-open")
        .permission("notification:default")
        .permission("process:allow-restart")
        .permission("opener:allow-open-url")
        .permission("core:webview:allow-create-webview-window")
        .permission("core:window:allow-create")
        // the page asks before the window closes while an AI is at work, then closes it (D202)
        .permission("core:window:allow-destroy")
        // its bar is the page's own (D203)
        .permission("core:window:allow-close")
        .permission("core:window:allow-minimize")
        .permission("core:window:allow-toggle-maximize")
        .permission("core:window:allow-start-dragging");
    let _ = app.add_capability(capability);
}

/// How long the splash shows at the least (D116), so its animation plays through.
const SPLASH: std::time::Duration = std::time::Duration::from_secs(3);

fn start_server(app: &tauri::AppHandle) -> Result<(), String> {
    let window = app.get_webview_window("main").ok_or("no window")?;
    let runtime = plain_path(
        app.path()
            .resource_dir()
            .map_err(|e| e.to_string())?
            .join("runtime"),
    );
    let main = runtime
        .join("apps")
        .join("platform")
        .join("dist")
        .join("server")
        .join("main.js");
    if !main.exists() {
        return Err(format!(
            "The platform's files are missing ({}).",
            main.display()
        ));
    }
    let port = free_port();
    let (mut events, child) = app
        .shell()
        .sidecar("node")
        .map_err(|e| e.to_string())?
        .args([main.to_string_lossy().to_string()])
        .current_dir(&runtime)
        .env("PLATFORM_PORT", port.to_string())
        .env("FRESCOKIT_DESKTOP", "1")
        .env("FORCE_COLOR", "0")
        .spawn()
        .map_err(|e| e.to_string())?;
    app.state::<Server>().child.lock().unwrap().replace(child);

    // slow to start, or stuck: the splash gets the system's bar, to be moved or closed with (D203)
    let slow = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(15));
        if slow.state::<Server>().address.lock().unwrap().is_none() {
            if let Some(w) = slow.get_webview_window("main") {
                let _ = w.set_decorations(true);
            }
        }
    });

    let handle = app.clone();
    let started = std::time::Instant::now();
    tauri::async_runtime::spawn(async move {
        let mut opened = false;
        let mut said = String::new();
        while let Some(event) = events.recv().await {
            match event {
                CommandEvent::Stdout(bytes) | CommandEvent::Stderr(bytes) => {
                    let text = String::from_utf8_lossy(&bytes).to_string();
                    for line in text.lines() {
                        if !opened {
                            if let Some((port, token, url)) = platform_url(line) {
                                opened = true;
                                handle
                                    .state::<Server>()
                                    .address
                                    .lock()
                                    .unwrap()
                                    .replace((port, token));
                                grant_platform(&handle, port);
                                // the splash stays at least three seconds (D116), then the platform
                                let wait = SPLASH.saturating_sub(started.elapsed());
                                let window = handle.get_webview_window("main");
                                std::thread::spawn(move || {
                                    std::thread::sleep(wait);
                                    if let (Some(w), Ok(u)) = (window, Url::parse(&url)) {
                                        let _ = w.set_decorations(false);
                                        let _ = w.navigate(u);
                                    }
                                });
                            } else if said.len() < 4000 {
                                said.push_str(line);
                                said.push('\n');
                            }
                        }
                    }
                }
                CommandEvent::Terminated(status) => {
                    if opened {
                        // the page may not come back: the window keeps a way to be moved and closed (D203)
                        if let Some(w) = handle.get_webview_window("main") {
                            let _ = w.set_decorations(true);
                        }
                    } else {
                        if let Some(w) = handle.get_webview_window("main") {
                            let code = status.code.map(|c| c.to_string()).unwrap_or_default();
                            show_failure(
                                &w,
                                &format!("FrescoKit could not start (exit {code}).\n{said}"),
                            );
                        }
                    }
                    break;
                }
                _ => {}
            }
        }
    });
    let _ = window;
    Ok(())
}

/// Links to other sites open in the browser; the platform's own pages stay in the window.
fn is_platform(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && matches!(url.host_str(), Some("localhost") | Some("127.0.0.1"))
        || matches!(url.scheme(), "tauri" | "asset" | "about" | "data" | "blob")
        || url.host_str() == Some("tauri.localhost")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // a second launch brings the open window forward instead of starting another server
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Server::default())
        .setup(|app| {
            let handle = app.handle().clone();
            let opener = handle.clone();
            let hears = handle.clone();
            app.listen_any("close-heard", move |_| {
                hears.state::<Server>().heard.store(true, Ordering::SeqCst);
            });
            // the window: the splash first, then the platform; it only ever shows the platform, anything
            // else (a link to another site) opens in the browser
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("FrescoKit")
                .inner_size(1440.0, 900.0)
                .min_inner_size(960.0, 600.0)
                .center()
                // no system title bar: the platform draws its own (D203)
                .decorations(false)
                .on_navigation(move |url| {
                    if is_platform(url) {
                        true
                    } else {
                        let _ = opener.opener().open_url(url.as_str(), None::<&str>);
                        false
                    }
                })
                .build()?;
            if let Err(e) = start_server(&handle) {
                if let Some(w) = handle.get_webview_window("main") {
                    show_failure(&w, &e);
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("FrescoKit could not start")
        .run(|app, event| {
            if let RunEvent::WindowEvent { label, event, .. } = &event {
                if label == "main" {
                    match event {
                        // the page asks before it closes on an AI at work (D202), and closes the window itself.
                        // One that is gone or hangs would leave the × dead: the window closes without it
                        WindowEvent::CloseRequested { .. } => {
                            app.state::<Server>().heard.store(false, Ordering::SeqCst);
                            let app = app.clone();
                            std::thread::spawn(move || {
                                std::thread::sleep(Duration::from_secs(4));
                                if !app.state::<Server>().heard.load(Ordering::SeqCst) {
                                    if let Some(w) = app.get_webview_window("main") {
                                        let _ = w.destroy();
                                    }
                                }
                            });
                        }
                        // a preview in its own window does not keep the app, and its AIs, running unseen
                        WindowEvent::Destroyed => app.exit(0),
                        _ => {}
                    }
                }
            }
            if let RunEvent::Exit = event {
                let state = app.state::<Server>();
                let address = state.address.lock().unwrap().clone();
                if let Some((port, token)) = address {
                    quit_server(port, &token);
                }
                let child = state.child.lock().unwrap().take();
                if let Some(child) = child {
                    let _ = child.kill();
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::plain_path;
    use std::path::PathBuf;

    #[test]
    fn node_gets_plain_windows_paths() {
        let p = |s: &str| plain_path(PathBuf::from(s)).to_string_lossy().into_owned();
        assert_eq!(
            p(r"\\?\C:\Users\a\FrescoKit\runtime"),
            r"C:\Users\a\FrescoKit\runtime"
        );
        assert_eq!(
            p(r"\\?\UNC\server\share\runtime"),
            r"\\server\share\runtime"
        );
        assert_eq!(p(r"C:\plain\runtime"), r"C:\plain\runtime");
    }
}
