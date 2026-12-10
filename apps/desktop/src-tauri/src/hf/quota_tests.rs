use super::*;

const GIB: u64 = 1024 * 1024 * 1024;

#[test]
fn a_download_fits_only_with_what_is_kept_and_reserved() {
    assert!(fits(0, 0, 10, 10));
    assert!(fits(4, 3, 3, 10));
    assert!(!fits(4, 3, 4, 10));
    assert!(!fits(0, 0, 11, 10));
    assert!(!fits(u64::MAX, 1, 0, u64::MAX));
    assert!(!fits(1, 0, u64::MAX, u64::MAX));
}

#[test]
fn the_cache_holds_parakeet_at_two_revisions() {
    // Both encoders, the decoder, the preprocessor and the vocabulary
    // (`PARAKEET_FILE_INFO` in parakeet.ts).
    let one_revision: u64 = 1_238_960_452 + 652_183_999 + 18_202_004 + 137_641 + 102_132;
    assert!(fits(one_revision, 0, one_revision, MAX_CACHE_BYTES));
    assert!(!fits(MAX_CACHE_BYTES - GIB, 0, GIB + 1, MAX_CACHE_BYTES));
}

#[test]
fn a_reservation_counts_until_it_is_dropped() {
    let quota = Quota::default();
    let first = quota.reserve(0, 6, 10).expect("fits");
    assert_eq!(quota.reserved(), 6);
    assert_eq!(quota.reserve(0, 5, 10).err(), Some(HfError::CacheFull));
    assert_eq!(quota.reserve(4, 1, 10).err(), Some(HfError::CacheFull));
    let small = quota.reserve(3, 1, 10).expect("fits exactly");
    assert_eq!(quota.reserved(), 7);
    drop(small);
    drop(first);
    assert_eq!(quota.reserved(), 0);
    let second = quota.reserve(0, 10, 10).expect("fits once the first is over");
    assert_eq!(quota.reserved(), 10);
    drop(second);
    assert_eq!(quota.reserved(), 0);
}

#[test]
fn bytes_on_disk_counts_every_file_but_the_skipped_ones() {
    let root = tempfile::tempdir().expect("temp folder");
    let revision = root.path().join("owner").join("repo").join("0123");
    std::fs::create_dir_all(revision.join("onnx")).expect("folders");
    let kept = revision.join("vocab.txt");
    let replaced = revision.join("onnx").join("model.onnx");
    let part = revision.join("onnx").join("model.onnx.part");
    std::fs::write(&kept, vec![0u8; 100]).expect("kept file");
    std::fs::write(&replaced, vec![0u8; 30]).expect("replaced file");
    std::fs::write(&part, vec![0u8; 7]).expect("part file");
    assert_eq!(bytes_on_disk(root.path(), &[]), 137);
    assert_eq!(bytes_on_disk(root.path(), &[replaced.as_path(), part.as_path()]), 100);
}

#[test]
fn a_missing_cache_folder_holds_nothing() {
    let root = tempfile::tempdir().expect("temp folder");
    assert_eq!(bytes_on_disk(&root.path().join("models").join("hf"), &[]), 0);
}
