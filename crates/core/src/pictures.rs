//! Pictures the user adds to a message, for models that can see. Kept once in
//! the app's data folder, named by their content, and checked to really be a
//! picture: PNG, JPEG, GIF or WebP, at most 5 MB.

use crate::{Error, ErrorCode, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::path::Path;

/// Bytes in one picture at most.
pub const MOST_BYTES: usize = 5 * 1024 * 1024;
/// Pictures in one message at most.
pub const MOST: usize = 5;

/// A picture ready to send: its type and its bytes as base64.
#[derive(Debug, Clone, PartialEq)]
pub struct Image {
    pub mime: &'static str,
    pub base64: String,
}

fn invalid(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::Invalid, message)
}

/// What kind of picture the bytes are, by their first bytes, not their name.
fn kind(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some(("png", "image/png"))
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some(("jpg", "image/jpeg"))
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some(("gif", "image/gif"))
    } else if bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some(("webp", "image/webp"))
    } else {
        None
    }
}

/// Only names this file made: 64 hex characters and a known ending.
fn check_name(name: &str) -> Result<&'static str> {
    let (stem, ending) = name
        .split_once('.')
        .ok_or_else(|| invalid("Not a picture of this app."))?;
    let mime = match ending {
        "png" => "image/png",
        "jpg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => return Err(invalid("Not a picture of this app.")),
    };
    if stem.len() != 64
        || !stem
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    {
        return Err(invalid("Not a picture of this app."));
    }
    Ok(mime)
}

/// Saves a picture given as base64 and returns its name.
pub fn save(dir: &Path, base64: &str) -> Result<String> {
    let base64 = base64.split_once(',').map_or(base64, |(head, rest)| {
        if head.starts_with("data:") {
            rest
        } else {
            base64
        }
    });
    if base64.len() > MOST_BYTES * 4 / 3 + 16 {
        return Err(invalid("A picture can be at most 5 MB."));
    }
    let bytes = STANDARD
        .decode(base64.trim())
        .map_err(|_| invalid("This is not a picture the app can read."))?;
    save_bytes(dir, &bytes)
}

/// The same for a picture the app took itself.
pub fn save_bytes(dir: &Path, bytes: &[u8]) -> Result<String> {
    if bytes.len() > MOST_BYTES {
        return Err(invalid("A picture can be at most 5 MB."));
    }
    let (ending, _) = kind(bytes)
        .ok_or_else(|| invalid("Only PNG, JPEG, GIF and WebP pictures can be added."))?;
    let name = format!("{}.{ending}", crate::files::version_of(bytes));
    std::fs::create_dir_all(dir)?;
    let path = dir.join(&name);
    if !path.exists() {
        std::fs::write(&path, bytes)?;
    }
    Ok(name)
}

/// A saved picture, ready to send.
pub fn load(dir: &Path, name: &str) -> Result<Image> {
    let mime = check_name(name)?;
    let bytes = std::fs::read(dir.join(name))?;
    Ok(Image {
        mime,
        base64: STANDARD.encode(bytes),
    })
}

/// A saved picture as a data address, to show it in the window.
pub fn data_url(dir: &Path, name: &str) -> Result<String> {
    let image = load(dir, name)?;
    Ok(format!("data:{};base64,{}", image.mime, image.base64))
}

/// A picture of the project as a data address, to look at it in the window.
/// The bytes decide what it is, not its name.
pub fn in_project(project: &crate::Project, path: &str) -> Result<String> {
    use std::io::Read;
    let mut bytes = Vec::new();
    std::fs::File::open(&*project.resolve(path)?)?
        .take(MOST_BYTES as u64 + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() > MOST_BYTES {
        return Err(invalid("This picture is larger than 5 MB."));
    }
    let (_, mime) =
        kind(&bytes).ok_or_else(|| invalid("This is not a picture the app can show."))?;
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_real_pictures_inside_the_project_are_shown() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("project");
        std::fs::create_dir(&root).unwrap();
        let project = crate::Project::open(&root).unwrap();
        let png = b"\x89PNG\r\n\x1a\nrest";
        std::fs::write(root.join("a.png"), png).unwrap();
        std::fs::write(root.join("page.png"), "<html><script>").unwrap();
        std::fs::write(dir.path().join("outside.png"), png).unwrap();
        std::fs::write(root.join("huge.png"), vec![0x89; MOST_BYTES + 1]).unwrap();
        assert!(in_project(&project, "a.png")
            .unwrap()
            .starts_with("data:image/png;base64,"));
        for no in ["page.png", "huge.png", "../outside.png", "none.png", ""] {
            assert!(in_project(&project, no).is_err(), "{no}");
        }
    }

    const PNG: &[u8] =
        b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01\x08\x06\0\0\0\x1f\x15\xc4\x89";

    #[test]
    fn pictures_are_checked_kept_once_and_loaded() {
        let t = tempfile::tempdir().unwrap();
        let data = STANDARD.encode(PNG);
        let name = save(t.path(), &format!("data:image/png;base64,{data}")).unwrap();
        assert!(name.ends_with(".png") && name.len() == 68);
        assert_eq!(
            save(t.path(), &data).unwrap(),
            name,
            "the same picture once"
        );
        let image = load(t.path(), &name).unwrap();
        assert_eq!(
            (image.mime, image.base64.as_str()),
            ("image/png", data.as_str())
        );
        assert!(data_url(t.path(), &name)
            .unwrap()
            .starts_with("data:image/png;base64,"));
    }

    #[test]
    fn only_real_pictures_and_own_names() {
        let t = tempfile::tempdir().unwrap();
        assert!(save(t.path(), &STANDARD.encode(b"MZ an exe")).is_err());
        assert!(save(t.path(), "not base64 !!").is_err());
        for bad in [
            "../secret.png",
            "a.png",
            "x.exe",
            &format!("{}.png", "G".repeat(64)),
        ] {
            assert!(load(t.path(), bad).is_err(), "{bad}");
        }
    }
}
