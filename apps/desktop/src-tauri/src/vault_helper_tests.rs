use super::*;
use std::cell::RefCell;
use std::fs;

/// A stand-in for the helper's item: what `get` and `set` would answer.
struct FakeHelper {
    item: RefCell<Option<Vec<u8>>>,
    set_answer: fn() -> Option<Outcome>,
}

impl FakeHelper {
    fn new(item: Option<Vec<u8>>) -> Self {
        Self {
            item: RefCell::new(item),
            set_answer: || None,
        }
    }
    fn get(&self) -> Outcome {
        match self.item.borrow().clone() {
            Some(key) => Outcome::Done(key),
            None => Outcome::NotFound,
        }
    }
    fn set(&self, key: &[u8]) -> Outcome {
        if let Some(answer) = (self.set_answer)() {
            return answer;
        }
        *self.item.borrow_mut() = Some(key.to_vec());
        Outcome::Done(Vec::new())
    }
    fn read(&self, own: &dyn Fn() -> Result<Option<Vec<u8>>, String>) -> Result<Option<Vec<u8>>, String> {
        read_key(|| self.get(), |key| self.set(key), own)
    }
}

#[test]
fn exit_codes_of_the_helper() {
    assert_eq!(outcome(Some(0), b"0aff\n", b""), Outcome::Done(vec![0x0a, 0xff]));
    assert_eq!(outcome(Some(0), b"", b""), Outcome::Done(Vec::new()));
    assert_eq!(outcome(Some(3), b"", b""), Outcome::NotFound);
    assert_eq!(
        outcome(Some(4), b"", b"backstage-keychain: the caller is not Backstage\n"),
        Outcome::Unavailable("backstage-keychain: the caller is not Backstage".into())
    );
    for code in [Some(1), Some(5), Some(64), None] {
        assert!(matches!(outcome(code, b"", b"why"), Outcome::Failed(_)), "{code:?}");
    }
    assert!(matches!(outcome(Some(0), b"not hex", b""), Outcome::Failed(_)));
}

#[test]
fn hex_round_trip_and_bad_hex() {
    let key: Vec<u8> = (0..=255).collect();
    assert_eq!(decode_hex(&encode_hex(&key)), Some(key));
    for bad in ["abc", "zz", "+1", "0x", "é0"] {
        assert_eq!(decode_hex(bad), None, "{bad}");
    }
    assert_eq!(decode_hex("A0"), Some(vec![0xa0]));
}

#[test]
fn the_helper_sits_in_contents_helpers() {
    let root = tempfile::tempdir().unwrap();
    let contents = root.path().join("Backstage.app").join("Contents");
    let exe = contents.join("MacOS").join("backstage");
    assert_eq!(helper_beside(&exe), None, "no helper in this build");
    let helper = contents.join("Helpers").join("Backstage Keychain");
    fs::create_dir_all(helper.parent().unwrap()).unwrap();
    fs::write(&helper, b"helper").unwrap();
    assert_eq!(helper_beside(&exe), Some(helper));
}

#[test]
fn the_helpers_key_is_read_without_the_apps_own_item() {
    let helper = FakeHelper::new(Some(vec![7; 32]));
    let own = || -> Result<Option<Vec<u8>>, String> { panic!("the app's own item must not be read") };
    assert_eq!(helper.read(&own).unwrap(), Some(vec![7; 32]));
}

/// The update from 2.0.20 or older: the key is in the app's own item only.
/// It is read from there once and copied to the helper's item.
#[test]
fn the_key_of_the_apps_own_item_moves_to_the_helper_once() {
    let helper = FakeHelper::new(None);
    let reads = RefCell::new(0);
    let own = || -> Result<Option<Vec<u8>>, String> {
        *reads.borrow_mut() += 1;
        Ok(Some(vec![9; 32]))
    };
    assert_eq!(helper.read(&own).unwrap(), Some(vec![9; 32]));
    assert_eq!(helper.item.borrow().clone(), Some(vec![9; 32]));
    assert_eq!(helper.read(&own).unwrap(), Some(vec![9; 32]));
    assert_eq!(*reads.borrow(), 1, "the app's own item is read once");
}

#[test]
fn a_failed_copy_still_returns_the_key() {
    let mut helper = FakeHelper::new(None);
    helper.set_answer = || Some(Outcome::Failed("keychain full".into()));
    assert_eq!(helper.read(&|| Ok(Some(vec![9; 32]))).unwrap(), Some(vec![9; 32]));
    assert_eq!(helper.item.borrow().clone(), None);
}

#[test]
fn no_key_anywhere_is_no_key() {
    let helper = FakeHelper::new(None);
    assert_eq!(helper.read(&|| Ok(None)).unwrap(), None);
}

/// A keychain error or a "Deny" is an error, never "no key": a new key must
/// not replace the one the secrets need.
#[test]
fn failures_are_errors_not_missing_keys() {
    let own = || -> Result<Option<Vec<u8>>, String> { panic!("not read after a helper failure") };
    let failing = read_key(|| Outcome::Failed("denied".into()), |_| unreachable!(), &own);
    assert_eq!(failing, Err("denied".into()));
    let helper = FakeHelper::new(None);
    assert_eq!(helper.read(&|| Err("user denied".into())), Err("user denied".into()));
    assert_eq!(helper.item.borrow().clone(), None);
}

/// `tauri dev` and builds not signed with the Backstage certificate: the
/// app's own item, as before.
#[test]
fn without_the_helper_the_apps_own_item_is_used() {
    let unavailable = || Outcome::Unavailable("this build has no Backstage Keychain".into());
    let read = read_key(unavailable, |_| unreachable!(), &|| Ok(Some(vec![5; 32])));
    assert_eq!(read, Ok(Some(vec![5; 32])));
    let written = RefCell::new(None);
    let result = write_key(unavailable(), || {
        *written.borrow_mut() = Some(vec![5; 32]);
        Ok(())
    });
    assert_eq!(result, Ok(()));
    assert_eq!(written.into_inner(), Some(vec![5; 32]));
}

#[test]
fn writes_go_to_the_helper() {
    let never = || -> Result<(), String> { panic!("the app's own item is not written") };
    assert_eq!(write_key(Outcome::Done(Vec::new()), never), Ok(()));
    assert_eq!(write_key(Outcome::Failed("locked".into()), never), Err("locked".into()));
    assert!(write_key(Outcome::NotFound, never).is_err());
}

#[test]
fn a_build_without_the_helper_reports_it_as_unavailable() {
    let item = HelperItem {
        helper: None,
        service: "backstage-test".into(),
        account: "vault-key-test".into(),
    };
    assert!(matches!(item.run("get", None), Outcome::Unavailable(_)));
    let account = HelperItem::new("Backstage", Path::new("/data/secure_storage")).account;
    assert!(account.starts_with("vault-key-") && account.len() == "vault-key-".len() + 64);
}
