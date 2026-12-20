//! Pure, Tauri-free logic for StanPress Beyond.
//!
//! Everything in this module is unit-testable without a webview, a keyring
//! daemon, or the network: the Internet Archive upload request builder, the
//! MCP stdio JSON-RPC line framing, the Playground static-server path guard,
//! the file-backed secret store used on Android (and as a desktop fallback
//! when no OS keyring is reachable), and assorted sanitizers.

use std::collections::BTreeMap;
use std::path::{Component, Path, PathBuf};

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{Deserialize, Serialize};

#[derive(Debug, thiserror::Error)]
pub enum LogicError {
    #[error("invalid Internet Archive identifier: {0:?}")]
    InvalidIdentifier(String),
    #[error("invalid file name: {0:?}")]
    InvalidFileName(String),
    #[error("invalid secret key: {0:?}")]
    InvalidSecretKey(String),
    #[error("invalid header value for {0}: contains CR/LF or control characters")]
    InvalidHeaderValue(String),
    #[error("invalid JSON-RPC message: {0}")]
    InvalidJsonRpc(String),
    #[error("invalid URL: {0:?}")]
    InvalidUrl(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
}

pub type LogicResult<T> = Result<T, LogicError>;

// ---------------------------------------------------------------------------
// Percent encoding / decoding (RFC 3986 path-segment flavour)
// ---------------------------------------------------------------------------

fn is_unreserved(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~')
}

/// Percent-encode one URL path segment. `/` is encoded, so a file name can
/// never smuggle extra path segments into an upload URL.
pub fn percent_encode_segment(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for &b in input.as_bytes() {
        if is_unreserved(b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Percent-decode to bytes. Returns `None` on a malformed `%` escape.
/// `+` is *not* special in a path (it stays a literal plus).
pub fn percent_decode(input: &str) -> Option<Vec<u8>> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = (bytes[i + 1] as char).to_digit(16)?;
            let lo = (bytes[i + 2] as char).to_digit(16)?;
            out.push(((hi << 4) | lo) as u8);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    Some(out)
}

// ---------------------------------------------------------------------------
// Internet Archive
// ---------------------------------------------------------------------------

/// Sanitize a user-supplied string into a valid Internet Archive item
/// identifier: lowercase ASCII letters/digits plus `.`, `-`, `_`; must start
/// with an alphanumeric, be 5..=100 chars, and not contain `..`.
/// Invalid runs collapse to a single `-`. Errors instead of guessing when
/// nothing usable remains or the result is too short.
pub fn sanitize_ia_identifier(input: &str) -> LogicResult<String> {
    let mut out = String::new();
    let mut last_was_sep = true; // suppress leading separators
    for ch in input.trim().chars() {
        let c = ch.to_ascii_lowercase();
        if c.is_ascii_alphanumeric() || c == '.' || c == '_' {
            out.push(c);
            last_was_sep = false;
        } else if !last_was_sep {
            out.push('-');
            last_was_sep = true;
        }
    }
    while out.ends_with(['-', '.', '_']) {
        out.pop();
    }
    // IA rejects identifiers containing ".." and ones not starting alphanum.
    let out = out.replace("..", ".");
    let out = out.trim_start_matches(['.', '_', '-']).to_string();
    if out.len() < 5
        || out.len() > 100
        || !out
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphanumeric())
    {
        return Err(LogicError::InvalidIdentifier(input.to_string()));
    }
    Ok(out)
}

/// Validate (not rewrite) an identifier that is about to be used in a URL.
/// Stricter than [`sanitize_ia_identifier`]: anything needing rewriting is
/// rejected so uploads never silently land in a different item than asked.
pub fn validate_ia_identifier(input: &str) -> LogicResult<()> {
    let ok = (5..=100).contains(&input.len())
        && input
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && input
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '.' | '-' | '_'))
        && !input.contains("..")
        && !input.ends_with(['.', '-', '_']);
    if ok {
        Ok(())
    } else {
        Err(LogicError::InvalidIdentifier(input.to_string()))
    }
}

