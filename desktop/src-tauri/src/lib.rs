//! Cræftware as a desktop app (DECISIONS.md D111, D215).
//!
//! A small Rust shell around the platform: it starts the platform's own server on the Node.js the app
//! bundles (a sidecar), shows a splash meanwhile, then opens the platform's address in the window: the
//! very screens the browser shows, so the app and the web version are the same. Links to other sites
//! open in the browser. Closing the app asks the server to stop what it runs (projects, the local
//! database), then ends it. Updates come from the GitHub releases (the updater plugin), checked from
//! the platform's Settings. A server that ends by itself is started again, twice at the most in ten minutes;
//! after that the splash says so, with Restart (D205, watch.rs). When the person chose it, closing the window
//! leaves the app beside the clock, with its server and its AIs at work (D210).

mod old_names;
mod watch;

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU16, AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::menu::MenuBuilder;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Listener, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

use watch::{after_end, keep_last, may_restart, Log, Mask, Next, STOPPING};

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
    log: Log,
    /// The port of the last address, 0 before the first.
    port: AtomicU16,
    /// Which start this is: what waits for one leaves the next alone.
    start: AtomicU32,
    /// The app is closing: no server starts any more.
    closing: AtomicBool,
    /// When the server was started again by itself (D205).
    ends: Mutex<Vec<Instant>>,
}

impl Server {
    /// Whether this start is the last one, and its server `up` or not yet.
    fn still(&self, start: u32, up: bool) -> bool {
        self.start.load(Ordering::SeqCst) == start && self.address.lock().unwrap().is_some() == up
    }
}

/// The port used before, else the fixed one, else any.
fn free_port(last: u16) -> u16 {
    let last = if last == 0 { PREFERRED_PORT } else { last };
    [last, PREFERRED_PORT, 0]
        .into_iter()
        .find_map(|p| TcpListener::bind(("127.0.0.1", p)).ok()?.local_addr().ok())
        .map_or(PREFERRED_PORT, |a| a.port())
}

/// The address line the platform prints: `Craeftware platform: http://localhost:4472/?token=…`.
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

/// Where the app's own page is, the splash (`tauri dev` serves it at an address of its own).
fn splash(app: &tauri::AppHandle) -> Option<Url> {
    let dev = app.config().build.dev_url.clone();
    dev.filter(|_| tauri::is_dev()).or_else(|| {
        Url::parse(if cfg!(windows) {
            "http://tauri.localhost/"
        } else {
            "tauri://localhost/"
        })
        .ok()
    })
}

/// The splash says that the server `stopped` or `failed` to start, with its last lines and Restart (D205).
fn show_page(app: &tauri::AppHandle, state: &str, said: &str) {
    if let (Some(w), Some(mut url)) = (app.get_webview_window("main"), splash(app)) {
        // the platform's own bar is not there to close the window with
        let _ = w.set_decorations(true);
        url.query_pairs_mut()
            .append_pair("state", state)
            .append_pair("said", said);
        let _ = w.navigate(url);
        // hidden beside the clock, nobody would know
        if !w.is_visible().unwrap_or(true) {
            show_window(app);
        }
    }
}

/// Restart, on that page: a new start, which may again start itself twice.
#[tauri::command(async)]
fn restart_server(app: tauri::AppHandle) {
    let server = app.state::<Server>();
    if server.child.lock().unwrap().is_some() {
        // reached by going back while the platform runs: it is shown again
        let port = server.address.lock().unwrap().as_ref().map(|(p, _)| *p);
        if let (Some(w), Some(p)) = (app.get_webview_window("main"), port) {
            if let Ok(url) = Url::parse(&format!("http://localhost:{p}/")) {
                let _ = w.set_decorations(false);
                let _ = w.navigate(url);
            }
        }
        return;
    }
    server.ends.lock().unwrap().clear();
    server.log.line("restart asked");
    if let (Some(w), Some(url)) = (app.get_webview_window("main"), splash(&app)) {
        let _ = w.navigate(url);
    }
    if let Err(e) = start_server(&app, None) {
        show_page(&app, "failed", &e);
    }
}

