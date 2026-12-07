//! Reading a web page the user pasted, for the Insights area to find insights in. Mochi fetches the
//! one address itself and hands its text to a Claude run that has no tools, so no run ever fetches a
//! page of its own choosing (background runs can't use WebFetch: see src/claude.ts). Only pages on the
//! public web are read, over https: never this computer or the network it's on.

use std::net::{IpAddr, SocketAddr, ToSocketAddrs};
use std::sync::OnceLock;
use std::time::Duration;

use reqwest::dns::{Addrs, Name, Resolve, Resolving};

type BoxError = Box<dyn std::error::Error + Send + Sync>;

/// The most redirects followed.
const MOST_REDIRECTS: usize = 5;

/// The most of a page that's read, in bytes; the rest is left off.
const MOST: usize = 3_000_000;

/// A page as fetched: where it ended up after redirects, what kind of content it is, and its body.
#[derive(serde::Serialize)]
pub struct Page {
    url: String,
    content_type: String,
    body: String,
}

fn client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(c) = CLIENT.get() {
        return Ok(c);
    }
    // As in jira.rs: reqwest's TLS has no crypto provider of its own.
    let _ = rustls::crypto::ring::default_provider().install_default();
    let built = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Mochi")
        .dns_resolver(PublicOnly)
        // Straight to the page: a proxy would look the name up itself, past PublicOnly.
        .no_proxy()
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= MOST_REDIRECTS {
                return attempt.error("The page redirected too many times");
            }
            match allowed(attempt.url()) {
                Ok(()) => attempt.follow(),
                Err(e) => attempt.error(e),
            }
        }))
        .build()
        .map_err(|e| e.to_string())?;
    Ok(CLIENT.get_or_init(|| built))
}

/// Whether an address is on the public internet: not this computer, its network, or a reserved range.
fn public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, ..] = v4.octets();
            !(v4.is_private()
                || v4.is_loopback()
                || v4.is_link_local()
                || v4.is_broadcast()
                || v4.is_documentation()
                || v4.is_unspecified()
                || v4.is_multicast()
                || a == 0
                || a >= 240
                || (a == 100 && (b & 0xc0) == 64)
                || (a == 198 && (b & 0xfe) == 18)
                || (a == 192 && b == 0))
        }
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return public(IpAddr::V4(v4));
            }
            let s = v6.segments();
            // NAT64 (64:ff9b::/96) carries an IPv4 address in its last 32 bits.
            if s[..6] == [0x64, 0xff9b, 0, 0, 0, 0] {
                return public(IpAddr::V4(std::net::Ipv4Addr::new((s[6] >> 8) as u8, s[6] as u8, (s[7] >> 8) as u8, s[7] as u8)));
            }
            !(v6.is_loopback() || v6.is_unspecified() || v6.is_multicast() || (s[0] & 0xfe00) == 0xfc00 || (s[0] & 0xffc0) == 0xfe80 || s[0] == 0x2001 && s[1] == 0xdb8)
        }
    }
}

/// Looks names up as the system does, keeping only public addresses, so no name can lead to this
/// computer or its network.
struct PublicOnly;

impl Resolve for PublicOnly {
    fn resolve(&self, name: Name) -> Resolving {
        let host = name.as_str().to_string();
        Box::pin(async move {
            let found = tauri::async_runtime::spawn_blocking(move || (host.as_str(), 0).to_socket_addrs().map(|a| a.collect::<Vec<SocketAddr>>()))
                .await
                .map_err(|e| -> BoxError { e.to_string().into() })??;
            let kept: Vec<SocketAddr> = found.into_iter().filter(|a| public(a.ip())).collect();
            if kept.is_empty() {
                return Err::<Addrs, BoxError>("Mochi reads only pages on the public web".into());
            }
            Ok(Box::new(kept.into_iter()) as Addrs)
        })
    }
}

/// Whether Mochi goes to an address: https, no sign-in in it, and not a private address.
fn allowed(url: &reqwest::Url) -> Result<(), String> {
    if url.scheme() != "https" {
        return Err("Only https pages can be read".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Leave the sign-in out of the address".into());
    }
    let host = url.host_str().unwrap_or("");
    if host.is_empty() {
        return Err("That isn't a web address".into());
    }
    if let Ok(ip) = host.trim_start_matches('[').trim_end_matches(']').parse::<IpAddr>() {
        if !public(ip) {
            return Err("Mochi reads only pages on the public web".into());
        }
    }
    Ok(())
}

/// The address to fetch: a web address, read over https.
fn fetchable(url: &str) -> Result<reqwest::Url, String> {
    let mut parsed = reqwest::Url::parse(url).map_err(|_| "That isn't a web address".to_string())?;
    match parsed.scheme() {
        "https" => {}
        "http" => parsed.set_scheme("https").map_err(|_| "That isn't a web address".to_string())?,
        _ => return Err("Only http and https addresses can be read".to_string()),
    }
    if parsed.port() == Some(80) {
        let _ = parsed.set_port(None);
    }
    allowed(&parsed)?;
    Ok(parsed)
}

#[tauri::command]
pub async fn fetch_page(url: String) -> Result<Page, String> {
    let parsed = fetchable(&url)?;
    let response = client()?.get(parsed).send().await.map_err(|e| e.to_string())?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("The page answered {}", status.as_u16()));
    }
    let url = response.url().to_string();
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    // Read only as much as is kept, however large the page says it is.
    let mut response = response;
    let mut bytes: Vec<u8> = Vec::new();
    while bytes.len() < MOST {
        match response.chunk().await.map_err(|e| e.to_string())? {
            Some(chunk) => bytes.extend_from_slice(&chunk[..chunk.len().min(MOST - bytes.len())]),
            None => break,
        }
    }
    let body = String::from_utf8_lossy(&bytes).into_owned();
    Ok(Page { url, content_type, body })
}

#[cfg(test)]
mod tests {
    use super::{fetchable, public};

    #[test]
    fn fetches_only_web_addresses() {
        assert!(fetchable("https://example.com/t/1").is_ok());
        assert!(fetchable("file:///etc/passwd").is_err());
        assert!(fetchable("not a url").is_err());
        assert!(fetchable("https://user:pw@example.com").is_err());
    }

    #[test]
    fn reads_http_addresses_over_https() {
        assert_eq!(fetchable("http://example.com/a").unwrap().as_str(), "https://example.com/a");
    }

    #[test]
    fn never_reads_this_computer_or_its_network() {
        for url in ["https://127.0.0.1:7070/", "https://10.0.0.5/", "https://192.168.1.1/", "https://169.254.169.254/latest", "https://[::1]/", "https://[fd00::1]/", "https://[::ffff:127.0.0.1]/", "https://0.0.0.0/"] {
            assert!(fetchable(url).is_err(), "{url}");
        }
    }

    #[test]
    fn knows_public_addresses_from_private_ones() {
        assert!(public("93.184.216.34".parse().unwrap()));
        assert!(public("2606:2800:220:1:248:1893:25c8:1946".parse().unwrap()));
        for ip in ["100.64.0.1", "172.16.0.1", "224.0.0.1", "255.255.255.255", "fe80::1", "64:ff9b::a00:1"] {
            assert!(!public(ip.parse().unwrap()), "{ip}");
        }
    }
}