/// Validate a remote file name for an IA upload: a single path segment,
/// no separators, no NUL/control chars, not `.`/`..`.
pub fn validate_remote_filename(name: &str) -> LogicResult<()> {
    let ok = !name.is_empty()
        && name.len() <= 255
        && name != "."
        && name != ".."
        && !name
            .chars()
            .any(|c| c == '/' || c == '\\' || c.is_control());
    if ok {
        Ok(())
    } else {
        Err(LogicError::InvalidFileName(name.to_string()))
    }
}

/// A fully-built IA S3-like upload request (headers only; body is streamed
/// by the caller so large media never loads into RAM).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IaUploadRequest {
    pub method: &'static str,
    pub url: String,
    pub headers: Vec<(String, String)>,
}

/// Build the `PUT https://s3.us.archive.org/<identifier>/<file>` request.
///
/// `metadata` entries become `x-amz-meta-<key>` headers (keys are
/// lowercased and restricted to `[a-z0-9-]`; values must not contain CR/LF —
/// header-injection guard). `content_length`/`content_type` are optional
/// because reqwest can also derive them, but sending them explicitly is what
/// IA's S3 gateway expects for streamed bodies.
pub fn build_ia_upload_request(
    identifier: &str,
    remote_filename: &str,
    access_key: &str,
    secret_key: &str,
    metadata: &BTreeMap<String, String>,
    content_length: Option<u64>,
    content_type: Option<&str>,
) -> LogicResult<IaUploadRequest> {
    validate_ia_identifier(identifier)?;
    validate_remote_filename(remote_filename)?;
    if access_key.trim().is_empty() || secret_key.trim().is_empty() {
        return Err(LogicError::InvalidHeaderValue("Authorization".into()));
    }
    for (name, value) in [("access key", access_key), ("secret key", secret_key)] {
        if value.chars().any(|c| c.is_control() || c == ':') {
            return Err(LogicError::InvalidHeaderValue(name.into()));
        }
    }

    let url = format!(
        "https://s3.us.archive.org/{}/{}",
        percent_encode_segment(identifier),
        percent_encode_segment(remote_filename)
    );

    let mut headers = vec![
        (
            "Authorization".to_string(),
            format!("LOW {}:{}", access_key.trim(), secret_key.trim()),
        ),
        ("x-amz-auto-make-bucket".to_string(), "1".to_string()),
    ];
    if let Some(len) = content_length {
        headers.push(("Content-Length".to_string(), len.to_string()));
    }
    if let Some(ct) = content_type {
        if ct.chars().any(|c| c.is_control()) {
            return Err(LogicError::InvalidHeaderValue("Content-Type".into()));
        }
        headers.push(("Content-Type".to_string(), ct.to_string()));
    }
    for (key, value) in metadata {
        let key = key.trim().to_ascii_lowercase();
        if key.is_empty()
            || !key
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        {
            return Err(LogicError::InvalidHeaderValue(format!("x-amz-meta-{key}")));
        }
        if value
            .chars()
            .any(|c| c == '\r' || c == '\n' || (c.is_control() && c != '\t'))
        {
            return Err(LogicError::InvalidHeaderValue(format!("x-amz-meta-{key}")));
        }
        // Non-ASCII header values are uri()-encoded per IA's S3 convention
        // (decoded server-side); ASCII values go verbatim.
        let value = value.trim();
        let encoded = if value.is_ascii() {
            value.to_string()
        } else {
            format!("uri({})", percent_encode_segment(value))
        };
        headers.push((format!("x-amz-meta-{key}"), encoded));
    }

    Ok(IaUploadRequest {
        method: "PUT",
        url,
        headers,
    })
}

/// Public download/details URLs for an uploaded file (for the UI to show).
pub fn ia_public_urls(identifier: &str, remote_filename: &str) -> (String, String) {
    (
        format!(
            "https://archive.org/download/{}/{}",
            percent_encode_segment(identifier),
            percent_encode_segment(remote_filename)
        ),
        format!(
            "https://archive.org/details/{}",
            percent_encode_segment(identifier)
        ),
    )
}

