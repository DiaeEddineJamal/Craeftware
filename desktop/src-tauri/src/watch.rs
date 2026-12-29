//! What the shell keeps of its server (D205): a log, with secrets hidden, and whether to start it again when it
//! ends. The standard library only, so it is tested by itself:
//! `rustc --edition 2021 --test watch.rs -o <a temporary folder>/watch-test.exe`

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// One file at the most; with the one before it, 2 MB in all.
const FILE_MAX: u64 = 1_000_000;
const LINE_MAX: usize = 8_000;

/// `server.log`, and `server.old.log` before it. No error is told: a full disk must not stop the app.
#[derive(Default)]
pub struct Log {
    dir: PathBuf,
    writing: Mutex<()>,
}

impl Log {
    pub fn new(dir: PathBuf) -> Self {
        Log {
            dir,
            ..Default::default()
        }
    }

    pub fn file(&self) -> PathBuf {
        self.dir.join("server.log")
    }

    /// Adds a line as it is given: what the server says goes through `Mask` first.
    pub fn line(&self, text: &str) {
        let _one = self.writing.lock();
        let line = format!("{} {}\n", utc(SystemTime::now()), first(text, LINE_MAX));
        let file = self.file();
        let _ = fs::create_dir_all(&self.dir);
        if fs::metadata(&file).is_ok_and(|m| m.len() + line.len() as u64 > FILE_MAX) {
            let old = self.dir.join("server.old.log");
            let _ = fs::remove_file(&old);
            let _ = fs::rename(&file, &old);
        }
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&file) {
            let _ = f.write_all(line.as_bytes());
        }
    }
}

/// The last place at or before `at` where a text can be cut: inside a letter, a cut would end the app.
fn edge(text: &str, at: usize) -> usize {
    (0..=at.min(text.len()))
        .rev()
        .find(|i| text.is_char_boundary(*i))
        .unwrap_or(0)
}

fn first(text: &str, max: usize) -> &str {
    text.get(..edge(text, max)).unwrap_or_default()
}

/// Keeps the end of a text: its last `max` bytes, a letter not cut.
pub fn keep_last(text: &mut String, max: usize) {
    let from = edge(text, text.len().saturating_sub(max));
    text.drain(..from);
}

