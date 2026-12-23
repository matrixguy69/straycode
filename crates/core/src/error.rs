use serde::Serialize;

/// Stable codes the interface can react to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    /// The path is outside the project or is not allowed.
    Forbidden,
    NotFound,
    AlreadyExists,
    /// The file changed on disk after it was opened.
    Conflict,
    TooLarge,
    /// Binary, or not UTF-8.
    NotText,
    Invalid,
    Io,
    Storage,
    /// The model or the program that runs it could not do what was asked.
    Model,
    /// The user stopped it.
    Stopped,
    /// A model on this PC needs more memory than is free. The user may insist.
    Memory,
}

#[derive(Debug, Clone, Serialize)]
pub struct Error {
    pub code: ErrorCode,
    pub message: String,
}

pub type Result<T> = std::result::Result<T, Error>;

impl Error {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn forbidden(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::Forbidden, message)
    }
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for Error {}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        use std::io::ErrorKind;
        match e.kind() {
            ErrorKind::NotFound => {
                Self::new(ErrorCode::NotFound, "That file or folder no longer exists.")
            }
            ErrorKind::AlreadyExists => Self::new(
                ErrorCode::AlreadyExists,
                "Something with that name already exists.",
            ),
            ErrorKind::PermissionDenied => Self::new(
                ErrorCode::Io,
                "Access was denied. The file may be read-only or in use by another program.",
            ),
            // Windows: another program has the file, or a part of it, for itself.
            _ if cfg!(windows) && matches!(e.raw_os_error(), Some(32 | 33)) => Self::new(
                ErrorCode::Io,
                "The file is in use by another program. Close it there and try again.",
            ),
            _ => Self::new(ErrorCode::Io, format!("The disk operation failed: {e}")),
        }
    }
}

impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        Self::new(
            ErrorCode::Storage,
            format!("The app could not read or save its own data: {e}"),
        )
    }
}