/// Best-effort MIME type from a file extension (static table, no guessing
/// beyond well-known types; falls back to octet-stream).
pub fn content_type_for(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match ext.as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" | "map" => "application/json",
        "wasm" => "application/wasm",
        "php" => "application/x-httpd-php",
        "txt" | "md" => "text/plain; charset=utf-8",
        "xml" => "application/xml",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "ico" => "image/x-icon",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "wav" => "audio/wav",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "pdf" => "application/pdf",
        "zip" => "application/zip",
        "gz" => "application/gzip",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        _ => "application/octet-stream",
    }
}

/// Upload progress as a 0..=100 percentage; `total == 0` reports 100 only
/// once something was sent, else 0 (avoids NaN/div-by-zero in the UI).
pub fn progress_percent(sent: u64, total: u64) -> f64 {
    if total == 0 {
        return if sent == 0 { 0.0 } else { 100.0 };
    }
    ((sent.min(total) as f64 / total as f64) * 100.0).clamp(0.0, 100.0)
}

// ---------------------------------------------------------------------------
// MCP stdio JSON-RPC framing (newline-delimited JSON, one message per line)
// ---------------------------------------------------------------------------

/// Encode one JSON-RPC message as a single `\n`-terminated line.
/// The message must be a JSON object (MCP stdio transport requirement).
pub fn encode_jsonrpc_line(message: &serde_json::Value) -> LogicResult<String> {
    if !message.is_object() {
        return Err(LogicError::InvalidJsonRpc(
            "message must be a JSON object".into(),
        ));
    }
    let mut line = serde_json::to_string(message)?;
    // serde_json never emits raw newlines inside strings, but assert the
    // framing invariant rather than trusting it silently.
    debug_assert!(!line.contains('\n'));
    line.push('\n');
    Ok(line)
}

/// Decode one line received from an MCP server's stdout.
/// Blank lines yield `Ok(None)` (servers sometimes emit keep-alive newlines);
/// non-object JSON and malformed JSON are errors the caller can surface.
pub fn decode_jsonrpc_line(line: &str) -> LogicResult<Option<serde_json::Value>> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let value: serde_json::Value = serde_json::from_str(trimmed)
        .map_err(|e| LogicError::InvalidJsonRpc(format!("malformed JSON: {e}")))?;
    if !value.is_object() {
        return Err(LogicError::InvalidJsonRpc(
            "message must be a JSON object".into(),
        ));
    }
    Ok(Some(value))
}

/// Incremental splitter for a byte stream into complete lines. Handles
/// partial reads, `\r\n`, and a final unterminated line via [`Self::finish`].
#[derive(Debug, Default)]
pub struct LineBuffer {
    buf: Vec<u8>,
}

impl LineBuffer {
    pub fn new() -> Self {
        Self::default()
    }

    /// Feed bytes; returns every line completed by this chunk (without the
    /// terminator). Lines are lossy-UTF8 decoded — JSON-RPC is UTF-8, and a
    /// lossy replacement surfaces as a decode error downstream, not a panic.
    pub fn push(&mut self, chunk: &[u8]) -> Vec<String> {
        self.buf.extend_from_slice(chunk);
        let mut lines = Vec::new();
        while let Some(pos) = self.buf.iter().position(|&b| b == b'\n') {
            let mut line: Vec<u8> = self.buf.drain(..=pos).collect();
            line.pop(); // \n
            if line.last() == Some(&b'\r') {
                line.pop();
            }
            lines.push(String::from_utf8_lossy(&line).into_owned());
        }
        lines
    }

    /// Flush any unterminated remainder at EOF.
    pub fn finish(&mut self) -> Option<String> {
        if self.buf.is_empty() {
            return None;
        }
        let rest = std::mem::take(&mut self.buf);
        let rest = if rest.last() == Some(&b'\r') {
            &rest[..rest.len() - 1]
        } else {
            &rest[..]
        };
        if rest.is_empty() {
            None
        } else {
            Some(String::from_utf8_lossy(rest).into_owned())
        }
    }
}

// ---------------------------------------------------------------------------
// Playground static server: path guard + range parsing
// ---------------------------------------------------------------------------