/// Shows the log in its folder; nothing when there is none.
#[tauri::command(async)]
fn show_log(app: tauri::AppHandle) {
    let _ = app
        .opener()
        .reveal_item_in_dir(app.state::<Server>().log.file());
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
const SPLASH: Duration = Duration::from_secs(3);

/// How much of what the server said last its page shows.
const SAID: usize = 4_000;

/// Starts the server and opens the platform once it answers. `keep` is the address of a server that ended by itself:
/// on the same port with the same token, the page in the window goes on as it was (D205).
fn start_server(app: &tauri::AppHandle, keep: Option<(u16, String)>) -> Result<(), String> {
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
    let server = app.state::<Server>();
    // held until the new one is in it: two never start together, and closing the app finds the last
    let mut child = server.child.lock().unwrap();
    if child.is_some() || server.closing.load(Ordering::SeqCst) {
        return Ok(());
    }
    let port = free_port(server.port.load(Ordering::SeqCst));
    let token = keep.filter(|(p, _)| *p == port).map(|(_, token)| token);
    let kept = token.is_some();
    server.log.line(&format!(
        "starting Craeftware {} on port {port}",
        app.package_info().version
    ));
    let (mut events, started) = app
        .shell()
        .sidecar("node")
        .map_err(|e| e.to_string())?
        .args([main.to_string_lossy().to_string()])
        .current_dir(&runtime)
        .env("PLATFORM_PORT", port.to_string())
        .env("CRAEFTWARE_DESKTOP", "1")
        // empty for a new one
        .env("CRAEFTWARE_TOKEN", token.unwrap_or_default())
        .env("FORCE_COLOR", "0")
        .spawn()
        .map_err(|e| e.to_string())?;
    child.replace(started);
    let start = server.start.fetch_add(1, Ordering::SeqCst) + 1;
    drop(child);

    // slow to start, or stuck: the splash gets the system's bar, to be moved or closed with (D203)
    let slow = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(15));
        if slow.state::<Server>().still(start, false) {
            if let Some(w) = slow.get_webview_window("main") {
                let _ = w.set_decorations(true);
            }
        }
    });

    let handle = app.clone();
    let began = Instant::now();
    tauri::async_runtime::spawn(async move {
        let mut opened = false;
        let mut asked = false;
        let mut code = None;
        let mut mask = Mask::default();
        let mut said = String::new();
        while let Some(event) = events.recv().await {
            let server = handle.state::<Server>();
            match event {
                CommandEvent::Stdout(bytes) | CommandEvent::Stderr(bytes) => {
                    for line in String::from_utf8_lossy(&bytes).lines() {
                        if !opened {
                            if let Some((port, token, url)) = platform_url(line) {
                                opened = true;
                                // the address holds the token: never in the log
                                server.log.line(&format!("ready on port {port}"));
                                server.address.lock().unwrap().replace((port, token));
                                if server.port.swap(port, Ordering::SeqCst) != port {
                                    grant_platform(&handle, port);
                                }
                                // the splash stays at least three seconds (D116) the first time
                                let wait = if start == 1 { SPLASH } else { Duration::ZERO };
                                let app = handle.clone();
                                std::thread::spawn(move || {
                                    std::thread::sleep(wait.saturating_sub(began.elapsed()));
                                    open_platform(&app, start, port, &url, kept);
                                });
                                continue;
                            }
                        }
                        asked = asked || line.trim() == STOPPING;
                        let line = mask.line(line.trim_end());
                        server.log.line(&line);
                        said.push_str(&line);
                        said.push('\n');
                        keep_last(&mut said, SAID);
                    }
                }
                CommandEvent::Error(e) => server.log.line(&format!("error: {e}")),
                CommandEvent::Terminated(status) => {
                    code = status.code;
                    break;
                }
                _ => {}
            }
        }
        // here without Terminated too, when its end could not be waited for
        server_ended(&handle, code, opened, asked, &said);
    });
    Ok(())
}

