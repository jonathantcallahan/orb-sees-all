//! What Mochi's Firefox extension sends: text the user highlighted on a page, with the page's address
//! and title, to add as a user insight (see extensions/firefox and captureInsight in src/jobs). Mochi
//! listens on 127.0.0.1 only, and takes a request only when it carries the pairing key shown in
//! Settings and names this machine as its host. A web page can't send one: it can't set the key header
//! without a CORS preflight, which Mochi refuses, and a page reached through DNS rebinding names its
//! own host, not 127.0.0.1. What's taken goes to the page as the "insight-captured" event.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use tauri::{AppHandle, Emitter};

/// The port Mochi listens on; the extension sends to it.
pub const PORT: u16 = 47811;

/// The most a request's headers and body can be, in bytes.
const MOST_HEADERS: usize = 16 * 1024;
const MOST_BODY: usize = 64 * 1024;

/// The pairing key requests must carry, set by the page when it starts listening.
static KEY: Mutex<String> = Mutex::new(String::new());

/// Highlighted text, from a page, as the extension sends it.
#[derive(serde::Deserialize, serde::Serialize, Clone, Debug, PartialEq)]
pub struct Captured {
    pub text: String,
    pub url: String,
    #[serde(default)]
    pub title: String,
}

/// What a request comes to: its status and JSON reply, and the text to add when there's some.
#[derive(Debug, PartialEq)]
pub struct Answer {
    pub status: u16,
    pub body: String,
    pub captured: Option<Captured>,
}

fn answer(status: u16, body: &str) -> Answer {
    Answer { status, body: body.to_string(), captured: None }
}

