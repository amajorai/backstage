//! Asks macOS what the keys of its own keyboard layouts type, with the code
//! of the app. See `check.sh`.

#[path = "shortcut_layout_mac.rs"]
mod mac;

use std::ffi::{c_char, c_void, CString};

#[link(name = "Carbon", kind = "framework")]
extern "C" {
    static kTISPropertyInputSourceID: *const c_void;
    fn TISCreateInputSourceList(properties: *const c_void, all: u8) -> *const c_void;
    fn TISGetInputSourceProperty(source: *mut c_void, key: *const c_void) -> *const c_void;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFArrayGetCount(array: *const c_void) -> isize;
    fn CFArrayGetValueAtIndex(array: *const c_void, index: isize) -> *mut c_void;
    fn CFStringCreateWithCString(allocator: *const c_void, text: *const c_char, encoding: u32) -> *const c_void;
    fn CFEqual(a: *const c_void, b: *const c_void) -> u8;
    fn CFRetain(object: *const c_void) -> *const c_void;
}

const UTF8: u32 = 0x0800_0100;

fn layout(name: &str) -> mac::Layout {
    let id = CString::new(format!("com.apple.keylayout.{name}")).unwrap();
    // SAFETY: the main thread; the list is kept until the program ends.
    unsafe {
        let wanted = CFStringCreateWithCString(std::ptr::null(), id.as_ptr(), UTF8);
        let list = TISCreateInputSourceList(std::ptr::null(), 1);
        for index in 0..CFArrayGetCount(list) {
            let source = CFArrayGetValueAtIndex(list, index);
            let found = TISGetInputSourceProperty(source, kTISPropertyInputSourceID);
            if !found.is_null() && CFEqual(found, wanted) != 0 {
                CFRetain(source);
                return mac::Layout::owned(source).expect("a layout with its keys");
            }
        }
    }
    panic!("this Mac has no layout {name}");
}

fn main() {
    // Layout, place of the key as macOS counts it, with Shift, sign.
    let expected = [
        ("US", 0x00, false, 'a'),
        ("US", 0x01, true, 'S'),
        ("French", 0x0c, false, 'a'),
        ("French", 0x00, false, 'q'),
        ("French", 0x0d, false, 'z'),
        ("French", 0x29, false, 'm'),
        ("French", 0x2e, false, ','),
        ("French", 0x12, true, '1'),
        ("German", 0x10, false, 'z'),
        ("German", 0x06, false, 'y'),
        ("German", 0x2c, false, '-'),
        ("Dvorak", 0x29, false, 's'),
        ("Dvorak", 0x0c, false, '\''),
    ];
    let mut wrong = 0;
    for (name, place, shift, sign) in expected {
        let typed = layout(name).typed(place, shift);
        let good = typed == Some(sign);
        wrong += i32::from(!good);
        println!("{} {name} {place:#04x} shift={shift}: {typed:?}, expected {sign:?}", if good { "ok   " } else { "WRONG" });
    }
    let current = mac::current().expect("the layout in use");
    println!("in use: the first key types {:?}", current.typed(0x00, false));
    std::process::exit(i32::from(wrong > 0));
}
