//! Windows: ffmpeg children are tied to the life of this process.

/// Puts a started ffmpeg into a job object that Windows closes when Backstage
/// ends for any reason, a crash included, so no ffmpeg keeps capturing the
/// screen after the app is gone. A no-op on other systems, where the exit
/// hook and `kill_on_drop` do that work.
pub(crate) fn adopt_child(child: &tokio::process::Child) {
    #[cfg(windows)]
    {
        if let Some(handle) = child.raw_handle() {
            job_object::assign(handle as isize);
        }
    }
    #[cfg(not(windows))]
    {
        let _ = child;
    }
}

#[cfg(windows)]
mod job_object {
    use std::ffi::c_void;
    use std::sync::OnceLock;

    #[repr(C)]
    struct IoCounters {
        values: [u64; 6],
    }

    /// JOBOBJECT_BASIC_LIMIT_INFORMATION
    #[repr(C)]
    struct BasicLimitInformation {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    /// JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    #[repr(C)]
    struct ExtendedLimitInformation {
        basic: BasicLimitInformation,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS: i32 = 9;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(attributes: *mut c_void, name: *const u16) -> isize;
        fn SetInformationJobObject(job: isize, class: i32, info: *const c_void, length: u32) -> i32;
        fn AssignProcessToJobObject(job: isize, process: isize) -> i32;
        fn CloseHandle(handle: isize) -> i32;
    }

    /// The job handle, or 0 when it could not be made. It is never closed by
    /// us: Windows closes it when this process ends, and that kills the job.
    static JOB: OnceLock<isize> = OnceLock::new();

    fn create() -> isize {
        // SAFETY: CreateJobObjectW takes two optional pointers and both are
        // null (default security, no name). SetInformationJobObject reads
        // `length` bytes from `info`, which points at a live, fully
        // initialized `ExtendedLimitInformation` of exactly that size. The
        // struct is plain integers, so the all-zero value is valid.
        unsafe {
            let job = CreateJobObjectW(std::ptr::null_mut(), std::ptr::null());
            if job == 0 {
                return 0;
            }
            let mut info: ExtendedLimitInformation = std::mem::zeroed();
            info.basic.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok = SetInformationJobObject(
                job,
                JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS,
                &info as *const ExtendedLimitInformation as *const c_void,
                std::mem::size_of::<ExtendedLimitInformation>() as u32,
            );
            if ok == 0 {
                CloseHandle(job);
                return 0;
            }
            job
        }
    }

    pub(super) fn assign(process: isize) {
        let job = *JOB.get_or_init(create);
        if job == 0 || process == 0 {
            return;
        }
        // SAFETY: `job` is a job handle this module created and never closes.
        // `process` is the handle of a child that the caller still owns, so
        // it is open for the length of this call. A failure is ignored: the
        // exit hook and `kill_on_drop` still stop the child.
        unsafe {
            AssignProcessToJobObject(job, process);
        }
    }
}