/// Whether two keys are the same, taking as long whatever the first difference.
fn same_key(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

/// Whether the host a request names is this machine, on Mochi's port.
fn local_host(host: &str, port: u16) -> bool {
    host == format!("127.0.0.1:{port}") || host == format!("localhost:{port}")
}

/// Query parameters that sign someone in, grant access or track them, by name or name prefix.
const SECRET_PARAMS: [&str; 22] = [
    "token", "access_token", "id_token", "auth", "authorization", "key", "apikey", "api_key", "code", "session", "sessionid", "sid",
    "password", "pwd", "sig", "signature", "x-amz-", "x-goog-", "utm_", "fbclid", "gclid", "mc_eid",
];

/// A captured page's address without what shouldn't be kept: its fragment, and query parameters that
/// sign in, grant access or track (see SECRET_PARAMS). The rest of the query is kept, as some pages
/// are named by it.
fn kept_url(url: &str) -> String {
    let Ok(mut parsed) = reqwest::Url::parse(url) else { return url.to_string() };
    parsed.set_fragment(None);
    let _ = parsed.set_username("");
    let _ = parsed.set_password(None);
    let secret = |name: &str| {
        let name = name.to_ascii_lowercase();
        SECRET_PARAMS.iter().any(|p| if p.ends_with('-') || p.ends_with('_') { name.starts_with(p) } else { name == *p })
    };
    let kept: Vec<(String, String)> = parsed.query_pairs().filter(|(k, _)| !secret(k)).map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
    if kept.is_empty() {
        parsed.set_query(None);
    } else {
        parsed.query_pairs_mut().clear().extend_pairs(kept);
    }
    parsed.to_string()
}

/// A request's answer, from its method, path, host and key headers and body.
pub fn route(method: &str, path: &str, host: &str, given_key: &str, body: &[u8], key: &str, port: u16) -> Answer {
    if !local_host(host, port) {
        return answer(403, r#"{"error":"Not this machine"}"#);
    }
    if key.is_empty() || !same_key(given_key, key) {
        return answer(401, r#"{"error":"The pairing key isn't Mochi's"}"#);
    }
    match (method, path) {
        ("GET", "/ping") => answer(200, r#"{"ok":true,"app":"Mochi"}"#),
        ("POST", "/insight") => {
            let Ok(c) = serde_json::from_slice::<Captured>(body) else {
                return answer(400, r#"{"error":"That isn't an insight"}"#);
            };
            let text = c.text.trim();
            let url = c.url.trim();
            if text.is_empty() || text.chars().count() > 10_000 {
                return answer(400, r#"{"error":"Highlight some text first"}"#);
            }
            if !(url.starts_with("http://") || url.starts_with("https://")) || url.len() > 4_000 {
                return answer(400, r#"{"error":"The page has no web address"}"#);
            }
            let title: String = c.title.trim().chars().take(300).collect();
            Answer {
                status: 200,
                body: r#"{"ok":true}"#.to_string(),
                captured: Some(Captured { text: text.to_string(), url: kept_url(url), title }),
            }
        }
        _ => answer(404, r#"{"error":"Nothing here"}"#),
    }
}

fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        413 => "Payload Too Large",
        _ => "Error",
    }
}

fn reply(stream: &mut TcpStream, status: u16, body: &str) {
    let _ = write!(
        stream,
        "HTTP/1.1 {status} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        reason(status),
        body.len()
    );
}

fn handle(mut stream: TcpStream, app: &AppHandle) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let Ok(clone) = stream.try_clone() else { return };
    let mut reader = BufReader::new(clone);
    let mut line = String::new();
    if reader.read_line(&mut line).is_err() {
        return;
    }
    let mut parts = line.split_whitespace();
    let (method, path) = (parts.next().unwrap_or("").to_string(), parts.next().unwrap_or("").to_string());
    let (mut host, mut given_key, mut length, mut read) = (String::new(), String::new(), 0usize, line.len());
    loop {
        let mut header = String::new();
        match reader.read_line(&mut header) {
            Ok(0) | Err(_) => return,
            Ok(n) => read += n,
        }
        if read > MOST_HEADERS {
            return reply(&mut stream, 413, r#"{"error":"Too big"}"#);
        }
        let header = header.trim_end();
        if header.is_empty() {
            break;
        }
        if let Some((name, value)) = header.split_once(':') {
            match name.trim().to_ascii_lowercase().as_str() {
                "host" => host = value.trim().to_string(),
                // The extension before Mochi was renamed (from Demian) sends the key as X-Demian-Key.
                "x-mochi-key" | "x-demian-key" => given_key = value.trim().to_string(),
                "content-length" => length = value.trim().parse().unwrap_or(0),
                _ => {}
            }
        }
    }
    if length > MOST_BODY {
        return reply(&mut stream, 413, r#"{"error":"Too big"}"#);
    }
    let mut body = vec![0u8; length];
    if reader.read_exact(&mut body).is_err() {
        return;
    }
    let key = KEY.lock().map(|k| k.clone()).unwrap_or_default();
    let a = route(&method, &path, &host, &given_key, &body, &key, PORT);
    if let Some(c) = &a.captured {
        let _ = app.emit("insight-captured", c.clone());
    }
    reply(&mut stream, a.status, &a.body);
}

/// Starts listening for the extension, once; later calls only change the pairing key.
#[tauri::command]
pub fn start_capture(app: AppHandle, key: String) -> Result<(), String> {
    *KEY.lock().map_err(|e| e.to_string())? = key;
    static STARTED: OnceLock<Result<(), String>> = OnceLock::new();
    STARTED
        .get_or_init(|| {
            let listener = TcpListener::bind(("127.0.0.1", PORT)).map_err(|e| format!("Mochi couldn't listen for the Firefox extension on port {PORT}: {e}"))?;
            std::thread::spawn(move || {
                for stream in listener.incoming().flatten() {
                    handle(stream, &app);
                }
            });
            Ok(())
        })
        .clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOST: &str = "127.0.0.1:47811";
    const KEY: &str = "k3y";

    fn insight(body: &str) -> Answer {
        route("POST", "/insight", HOST, KEY, body.as_bytes(), KEY, PORT)
    }

    #[test]
    fn takes_an_insight_with_the_key() {
        let a = insight(r#"{"text":"  Refunds take weeks ","url":"https://example.com/t/1","title":"A thread"}"#);

        assert_eq!(a.status, 200);
        assert_eq!(a.captured, Some(Captured { text: "Refunds take weeks".into(), url: "https://example.com/t/1".into(), title: "A thread".into() }));
    }

    #[test]
    fn refuses_a_wrong_or_missing_key() {
        assert_eq!(route("POST", "/insight", HOST, "nope", b"{}", KEY, PORT).status, 401);
        assert_eq!(route("GET", "/ping", HOST, "", b"", KEY, PORT).status, 401);
        assert_eq!(route("GET", "/ping", HOST, "", b"", "", PORT).status, 401);
    }

    #[test]
    fn refuses_another_host() {
        assert_eq!(route("GET", "/ping", "evil.example:47811", KEY, b"", KEY, PORT).status, 403);
    }

    #[test]
    fn refuses_no_text_or_no_web_address() {
        assert_eq!(insight(r#"{"text":"  ","url":"https://example.com"}"#).status, 400);
        assert_eq!(insight(r#"{"text":"hi","url":"file:///x"}"#).status, 400);
        assert_eq!(insight("not json").status, 400);
    }

    #[test]
    fn keeps_no_sign_in_or_tracking_in_the_address() {
        assert_eq!(kept_url("https://news.example.com/item?id=12&utm_source=x&access_token=abc#c3"), "https://news.example.com/item?id=12");
        assert_eq!(kept_url("https://s3.example.com/f.pdf?X-Amz-Signature=s&X-Amz-Credential=c"), "https://s3.example.com/f.pdf");
        assert_eq!(kept_url("https://user:pw@example.com/a"), "https://example.com/a");
    }

    #[test]
    fn answers_a_ping() {
        assert_eq!(route("GET", "/ping", "localhost:47811", KEY, b"", KEY, PORT).status, 200);
    }
}
