use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tokio::sync::Notify;

struct QueueInner {
    active: Mutex<usize>,
    limit: AtomicUsize,
    notify: Notify,
}

pub struct QueuePermit {
    inner: Arc<QueueInner>,
}

impl Drop for QueuePermit {
    fn drop(&mut self) {
        {
            let mut active = self.inner.active.lock().unwrap();
            *active = active.saturating_sub(1);
        }
        self.inner.notify.notify_waiters();
    }
}

pub struct DownloadQueue {
    inner: Arc<QueueInner>,
}

impl DownloadQueue {
    pub fn new(concurrency: usize) -> Self {
        let permits = concurrency.max(1);
        Self {
            inner: Arc::new(QueueInner {
                active: Mutex::new(0),
                limit: AtomicUsize::new(permits),
                notify: Notify::new(),
            }),
        }
    }

    pub fn global() -> &'static DownloadQueue {
        static QUEUE: OnceLock<DownloadQueue> = OnceLock::new();
        QUEUE.get_or_init(|| DownloadQueue::new(1))
    }

    pub async fn acquire(&self) -> QueuePermit {
        loop {
            let notified = self.inner.notify.notified();
            tokio::pin!(notified);
            // Register waiter before inspecting active/limit so no drop or update_limit wakeup can be missed
            notified.as_mut().enable();

            {
                let mut active = self.inner.active.lock().unwrap();
                let limit = self.inner.limit.load(Ordering::SeqCst);
                if *active < limit {
                    *active += 1;
                    return QueuePermit {
                        inner: Arc::clone(&self.inner),
                    };
                }
            }

            notified.await;
        }
    }

    pub fn current_limit(&self) -> usize {
        self.inner.limit.load(Ordering::SeqCst)
    }

    pub fn active_count(&self) -> usize {
        *self.inner.active.lock().unwrap()
    }

    pub fn update_limit(&self, new_limit: usize) {
        let target = new_limit.max(1);
        let previous = self.inner.limit.swap(target, Ordering::SeqCst);
        if target > previous {
            self.inner.notify.notify_waiters();
        }
    }
}
