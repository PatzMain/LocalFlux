use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::sync::OnceLock;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

pub struct DownloadQueue {
    semaphore: Arc<Semaphore>,
    max_concurrency: AtomicUsize,
}

impl DownloadQueue {
    pub fn new(concurrency: usize) -> Self {
        let permits = concurrency.max(1);
        Self {
            semaphore: Arc::new(Semaphore::new(permits)),
            max_concurrency: AtomicUsize::new(permits),
        }
    }

    pub fn global() -> &'static DownloadQueue {
        static QUEUE: OnceLock<DownloadQueue> = OnceLock::new();
        QUEUE.get_or_init(|| DownloadQueue::new(1))
    }

    pub async fn acquire(&self) -> OwnedSemaphorePermit {
        self.semaphore
            .clone()
            .acquire_owned()
            .await
            .expect("Queue semaphore should not be closed")
    }

    pub fn current_limit(&self) -> usize {
        self.max_concurrency.load(Ordering::SeqCst)
    }

    pub fn update_limit(&self, new_limit: usize) {
        let target = new_limit.max(1);
        let current = self.max_concurrency.swap(target, Ordering::SeqCst);
        if target > current {
            self.semaphore.add_permits(target - current);
        }
    }
}
