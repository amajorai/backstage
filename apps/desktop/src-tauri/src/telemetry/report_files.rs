//! Reports the app made by itself that have not reached the site yet, one
//! small file each in `problem-reports` in the app data folder.

use std::path::{Path, PathBuf};

use super::problem_report::KeptReport;

const FOLDER: &str = "problem-reports";
/// More than this many are not kept: the first ones say what is wrong.
const MAX_FILES: usize = 10;
const MAX_FILE_BYTES: u64 = 200_000;

#[derive(Debug, Clone)]
pub(super) struct ReportFiles {
    folder: PathBuf,
}

/// A report of an earlier run, and its file.
#[derive(Debug)]
pub(super) struct WaitingReport {
    pub(super) file: PathBuf,
    pub(super) report: KeptReport,
}

/// The report in a file, when it is whole and of a form this version knows.
fn read(file: &Path) -> Option<KeptReport> {
    let size = std::fs::metadata(file).ok()?.len();
    if size > MAX_FILE_BYTES {
        return None;
    }
    let report: KeptReport = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
    report.is_valid().then_some(report)
}

impl ReportFiles {
    pub(super) fn new(app_data_dir: &Path) -> Self {
        Self { folder: app_data_dir.join(FOLDER) }
    }

    fn files(&self) -> Vec<PathBuf> {
        let Ok(entries) = std::fs::read_dir(&self.folder) else {
            return Vec::new();
        };
        entries
            .flatten()
            .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
            .map(|entry| entry.path())
            .collect()
    }

    /// Writes a report; `None` when it cannot be kept. Never panics: a panic
    /// is kept through here too.
    pub(super) fn keep(&self, report: &KeptReport) -> Option<PathBuf> {
        if !report.is_valid() || self.files().len() >= MAX_FILES {
            return None;
        }
        std::fs::create_dir_all(&self.folder).ok()?;
        let file = self.folder.join(format!("report-{}.json", report.report.error_id));
        std::fs::write(&file, serde_json::to_vec(report).ok()?).ok()?;
        Some(file)
    }

    /// The reports that wait. A file that is damaged or from another version
    /// is removed.
    pub(super) fn waiting(&self) -> Vec<WaitingReport> {
        let mut waiting = Vec::new();
        for file in self.files() {
            match read(&file) {
                Some(report) => waiting.push(WaitingReport { file, report }),
                None => {
                    let _ = std::fs::remove_file(&file);
                }
            }
        }
        waiting
    }
}

#[cfg(test)]
mod tests {
    use super::super::problem_report::{example, ReportKind};
    use super::*;

    fn report(id: &str) -> KeptReport {
        let mut report = example(ReportKind::Error);
        report.error_id = id.into();
        KeptReport::new(report)
    }

    #[test]
    fn a_kept_report_waits_until_its_file_is_removed() {
        let folder = tempfile::tempdir().expect("a folder");
        let files = ReportFiles::new(folder.path());
        assert!(files.waiting().is_empty());
        let file = files.keep(&report("one-1")).expect("kept");
        let waiting = files.waiting();
        assert_eq!(waiting.len(), 1);
        assert_eq!(waiting[0].file, file);
        assert_eq!(waiting[0].report, report("one-1"));
        std::fs::remove_file(file).expect("removed");
        assert!(files.waiting().is_empty());
    }

    #[test]
    fn the_folder_does_not_grow_past_its_limit() {
        let folder = tempfile::tempdir().expect("a folder");
        let files = ReportFiles::new(folder.path());
        for index in 0..MAX_FILES + 3 {
            assert_eq!(files.keep(&report(&format!("id-{index:02}"))).is_some(), index < MAX_FILES);
        }
        assert_eq!(files.waiting().len(), MAX_FILES);
    }

    #[test]
    fn a_report_outside_the_shape_is_not_written() {
        let folder = tempfile::tempdir().expect("a folder");
        let files = ReportFiles::new(folder.path());
        assert!(files.keep(&report("../../out")).is_none());
        assert!(files.files().is_empty());
    }

    #[test]
    fn damaged_files_and_other_versions_are_removed() {
        let folder = tempfile::tempdir().expect("a folder");
        let files = ReportFiles::new(folder.path());
        let good = files.keep(&report("good-1")).expect("kept");
        let text = std::fs::read_to_string(&good).expect("text");
        let newer = text.replace("\"schemaVersion\":1", "\"schemaVersion\":2");
        assert_ne!(newer, text);
        std::fs::write(good.with_file_name("report-new.json"), newer).expect("written");
        std::fs::write(good.with_file_name("report-half.json"), &text[..20]).expect("written");
        assert_eq!(files.waiting().len(), 1);
        assert_eq!(files.files(), [good]);
    }
}