/// Resolve a request path against the served root, refusing anything that
/// escapes it. Percent-decoding happens *before* component checks so
/// `%2e%2e%2f` cannot sneak past. Backslashes are treated as separators for
/// the check (Windows), query/fragment are stripped, and a directory or
/// empty path resolves to `index.html` inside it. Returns `None` for
/// traversal attempts, NUL bytes, malformed escapes, or non-UTF8 paths.
pub fn resolve_static_path(root: &Path, url_path: &str) -> Option<PathBuf> {
    let path_only = url_path.split(['?', '#']).next().unwrap_or("");
    let decoded = percent_decode(path_only)?;
    if decoded.contains(&0) {
        return None;
    }
    let decoded = String::from_utf8(decoded).ok()?;

    let mut resolved = root.to_path_buf();
    let mut pushed_any = false;
    for segment in decoded.split(['/', '\\']) {
        match segment {
            "" | "." => continue,
            ".." => return None,
            _ => {
                // A segment must be a single normal component.
                let seg_path = Path::new(segment);
                let mut comps = seg_path.components();
                match (comps.next(), comps.next()) {
                    (Some(Component::Normal(_)), None) => {}
                    _ => return None,
                }
                resolved.push(segment);
                pushed_any = true;
            }
        }
    }
    if !pushed_any || decoded.ends_with('/') || decoded.ends_with('\\') {
        resolved.push("index.html");
    }
    // Final lexical containment check (defense in depth).
    if !resolved.starts_with(root) {
        return None;
    }
    Some(resolved)
}

/// Map a Playground request path to an Android APK asset URI.
///
/// On Android Tauri stores `bundle.resources` inside the APK as assets:
/// `resource_dir()` returns the special prefix `asset://localhost/`, NOT a
/// filesystem path, so `Path::is_file()` on it is always false (the
/// v0.1.4 "no bundled Playground assets found" device bug). The loopback
/// static server therefore reads these files through the fs plugin
/// (`FsExt::fs().read`) using URIs built here. `prefix` is the asset
/// directory holding the bundle (e.g. `playground`); traversal is refused
/// by the same guard as the filesystem server.
pub fn android_asset_uri(prefix: &str, url_path: &str) -> Option<String> {
    let root = if prefix.is_empty() {
        PathBuf::from(".")
    } else {
        PathBuf::from(prefix)
    };
    let resolved = resolve_static_path(&root, url_path)?;
    let rel = resolved.strip_prefix(".").unwrap_or(&resolved);
    let joined = rel
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => s.to_str(),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("/");
    if joined.is_empty() {
        return None;
    }
    Some(format!("asset://localhost/{joined}"))
}

