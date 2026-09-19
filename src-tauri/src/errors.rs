use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AppErrorCode {
    InvalidUrl,
    UnsupportedProvider,
    ExtractionFailed,
    FormatUnavailable,
    DownloadFailed,
    ConversionFailed,
    Cancelled,
    InsufficientStorage,
    PermissionDenied,
    ProcessTerminated,
    UnknownError,
}

impl fmt::Display for AppErrorCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let s = match self {
            AppErrorCode::InvalidUrl => "INVALID_URL",
            AppErrorCode::UnsupportedProvider => "UNSUPPORTED_PROVIDER",
            AppErrorCode::ExtractionFailed => "EXTRACTION_FAILED",
            AppErrorCode::FormatUnavailable => "FORMAT_UNAVAILABLE",
            AppErrorCode::DownloadFailed => "DOWNLOAD_FAILED",
            AppErrorCode::ConversionFailed => "CONVERSION_FAILED",
            AppErrorCode::Cancelled => "CANCELLED",
            AppErrorCode::InsufficientStorage => "INSUFFICIENT_STORAGE",
            AppErrorCode::PermissionDenied => "PERMISSION_DENIED",
            AppErrorCode::ProcessTerminated => "PROCESS_TERMINATED",
            AppErrorCode::UnknownError => "UNKNOWN_ERROR",
        };
        write!(f, "{s}")
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, thiserror::Error)]
#[error("[{code}] {message}")]
pub struct AppError {
    pub code: AppErrorCode,
    pub message: String,
    pub details: Option<String>,
}

impl AppError {
    pub fn new(code: AppErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            details: None,
        }
    }

    pub fn with_details(
        code: AppErrorCode,
        message: impl Into<String>,
        details: impl Into<String>,
    ) -> Self {
        Self {
            code,
            message: message.into(),
            details: Some(details.into()),
        }
    }

    pub fn invalid_url(msg: impl Into<String>) -> Self {
        Self::new(AppErrorCode::InvalidUrl, msg)
    }

    pub fn unsupported_provider(msg: impl Into<String>) -> Self {
        Self::new(AppErrorCode::UnsupportedProvider, msg)
    }

    pub fn extraction_failed(msg: impl Into<String>, details: impl Into<String>) -> Self {
        Self::with_details(AppErrorCode::ExtractionFailed, msg, details)
    }

    pub fn format_unavailable(msg: impl Into<String>) -> Self {
        Self::new(AppErrorCode::FormatUnavailable, msg)
    }

    pub fn download_failed(msg: impl Into<String>, details: impl Into<String>) -> Self {
        Self::with_details(AppErrorCode::DownloadFailed, msg, details)
    }

    pub fn conversion_failed(msg: impl Into<String>, details: impl Into<String>) -> Self {
        Self::with_details(AppErrorCode::ConversionFailed, msg, details)
    }

    pub fn cancelled(msg: impl Into<String>) -> Self {
        Self::new(AppErrorCode::Cancelled, msg)
    }

    pub fn insufficient_storage(msg: impl Into<String>) -> Self {
        Self::new(AppErrorCode::InsufficientStorage, msg)
    }

    pub fn permission_denied(msg: impl Into<String>) -> Self {
        Self::new(AppErrorCode::PermissionDenied, msg)
    }

    pub fn process_terminated(msg: impl Into<String>) -> Self {
        Self::new(AppErrorCode::ProcessTerminated, msg)
    }

    pub fn unknown(msg: impl Into<String>) -> Self {
        Self::new(AppErrorCode::UnknownError, msg)
    }
}
