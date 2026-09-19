use std::process::Command;

#[cfg(windows)]
pub struct ProcessGroup {
    job_handle: windows_sys::Win32::Foundation::HANDLE,
}

#[cfg(windows)]
unsafe impl Send for ProcessGroup {}
#[cfg(windows)]
unsafe impl Sync for ProcessGroup {}

#[cfg(windows)]
impl ProcessGroup {
    pub fn new() -> Option<Self> {
        use std::ptr::null_mut;
        use windows_sys::Win32::System::JobObjects::*;

        let job = unsafe { CreateJobObjectW(null_mut(), null_mut()) };
        if job == std::ptr::null_mut() {
            return None;
        }

        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { std::mem::zeroed() };
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;

        let res = unsafe {
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )
        };

        if res == 0 {
            unsafe { windows_sys::Win32::Foundation::CloseHandle(job) };
            return None;
        }

        Some(Self { job_handle: job })
    }

    pub fn assign_child(&self, child_handle: std::os::windows::io::RawHandle) -> bool {
        use windows_sys::Win32::System::JobObjects::AssignProcessToJobObject;
        let res = unsafe { AssignProcessToJobObject(self.job_handle, child_handle as _) };
        res != 0
    }

    pub fn terminate(&self) {
        use windows_sys::Win32::System::JobObjects::TerminateJobObject;
        if self.job_handle != std::ptr::null_mut() {
            unsafe {
                TerminateJobObject(self.job_handle, 1);
            }
        }
    }
}

#[cfg(windows)]
impl Drop for ProcessGroup {
    fn drop(&mut self) {
        if self.job_handle != std::ptr::null_mut() {
            unsafe {
                windows_sys::Win32::Foundation::CloseHandle(self.job_handle);
            }
        }
    }
}

#[cfg(unix)]
pub struct ProcessGroup {
    pgid: Option<i32>,
}

#[cfg(unix)]
impl ProcessGroup {
    pub fn new() -> Option<Self> {
        Some(Self { pgid: None })
    }

    pub fn set_pgid(&mut self, pgid: i32) {
        self.pgid = Some(pgid);
    }

    pub fn terminate(&self) {
        if let Some(pgid) = self.pgid {
            let _ = nix::sys::signal::kill(
                nix::unistd::Pid::from_raw(-pgid),
                nix::sys::signal::Signal::SIGKILL,
            );
        }
    }
}

pub fn configure_command_process_group(_cmd: &mut Command) {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        _cmd.process_group(0);
    }
}

pub fn configure_tokio_command_process_group(_cmd: &mut tokio::process::Command) {
    #[cfg(unix)]
    {
        _cmd.process_group(0);
    }
}
