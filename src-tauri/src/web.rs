//! Reading a web page the user pasted, for the Insights area to find insights in. Demian fetches the
//! one address itself and hands its text to a Claude run that has no tools, so no run ever fetches a
//! page of its own choosing (background runs can't use WebFetch: see src/claude.ts).

use std::sync::OnceLock;
use std::time::Duration;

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
        .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Demian")
        .build()
        .map_err(|e| e.to_string())?;
    Ok(CLIENT.get_or_init(|| built))
}

/// Whether the address is one to fetch: http or https only.
fn fetchable(url: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(url).map_err(|_| "That isn't a web address".to_string())?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed),
        _ => Err("Only http and https addresses can be read".to_string()),
    }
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
    let bytes = response.bytes().await.map_err(|e| e.to_string())?;
    let body = String::from_utf8_lossy(&bytes[..bytes.len().min(MOST)]).into_owned();
    Ok(Page { url, content_type, body })
}

#[cfg(test)]
mod tests {
    use super::fetchable;

    #[test]
    fn fetches_only_web_addresses() {
        assert!(fetchable("https://example.com/t/1").is_ok());
        assert!(fetchable("http://example.com").is_ok());
        assert!(fetchable("file:///etc/passwd").is_err());
        assert!(fetchable("not a url").is_err());
    }
}