/// `2026-12-28T09:05:07Z`; the date from the days since 1970 (Howard Hinnant's civil_from_days).
fn utc(at: SystemTime) -> String {
    let s = at.duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
    let z = s / 86_400 + 719_468;
    let (era, doe) = (z / 146_097, z % 146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + u64::from(month <= 2);
    let (h, m, s) = (s / 3_600 % 24, s / 60 % 60, s % 60);
    format!("{year:04}-{month:02}-{day:02}T{h:02}:{m:02}:{s:02}Z")
}

/// Hides the secrets of known shapes, as apps/platform/src/workspace/secrets.ts finds them: another shape passes.
#[derive(Default)]
pub struct Mask {
    /// The lines a private key may still take: one that never ends must not hide the rest of the log.
    key: u8,
}

impl Mask {
    pub fn line(&mut self, line: &str) -> String {
        if self.key > 0 {
            self.key = if line.contains("-----END ") { 0 } else { self.key - 1 };
            return "***".into();
        }
        let ends = line.contains("-----END ");
        let line = hide(first(line, LINE_MAX), private_key);
        if line.contains("-----BEGIN ***") && !ends {
            self.key = 120;
        }
        [address, bearer, named, key]
            .into_iter()
            .fold(line, |l, what| hide(&l, what))
    }
}

/// From where to where a secret stands in a text.
type Span = Option<(usize, usize)>;

/// Puts `***` in place of each secret `next` finds.
fn hide(line: &str, next: fn(&str) -> Span) -> String {
    let (mut out, mut rest) = (String::new(), line);
    while let Some((from, to)) = next(rest) {
        let (Some(before), Some(after)) = (rest.get(..from), rest.get(to..)) else {
            break;
        };
        out.push_str(before);
        out.push_str("***");
        rest = after;
    }
    out + rest
}

/// The end of what starts at `from`: the first character `stop` knows, else the end of the text.
fn until(text: &str, from: usize, stop: impl Fn(char) -> bool) -> usize {
    text.get(from..)
        .and_then(|t| t.find(stop))
        .map_or(text.len(), |n| from + n)
}

fn private_key(line: &str) -> Span {
    let at = line.find("-----BEGIN ")?;
    if !line.get(at..)?.contains("PRIVATE KEY-----") {
        return None;
    }
    let from = at + "-----BEGIN ".len();
    let end = line.get(from..)?.find("-----END ");
    Some((from, end.map_or(line.len(), |n| from + n)))
}

/// `user:password` in the address of a database or a service.
fn address(line: &str) -> Span {
    line.match_indices("://").find_map(|(i, _)| {
        let from = i + 3;
        let host = until(line, from, |c| c.is_whitespace() || c == '/');
        let to = from + line.get(from..host)?.rfind('@')?;
        // hidden already: "***" holds no ":"
        line.get(from..to)?.contains(':').then_some((from, to))
    })
}

fn bearer(line: &str) -> Span {
    let low = line.to_ascii_lowercase();
    low.match_indices("bearer ").find_map(|(i, _)| {
        let from = i + 7;
        let to = until(line, from, |c| c.is_whitespace() || "\"',;\\".contains(c));
        (to > from).then_some((from, to))
    })
}

/// `PASSWORD=…`, `"api_key": "…"`, `?token=…`: what follows a name that ends like one of these. The last is the
/// platform's own cookie.
fn named(line: &str) -> Span {
    const NAMES: [&str; 9] = [
        "password",
        "passwd",
        "mot_de_passe",
        "secret",
        "token",
        "api_key",
        "api-key",
        "apikey",
        "fk_platform",
    ];
    let low = line.to_ascii_lowercase();
    let quote = |c: char| "\"'\\".contains(c);
    NAMES
        .iter()
        .flat_map(|name| low.match_indices(name).map(|(i, _)| i + name.len()))
        .filter_map(|end| {
            let after = line.get(end..)?.trim_start_matches(quote).trim_start();
            let value = after.strip_prefix(['=', ':'])?.trim_start();
            let bare = value.trim_start_matches(quote);
            let from = line.len() - bare.len();
            // in quotes, a value may hold spaces
            let open = line
                .get(..from)?
                .chars()
                .next_back()
                .filter(|c| "\"'".contains(*c));
            let to = until(line, from, |c| match open {
                Some(q) => c == q,
                None => c.is_whitespace() || "\"',;".contains(c),
            });
            (to > from).then_some((from, to))
        })
        .min()
}

/// The keys services give, by how they start, and how many characters follow at the least: fewer is a word
/// (`re_exports`).
fn key(line: &str) -> Span {
    const KEYS: [(&str, usize); 25] = [
        ("sk-", 20),
        ("sk_live_", 16),
        ("sk_test_", 16),
        ("rk_live_", 16),
        ("rk_test_", 16),
        ("whsec_", 16),
        ("ghp_", 30),
        ("gho_", 30),
        ("ghu_", 30),
        ("ghs_", 30),
        ("ghr_", 30),
        ("github_pat_", 30),
        ("glpat-", 16),
        ("xoxa-", 16),
        ("xoxb-", 16),
        ("xoxp-", 16),
        ("xoxr-", 16),
        ("xoxs-", 16),
        ("AKIA", 16),
        ("AIza", 30),
        ("npm_", 30),
        ("re_", 20),
        ("sb_secret_", 16),
        ("napi_", 30),
        // a signed token (JWT): three parts with dots
        ("eyJ", 26),
    ];
    let of_word = |c: char| c.is_alphanumeric() || c == '_';
    let mut before = None;
    for (i, c) in line.char_indices() {
        let starts = !before.is_some_and(of_word);
        before = Some(c);
        if !starts {
            continue;
        }
        let rest = line.get(i..)?;
        for (prefix, least) in KEYS {
            if !rest.starts_with(prefix) {
                continue;
            }
            let from = i + prefix.len();
            let to = until(line, from, |c| {
                !(c.is_ascii_alphanumeric() || "_-".contains(c) || (c == '.' && prefix == "eyJ"))
            });
            if to - from >= least {
                return Some((i, to));
            }
        }
    }
    None
}

/// The line the server prints when it is asked to stop (apps/platform/server/main.ts), by the app or by an update.
pub const STOPPING: &str = "Craeftware is stopping";

/// What the app does when its server has ended.
#[derive(Debug, PartialEq)]
pub enum Next {
    Nothing,
    Again,
    /// The page with Restart, and its state.
    Page(&'static str),
}

/// `asked` is whether it was told to stop: an update then replaces its files, and a server started again would hold
/// them. `may` is asked only when there is a reason to start again, as each yes counts.
pub fn after_end(
    code: Option<i32>,
    opened: bool,
    closing: bool,
    asked: bool,
    may: impl FnOnce() -> bool,
) -> Next {
    if closing || asked {
        Next::Nothing
    } else if !opened {
        // it would fail the same way again
        Next::Page("failed")
    } else if code == Some(0) {
        Next::Nothing
    } else if may() {
        Next::Again
    } else {
        Next::Page("stopped")
    }
}

/// Twice in ten minutes: after that, something is wrong that starting again does not cure.
pub fn may_restart(ends: &mut Vec<Instant>, now: Instant) -> bool {
    ends.retain(|t| now.saturating_duration_since(*t) < Duration::from_secs(600));
    let may = ends.len() < 2;
    if may {
        ends.push(now);
    }
    may
}

#[cfg(test)]
mod tests {
    use super::*;

    fn masked(line: &str) -> String {
        Mask::default().line(line)
    }

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("fk-watch-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn a_line_is_added_with_its_time() {
        let dir = folder("line");
        let log = Log::new(dir.join("logs"));
        log.line("one");
        log.line("two");
        let text = fs::read_to_string(log.file()).unwrap();
        let lines: Vec<_> = text.lines().collect();
        assert_eq!(lines.len(), 2);
        assert!(lines[0].ends_with("Z one") && lines[1].ends_with("Z two"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn times() {
        let at = |s| utc(UNIX_EPOCH + Duration::from_secs(s));
        assert_eq!(at(0), "1970-01-01T00:00:00Z");
        assert_eq!(at(951_827_696), "2000-02-29T12:34:56Z");
        assert_eq!(at(1_798_761_599), "2026-12-31T23:59:59Z");
        assert_eq!(at(1_798_761_600), "2027-01-01T00:00:00Z");
    }

    #[test]
    fn two_files_at_the_most() {
        let dir = folder("size");
        let log = Log::new(dir.clone());
        for _ in 0..400 {
            log.line(&"é".repeat(6_000));
        }
        let mut sizes: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .map(|f| f.unwrap())
            .map(|f| (f.file_name().into_string().unwrap(), f.metadata().unwrap().len()))
            .collect();
        sizes.sort();
        assert_eq!(sizes.len(), 2);
        assert_eq!(sizes[0].0, "server.log");
        assert_eq!(sizes[1].0, "server.old.log");
        assert!(sizes.iter().all(|(_, n)| *n <= FILE_MAX));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_folder_that_cannot_be_made_is_no_trouble() {
        let file = folder("file");
        fs::write(&file, "a file, not a folder").unwrap();
        Log::new(file.join("logs")).line("lost");
        let _ = fs::remove_file(&file);
    }

    #[test]
    fn long_texts_are_cut_between_letters() {
        for text in ["é".repeat(9), "توقّف".repeat(3), "a😀b".repeat(4), String::new()] {
            for max in 0..text.len() + 2 {
                assert!(text.starts_with(first(&text, max)) && first(&text, max).len() <= max);
                let mut end = text.clone();
                keep_last(&mut end, max);
                assert!(text.ends_with(&end) && end.len() < max + 4);
            }
        }
    }

    #[test]
    fn secrets_are_hidden() {
        let long = "a1B2".repeat(10);
        for (line, want) in [
            ("GET /?token=abc HTTP/1.1".to_string(), "GET /?token=*** HTTP/1.1"),
            ("Authorization: Bearer x1".into(), "Authorization: Bearer ***"),
            ("  authorization: 'Bearer x1',".into(), "  authorization: 'Bearer ***',"),
            ("at postgresql://u:p@h/db now".into(), "at postgresql://***@h/db now"),
            ("redis://:pass@h:6379".into(), "redis://***@h:6379"),
            ("PASSWORD=hunter2 PORT=1".into(), "PASSWORD=*** PORT=1"),
            ("{ password: 'two words', a: 1 }".into(), "{ password: '***', a: 1 }"),
            (r#"{"apiKey": "x y", "b": 1}"#.into(), r#"{"apiKey": "***", "b": 1}"#),
            (r#"{\"secret\":\"x\",\"b\":1}"#.into(), r#"{\"secret\":\"***",\"b\":1}"#),
            ("mot_de_passe : été".into(), "mot_de_passe : ***"),
            ("Cookie: fk_platform=abc; a=b".into(), "Cookie: fk_platform=***; a=b"),
            (format!("key sk-ant-{long} end"), "key *** end"),
            (format!("(ghp_{long})"), "(***)"),
            (format!("é eyJ{long}.eyJ{long}.{long}!"), "é ***!"),
            (format!("token={long} token={long}"), "token=*** token=***"),
        ] {
            assert_eq!(masked(&line), want, "{line}");
        }
    }

    #[test]
    fn the_rest_is_left_as_it_is() {
        for line in [
            "    at Object.<anonymous> (C:\\Users\\é\\Craeftware\\runtime\\apps\\platform\\dist\\server\\main.js:12:5)",
            "    at file:///C:/app/node_modules/@tauri-apps/api/window.js:1:2",
            "Error: listen EADDRINUSE: address already in use 127.0.0.1:4472",
            "re_exports npm_config_cache sk-short task-sk-not xoxb-1 eyJ",
            "Unexpected token '}', and a password",
            "password=",
            "http://localhost:4472/@x",
            "توقّف",
            "",
        ] {
            assert_eq!(masked(line), line);
        }
    }

    #[test]
    fn a_private_key_is_hidden_to_its_end() {
        let mut mask = Mask::default();
        let mut say = |l: &str| mask.line(l);
        assert_eq!(say("k: -----BEGIN RSA PRIVATE KEY-----"), "k: -----BEGIN ***");
        assert_eq!(say("MIIEpAIBAAKCAQEA"), "***");
        assert_eq!(say("-----END RSA PRIVATE KEY-----"), "***");
        assert_eq!(say("after"), "after");
        let one = say(r"-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----");
        assert!(!one.contains("MIIE"));
        assert_eq!(say("after"), "after");
        // one that never ends
        say("-----BEGIN PRIVATE KEY-----");
        (0..120).for_each(|_| assert_eq!(say("x"), "***"));
        assert_eq!(say("after"), "after");
    }

    #[test]
    fn twice_in_ten_minutes() {
        let start = Instant::now();
        let at = |minutes: u64| start + Duration::from_secs(minutes * 60);
        let mut ends = Vec::new();
        assert!(may_restart(&mut ends, at(0)));
        assert!(may_restart(&mut ends, at(1)));
        assert!(!may_restart(&mut ends, at(2)));
        assert!(!may_restart(&mut ends, at(9)));
        assert!(may_restart(&mut ends, at(11)));
        assert!(may_restart(&mut ends, at(12)));
        assert!(!may_restart(&mut ends, at(13)));
    }

    #[test]
    fn what_follows_an_end() {
        let never = || -> bool { panic!("counted for nothing") };
        // the app closes, or the server was asked to stop: whatever its code
        for code in [Some(0), Some(1), None] {
            for opened in [true, false] {
                assert_eq!(after_end(code, opened, true, false, never), Next::Nothing);
                assert_eq!(after_end(code, opened, false, true, never), Next::Nothing);
            }
            assert_eq!(after_end(code, false, false, false, never), Next::Page("failed"));
        }
        assert_eq!(after_end(Some(0), true, false, false, never), Next::Nothing);
        for code in [Some(1), Some(-1073741819), None] {
            assert_eq!(after_end(code, true, false, false, || true), Next::Again);
            assert_eq!(after_end(code, true, false, false, || false), Next::Page("stopped"));
        }
    }
}
