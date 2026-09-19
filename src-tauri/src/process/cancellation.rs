use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tokio::sync::Notify;

#[derive(Debug, Clone)]
pub struct CancellationToken {
    cancelled: Arc<AtomicBool>,
    notify: Arc<Notify>,
}

impl CancellationToken {
    pub fn new() -> Self {
        Self {
            cancelled: Arc::new(AtomicBool::new(false)),
            notify: Arc::new(Notify::new()),
        }
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
        self.notify.notify_waiters();
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::SeqCst)
    }

    pub async fn cancelled_notify(&self) {
        if self.is_cancelled() {
            return;
        }
        self.notify.notified().await;
    }
}

impl Default for CancellationToken {
    fn default() -> Self {
        Self::new()
    }
}

pub struct CancellationRegistry {
    tokens: Mutex<HashMap<String, CancellationToken>>,
}

impl CancellationRegistry {
    pub fn new() -> Self {
        Self {
            tokens: Mutex::new(HashMap::new()),
        }
    }

    pub fn global() -> &'static CancellationRegistry {
        static REGISTRY: OnceLock<CancellationRegistry> = OnceLock::new();
        REGISTRY.get_or_init(CancellationRegistry::new)
    }

    pub fn register(&self, job_id: &str) -> CancellationToken {
        let token = CancellationToken::new();
        let mut map = self.tokens.lock().unwrap();
        map.insert(job_id.to_string(), token.clone());
        token
    }

    pub fn unregister(&self, job_id: &str) {
        let mut map = self.tokens.lock().unwrap();
        map.remove(job_id);
    }

    pub fn cancel(&self, job_id: &str) -> bool {
        let map = self.tokens.lock().unwrap();
        if let Some(token) = map.get(job_id) {
            token.cancel();
            true
        } else {
            false
        }
    }

    pub fn cancel_all(&self) {
        let map = self.tokens.lock().unwrap();
        for token in map.values() {
            token.cancel();
        }
    }

    pub fn is_cancelled(&self, job_id: &str) -> bool {
        let map = self.tokens.lock().unwrap();
        map.get(job_id).map(|t| t.is_cancelled()).unwrap_or(false)
    }
}