/// The platform in the window. A page that was there keeps its place: it only loads again, and one with unsaved text
/// asks first, on a server that answers.
fn open_platform(app: &tauri::AppHandle, start: u32, port: u16, url: &str, kept: bool) {
    // ended meanwhile: the window shows what became of it
    if !app.state::<Server>().still(start, true) {
        return;
    }
    if let (Some(w), Ok(url)) = (app.get_webview_window("main"), Url::parse(url)) {
        let _ = w.set_decorations(false);
        let there = kept
            && w.url()
                .is_ok_and(|u| u.host_str() == Some("localhost") && u.port() == Some(port));
        let _ = if there { w.reload() } else { w.navigate(url) };
    }
}

/// The server is gone: starts it again, says so on the splash, or leaves things as they are (watch.rs, D205).
fn server_ended(
    app: &tauri::AppHandle,
    code: Option<i32>,
    opened: bool,
    asked: bool,
    said: &str,
) {
    let server = app.state::<Server>();
    let address = server.address.lock().unwrap().take();
    server.child.lock().unwrap().take();
    let code_text = code.map_or("unknown".into(), |c| c.to_string());
    server.log.line(&format!("ended, exit code {code_text}"));
    let closing = server.closing.load(Ordering::SeqCst);
    if !closing {
        // the page may not come back: the window keeps a way to be moved and closed (D203)
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.set_decorations(true);
        }
    }
    let next = after_end(code, opened, closing, asked, || {
        may_restart(&mut server.ends.lock().unwrap(), Instant::now())
    });
    let said = format!("{said}exit code {code_text}");
    match next {
        Next::Nothing => {}
        Next::Again => {
            server.log.line("starting again by itself");
            if let Err(e) = start_server(app, address) {
                show_page(app, "failed", &e);
            }
        }
        Next::Page(state) => show_page(app, state, &said),
    }
}

/// The window as it was, in front; the icon beside the clock goes with it being hidden (D210).
fn show_window(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    if let Some(tray) = app.tray_by_id(TRAY) {
        let _ = tray.set_visible(false);
    }
}

const TRAY: &str = "main";

/// The window leaves, and everything else goes on (D210). The page asks for it, with the menu's words in its language.
fn to_tray(app: &tauri::AppHandle, open: &str, quit: &str) -> tauri::Result<()> {
    let menu = MenuBuilder::new(app)
        .text("open", open)
        .text("quit", quit)
        .build()?;
    if let Some(tray) = app.tray_by_id(TRAY) {
        tray.set_menu(Some(menu))?;
        tray.set_visible(true)?;
    } else {
        let mut tray = TrayIconBuilder::with_id(TRAY)
            .tooltip("Cræftware")
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_menu_event(|app, e| match e.id().as_ref() {
                "open" => show_window(app),
                "quit" => ask_quit(app),
                _ => {}
            })
            .on_tray_icon_event(|tray, e| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = e
                {
                    show_window(tray.app_handle());
                }
            });
        if let Some(icon) = app.default_window_icon() {
            tray = tray.icon(icon.clone());
        }
        tray.build(app)?;
    }
    // last: with no icon, the window would be out of reach
    if let Some(w) = app.get_webview_window("main") {
        w.hide()?;
    }
    Ok(())
}

/// Quit, beside the clock: the page asks when an AI is at work, as with the × (D202).
fn ask_quit(app: &tauri::AppHandle) {
    let gone = unheard(app);
    let _ = app.emit("quit-asked", ());
    close_unheard(app, gone);
}

/// Nothing heard yet; whether there is no server, so nothing at work to ask about (D205).
fn unheard(app: &tauri::AppHandle) -> bool {
    let server = app.state::<Server>();
    server.heard.store(false, Ordering::SeqCst);
    let gone = server.address.lock().unwrap().is_none();
    gone
}