/// Parse a single-range `Range: bytes=start-end` header against a file size.
/// Returns inclusive `(start, end)`. Multi-range and malformed headers yield
/// `None` (caller serves the full body with 200, which HTTP permits).
pub fn parse_range_header(header: &str, file_len: u64) -> Option<(u64, u64)> {
    if file_len == 0 {
        return None;
    }
    let spec = header.trim().strip_prefix("bytes=")?.trim();
    if spec.contains(',') {
        return None;
    }
    let (start_s, end_s) = spec.split_once('-')?;
    let (start_s, end_s) = (start_s.trim(), end_s.trim());
    if start_s.is_empty() {
        // Suffix range: last N bytes.
        let n: u64 = end_s.parse().ok()?;
        if n == 0 {
            return None;
        }
        let start = file_len.saturating_sub(n);
        return Some((start, file_len - 1));
    }
    let start: u64 = start_s.parse().ok()?;
    if start >= file_len {
        return None;
    }
    let end: u64 = if end_s.is_empty() {
        file_len - 1
    } else {
        end_s.parse::<u64>().ok()?.min(file_len - 1)
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

// ---------------------------------------------------------------------------
// External URL validation (open_external)
// ---------------------------------------------------------------------------

/// Only http/https/mailto may be handed to the OS opener from the webview —
/// never `file:`, custom schemes, or whitespace/control smuggling.
pub fn validate_external_url(url: &str) -> LogicResult<()> {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control() || c == ' ') {
        return Err(LogicError::InvalidUrl(url.to_string()));
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:")
    {
        Ok(())
    } else {
        Err(LogicError::InvalidUrl(url.to_string()))
    }
}

// ---------------------------------------------------------------------------
// File-backed secret store (Android + desktop keyring-unavailable fallback)
// ---------------------------------------------------------------------------

/// Secret keys are namespaced names like `github.token`, `ia.accessKey`.
pub fn validate_secret_key(key: &str) -> LogicResult<()> {
    let ok = (1..=128).contains(&key.len())
        && key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
    if ok {
        Ok(())
    } else {
        Err(LogicError::InvalidSecretKey(key.to_string()))
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct SecretFile {
    /// key -> base64(value). Base64 here is *obfuscation only* (keeps tokens
    /// out of casual plaintext greps); real protection is the file mode
    /// (0600 on Unix / app-private storage on Android). See NOTES.md.
    entries: BTreeMap<String, String>,
}

/// JSON-file secret store with atomic replace (write temp + rename) and
/// restrictive permissions on Unix (dir 0700, file 0600). On Android the
/// file lives in app-private internal storage, which other apps cannot read
/// on a non-rooted device — the documented fallback since the `keyring`
/// crate has no Android backend.
#[derive(Debug, Clone)]
pub struct FileSecretStore {
    path: PathBuf,
}

impl FileSecretStore {
    pub fn new(path: PathBuf) -> Self {
        Self { path }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    fn load(&self) -> LogicResult<SecretFile> {
        match std::fs::read(&self.path) {
            Ok(bytes) => Ok(serde_json::from_slice(&bytes)?),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(SecretFile::default()),
            Err(e) => Err(e.into()),
        }
    }

    fn save(&self, data: &SecretFile) -> LogicResult<()> {
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent)?;
            set_dir_permissions(parent);
        }
        let tmp = self.path.with_extension("json.tmp");
        let bytes = serde_json::to_vec_pretty(data)?;
        std::fs::write(&tmp, &bytes)?;
        set_file_permissions(&tmp);
        std::fs::rename(&tmp, &self.path)?;
        set_file_permissions(&self.path);
        Ok(())
    }

    pub fn get(&self, key: &str) -> LogicResult<Option<String>> {
        validate_secret_key(key)?;
        let data = self.load()?;
        match data.entries.get(key) {
            None => Ok(None),
            Some(encoded) => {
                let raw = BASE64.decode(encoded).map_err(|e| {
                    LogicError::InvalidJsonRpc(format!("corrupt secret entry: {e}"))
                })?;
                Ok(Some(String::from_utf8_lossy(&raw).into_owned()))
            }
        }
    }

    pub fn set(&self, key: &str, value: &str) -> LogicResult<()> {
        validate_secret_key(key)?;
        let mut data = self.load()?;
        data.entries
            .insert(key.to_string(), BASE64.encode(value.as_bytes()));
        self.save(&data)
    }

    /// Returns true if an entry existed.
    pub fn delete(&self, key: &str) -> LogicResult<bool> {
        validate_secret_key(key)?;
        let mut data = self.load()?;
        let existed = data.entries.remove(key).is_some();
        if existed {
            self.save(&data)?;
        }
        Ok(existed)
    }
}

#[cfg(unix)]
fn set_file_permissions(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
}

#[cfg(not(unix))]
fn set_file_permissions(_path: &Path) {}

#[cfg(unix)]
fn set_dir_permissions(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o700));
}

#[cfg(not(unix))]
fn set_dir_permissions(_path: &Path) {}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    fn meta(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    }

    // --- identifier sanitizer ---
    #[test]
    fn sanitize_lowercases_and_collapses() {
        assert_eq!(
            sanitize_ia_identifier("  My Cool Site!! 2026 ").unwrap(),
            "my-cool-site-2026"
        );
    }

    #[test]
    fn sanitize_keeps_dots_underscores() {
        assert_eq!(
            sanitize_ia_identifier("stanbeyond_site.v1").unwrap(),
            "stanbeyond_site.v1"
        );
    }

    #[test]
    fn sanitize_rejects_too_short_and_empty() {
        assert!(sanitize_ia_identifier("abc").is_err());
        assert!(sanitize_ia_identifier("!!!").is_err());
        assert!(sanitize_ia_identifier("").is_err());
    }

    #[test]
    fn sanitize_strips_leading_separators_and_double_dots() {
        assert_eq!(
            sanitize_ia_identifier("..--hello..world--").unwrap(),
            "hello.world"
        );
    }

    #[test]
    fn validate_identifier_strict() {
        assert!(validate_ia_identifier("stanbeyond-site_1").is_ok());
        assert!(validate_ia_identifier("StanBeyond").is_err()); // uppercase
        assert!(validate_ia_identifier("has space").is_err());
        assert!(validate_ia_identifier("a..bcd").is_err());
        assert!(validate_ia_identifier("abc").is_err()); // too short
        assert!(validate_ia_identifier("-abcde").is_err());
        assert!(validate_ia_identifier("abcde-").is_err());
    }

    // --- IA request builder ---
    #[test]
    fn ia_request_shape() {
        let req = build_ia_upload_request(
            "stanbeyond-media",
            "my photo (1).jpg",
            "ACCESS",
            "SECRET",
            &meta(&[("title", "My Photo"), ("mediatype", "image")]),
            Some(12345),
            Some("image/jpeg"),
        )
        .unwrap();
        assert_eq!(req.method, "PUT");
        assert_eq!(
            req.url,
            "https://s3.us.archive.org/stanbeyond-media/my%20photo%20%281%29.jpg"
        );
        assert!(req
            .headers
            .contains(&("Authorization".into(), "LOW ACCESS:SECRET".into())));
        assert!(req
            .headers
            .contains(&("x-amz-auto-make-bucket".into(), "1".into())));
        assert!(req
            .headers
            .contains(&("Content-Length".into(), "12345".into())));
        assert!(req
            .headers
            .contains(&("x-amz-meta-title".into(), "My Photo".into())));
    }

    #[test]
    fn ia_request_rejects_bad_inputs() {
        // traversal-ish filename
        assert!(build_ia_upload_request(
            "valid-id",
            "../evil.jpg",
            "A",
            "S",
            &meta(&[]),
            None,
            None
        )
        .is_err());
        assert!(
            build_ia_upload_request("valid-id", "a/b.jpg", "A", "S", &meta(&[]), None, None)
                .is_err()
        );
        // empty keys
        assert!(
            build_ia_upload_request("valid-id", "a.jpg", "", "S", &meta(&[]), None, None).is_err()
        );
        // header injection via metadata
        assert!(build_ia_upload_request(
            "valid-id",
            "a.jpg",
            "A",
            "S",
            &meta(&[("title", "x\r\nAuthorization: LOW evil")]),
            None,
            None
        )
        .is_err());
        // bad metadata key
        assert!(build_ia_upload_request(
            "valid-id",
            "a.jpg",
            "A",
            "S",
            &meta(&[("bad key!", "v")]),
            None,
            None
        )
        .is_err());
    }

    #[test]
    fn ia_public_urls_encoded() {
        let (download, details) = ia_public_urls("my-item", "a b.png");
        assert_eq!(download, "https://archive.org/download/my-item/a%20b.png");
        assert_eq!(details, "https://archive.org/details/my-item");
    }

    #[test]
    fn progress_percent_edges() {
        assert_eq!(progress_percent(0, 0), 0.0);
        assert_eq!(progress_percent(5, 0), 100.0);
        assert_eq!(progress_percent(50, 200), 25.0);
        assert_eq!(progress_percent(999, 200), 100.0);
    }

    #[test]
    fn content_types() {
        assert_eq!(content_type_for(Path::new("x.wasm")), "application/wasm");
        assert_eq!(
            content_type_for(Path::new("x.HTML")),
            "text/html; charset=utf-8"
        );
        assert_eq!(
            content_type_for(Path::new("x.unknownext")),
            "application/octet-stream"
        );
        assert_eq!(
            content_type_for(Path::new("noext")),
            "application/octet-stream"
        );
    }

    // --- MCP framing ---
    #[test]
    fn jsonrpc_encode_decode_roundtrip() {
        let msg =
            serde_json::json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"x":"a\nb"}});
        let line = encode_jsonrpc_line(&msg).unwrap();
        assert!(line.ends_with('\n'));
        assert_eq!(
            line.matches('\n').count(),
            1,
            "embedded newline must be escaped"
        );
        assert_eq!(decode_jsonrpc_line(&line).unwrap(), Some(msg));
    }

    #[test]
    fn jsonrpc_rejects_non_object_and_garbage() {
        assert!(encode_jsonrpc_line(&serde_json::json!([1, 2])).is_err());
        assert!(encode_jsonrpc_line(&serde_json::json!("hi")).is_err());
        assert!(decode_jsonrpc_line("[1,2]").is_err());
        assert!(decode_jsonrpc_line("not json").is_err());
        assert_eq!(decode_jsonrpc_line("   ").unwrap(), None);
        assert_eq!(decode_jsonrpc_line("").unwrap(), None);
    }

    #[test]
    fn line_buffer_partial_and_crlf() {
        let mut lb = LineBuffer::new();
        assert!(lb.push(b"{\"a\":1").is_empty());
        assert_eq!(
            lb.push(b"}\r\n{\"b\":2}\n{\"c\""),
            vec!["{\"a\":1}", "{\"b\":2}"]
        );
        assert_eq!(lb.finish().as_deref(), Some("{\"c\""));
        assert_eq!(lb.finish(), None);
    }

    #[test]
    fn line_buffer_empty_lines_preserved() {
        let mut lb = LineBuffer::new();
        assert_eq!(lb.push(b"\n\n"), vec!["", ""]);
    }

    // --- static path guard ---
    #[test]
    fn static_path_ok() {
        let root = Path::new("/srv/playground");
        assert_eq!(
            resolve_static_path(root, "/assets/app.js"),
            Some(PathBuf::from("/srv/playground/assets/app.js"))
        );
        assert_eq!(
            resolve_static_path(root, "/"),
            Some(PathBuf::from("/srv/playground/index.html"))
        );
        assert_eq!(
            resolve_static_path(root, "/wp-admin/"),
            Some(PathBuf::from("/srv/playground/wp-admin/index.html"))
        );
        assert_eq!(
            resolve_static_path(root, "/a.js?v=1#frag"),
            Some(PathBuf::from("/srv/playground/a.js"))
        );
        assert_eq!(
            resolve_static_path(root, "/my%20file.txt"),
            Some(PathBuf::from("/srv/playground/my file.txt"))
        );
    }

    #[test]
    fn static_path_traversal_rejected() {
        let root = Path::new("/srv/playground");
        for evil in [
            "/../secret.txt",
            "/a/../../secret.txt",
            "/%2e%2e/secret.txt",
            "/%2e%2e%2fsecret.txt",
            "/..%2fsecret.txt",
            "/..\\secret.txt",
            "/a\\..\\..\\secret.txt",
            "/%00.txt",
            "/%zz.txt",
            "/..",
        ] {
            assert_eq!(resolve_static_path(root, evil), None, "must reject {evil}");
        }
    }

    #[test]
    fn android_asset_uri_mapping() {
        assert_eq!(
            android_asset_uri("playground", "/remote.html").as_deref(),
            Some("asset://localhost/playground/remote.html")
        );
        assert_eq!(
            android_asset_uri("playground", "/assets/php.wasm?v=1").as_deref(),
            Some("asset://localhost/playground/assets/php.wasm")
        );
        assert_eq!(
            android_asset_uri("", "/remote.html").as_deref(),
            Some("asset://localhost/remote.html")
        );
        assert_eq!(
            android_asset_uri("playground", "/").as_deref(),
            Some("asset://localhost/playground/index.html")
        );
        for evil in ["/../secret", "/%2e%2e/secret", "/a/../../secret"] {
            assert_eq!(android_asset_uri("playground", evil), None);
        }
    }

    #[test]
    fn range_header_parsing() {
        assert_eq!(parse_range_header("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_range_header("bytes=500-", 1000), Some((500, 999)));
        assert_eq!(parse_range_header("bytes=-100", 1000), Some((900, 999)));
        assert_eq!(parse_range_header("bytes=0-99999", 1000), Some((0, 999)));
        assert_eq!(parse_range_header("bytes=1000-", 1000), None);
        assert_eq!(parse_range_header("bytes=0-1,5-6", 1000), None);
        assert_eq!(parse_range_header("items=0-1", 1000), None);
        assert_eq!(parse_range_header("bytes=0-1", 0), None);
        assert_eq!(parse_range_header("bytes=9-5", 1000), None);
    }

    // --- external URL ---
    #[test]
    fn external_url_allowlist() {
        assert!(validate_external_url("https://archive.org/details/x").is_ok());
        assert!(validate_external_url("http://localhost:1420/").is_ok());
        assert!(validate_external_url("mailto:someone@example.com").is_ok());
        assert!(validate_external_url("file:///etc/passwd").is_err());
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("https://exa mple.com").is_err());
        assert!(validate_external_url("").is_err());
    }

    // --- secret fallback store ---
    fn temp_store(test_name: &str) -> FileSecretStore {
        let dir = std::env::temp_dir().join(format!(
            "stanpress-secret-test-{}-{}",
            std::process::id(),
            test_name
        ));
        let _ = std::fs::remove_dir_all(&dir);
        FileSecretStore::new(dir.join("secrets.json"))
    }

    #[test]
    fn secret_store_roundtrip() {
        let store = temp_store("roundtrip");
        assert_eq!(store.get("github.token").unwrap(), None);
        store.set("github.token", "ghp_example").unwrap();
        store.set("ia.secretKey", "s3cr3t:with:colons").unwrap();
        assert_eq!(
            store.get("github.token").unwrap().as_deref(),
            Some("ghp_example")
        );
        assert_eq!(
            store.get("ia.secretKey").unwrap().as_deref(),
            Some("s3cr3t:with:colons")
        );
        // overwrite
        store.set("github.token", "ghp_new").unwrap();
        assert_eq!(
            store.get("github.token").unwrap().as_deref(),
            Some("ghp_new")
        );
        // delete
        assert!(store.delete("github.token").unwrap());
        assert!(!store.delete("github.token").unwrap());
        assert_eq!(store.get("github.token").unwrap(), None);
        // other entry untouched
        assert_eq!(
            store.get("ia.secretKey").unwrap().as_deref(),
            Some("s3cr3t:with:colons")
        );
        let _ = std::fs::remove_dir_all(store.path().parent().unwrap());
    }

    #[test]
    fn secret_store_rejects_bad_keys() {
        let store = temp_store("badkeys");
        assert!(store.set("../evil", "x").is_err());
        assert!(store.set("has space", "x").is_err());
        assert!(store.set("", "x").is_err());
        assert!(store.get("a/b").is_err());
    }

    #[test]
    fn secret_store_values_not_plaintext_on_disk() {
        let store = temp_store("plaintext");
        store.set("github.token", "ghp_verysecretvalue").unwrap();
        let on_disk = std::fs::read_to_string(store.path()).unwrap();
        assert!(!on_disk.contains("ghp_verysecretvalue"));
        let _ = std::fs::remove_dir_all(store.path().parent().unwrap());
    }

    #[cfg(unix)]
    #[test]
    fn secret_store_file_mode_0600() {
        use std::os::unix::fs::PermissionsExt;
        let store = temp_store("mode");
        store.set("k", "v").unwrap();
        let mode = std::fs::metadata(store.path())
            .unwrap()
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(mode, 0o600);
        let _ = std::fs::remove_dir_all(store.path().parent().unwrap());
    }

    #[test]
    fn percent_codec() {
        assert_eq!(percent_encode_segment("a b/c?d"), "a%20b%2Fc%3Fd");
        assert_eq!(percent_decode("a%20b+c").unwrap(), b"a b+c");
        assert_eq!(percent_decode("%2e%2e").unwrap(), b"..");
        assert_eq!(percent_decode("%2"), None);
        assert_eq!(percent_decode("%zz"), None);
    }
}