/// Closes the window by itself when its page does not take the question up: gone, or it hangs.
fn close_unheard(app: &tauri::AppHandle, gone: bool) {
    let app = app.clone();
    std::thread::spawn(move || {
        if !gone {
            std::thread::sleep(Duration::from_secs(4));
        }
        if gone || !app.state::<Server>().heard.load(Ordering::SeqCst) {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.destroy();
            }
        }
    });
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
    old_names::move_window_data(&["LOCALAPPDATA", "APPDATA"].map(|v| std::env::var_os(v).map(PathBuf::from)));
    tauri::Builder::default()
        // a second launch brings the open window forward instead of starting another server
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_window(app);
        }))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![restart_server, show_log])
        .setup(|app| {
            let handle = app.handle().clone();
            // beside the platform's own data (apps/platform/server/home.ts)
            let home = std::env::var_os("CRAEFTWARE_HOME")
                .or_else(|| std::env::var_os("FRESCOKIT_HOME"))
                .map(PathBuf::from)
                .or_else(|| Some(old_names::home_in(&app.path().home_dir().ok()?)))
                .unwrap_or_default();
            app.manage(Server {
                log: Log::new(home.join("logs")),
                ..Default::default()
            });
            let opener = handle.clone();
            let hears = handle.clone();
            app.listen_any("close-heard", move |_| {
                hears.state::<Server>().heard.store(true, Ordering::SeqCst);
            });
            let hides = handle.clone();
            app.listen_any("to-tray", move |e| {
                let words: Vec<String> = serde_json::from_str(e.payload()).unwrap_or_default();
                let [open, quit] = [0, 1].map(|i| words.get(i).cloned().unwrap_or_default());
                let (open, quit) = if open.is_empty() || quit.is_empty() {
                    ("Open Cræftware".into(), "Quit".into())
                } else {
                    (open, quit)
                };
                let app = hides.clone();
                let _ = hides.run_on_main_thread(move || {
                    if let Err(e) = to_tray(&app, &open, &quit) {
                        // no icon: small in the task bar, and still there
                        app.state::<Server>().log.line(&format!("no tray icon: {e}"));
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.minimize();
                        }
                    }
                });
            });
            let shows = handle.clone();
            app.listen_any("from-tray", move |_| {
                let app = shows.clone();
                let _ = shows.run_on_main_thread(move || show_window(&app));
            });
            // the window: the splash first, then the platform; it only ever shows the platform, anything
            // else (a link to another site) opens in the browser
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Cræftware")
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
            if let Err(e) = start_server(&handle, None) {
                show_page(&handle, "failed", &e);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Craeftware could not start")
        .run(|app, event| {
            if let RunEvent::WindowEvent { label, event, .. } = &event {
                if label == "main" {
                    match event {
                        // the page asks before it closes on an AI at work (D202), and closes the window itself.
                        // One that is gone or hangs would leave the × dead: the window closes without it
                        WindowEvent::CloseRequested { .. } => {
                            let gone = unheard(app);
                            close_unheard(app, gone);
                        }
                        // a preview in its own window does not keep the app, and its AIs, running unseen
                        WindowEvent::Destroyed => app.exit(0),
                        _ => {}
                    }
                }
            }
            if let RunEvent::Exit = event {
                let state = app.state::<Server>();
                // first, so that the end of the server is not taken for a crash
                state.closing.store(true, Ordering::SeqCst);
                state.log.line("closing");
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
            p(r"\\?\C:\Users\a\Craeftware\runtime"),
            r"C:\Users\a\Craeftware\runtime"
        );
        assert_eq!(
            p(r"\\?\UNC\server\share\runtime"),
            r"\\server\share\runtime"
        );
        assert_eq!(p(r"C:\plain\runtime"), r"C:\plain\runtime");
    }
}
