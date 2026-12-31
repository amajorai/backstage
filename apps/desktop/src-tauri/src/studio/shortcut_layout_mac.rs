//! Reads what the keys of the Mac's keyboard layout type. Uses only the
//! system's own functions: `.github/scripts/shortcut-layout` builds it by itself.

use std::ffi::c_void;

#[link(name = "Carbon", kind = "framework")]
extern "C" {
    static kTISPropertyUnicodeKeyLayoutData: *const c_void;
    fn TISCopyCurrentASCIICapableKeyboardLayoutInputSource() -> *mut c_void;
    fn TISGetInputSourceProperty(source: *mut c_void, key: *const c_void) -> *const c_void;
    fn LMGetKbdType() -> u8;
    fn UCKeyTranslate(
        layout: *const c_void,
        key_code: u16,
        action: u16,
        modifiers: u32,
        keyboard: u32,
        options: u32,
        dead_keys: *mut u32,
        max_length: usize,
        length: *mut usize,
        text: *mut u16,
    ) -> i32;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFDataGetBytePtr(data: *const c_void) -> *const u8;
    fn CFRelease(object: *const c_void);
}

const KEY_DOWN: u16 = 0;
/// `shiftKey` of the event record, moved into the byte UCKeyTranslate takes.
const SHIFT: u32 = 0x0200 >> 8;
const NO_DEAD_KEYS: u32 = 1;

/// A keyboard layout of the system.
pub struct Layout {
    source: *mut c_void,
    data: *const c_void,
}

/// The layout in use, or the last one with Latin letters when that has none
/// (Russian, Greek). Main thread only.
pub fn current() -> Option<Layout> {
    // SAFETY: the "Copy" function hands over an owned object.
    unsafe { Layout::owned(TISCopyCurrentASCIICapableKeyboardLayoutInputSource()) }
}

impl Layout {
    /// # Safety
    /// `source` is null or a TISInputSource that the caller owns. Main thread.
    pub unsafe fn owned(source: *mut c_void) -> Option<Self> {
        if source.is_null() {
            return None;
        }
        let mut layout = Self { source, data: std::ptr::null() };
        // The property belongs to `source`, which `layout` keeps until it is dropped.
        let property = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData);
        if property.is_null() {
            return None;
        }
        layout.data = CFDataGetBytePtr(property).cast();
        (!layout.data.is_null()).then_some(layout)
    }

    /// The sign the key at this place types.
    pub fn typed(&self, place: u16, shift: bool) -> Option<char> {
        let (mut dead_keys, mut length, mut text) = (0_u32, 0_usize, [0_u16; 4]);
        // SAFETY: `data` is the layout of the live `source`, and `text` has
        // the room that is passed as its length.
        let status = unsafe {
            UCKeyTranslate(
                self.data,
                place,
                KEY_DOWN,
                if shift { SHIFT } else { 0 },
                u32::from(LMGetKbdType()),
                NO_DEAD_KEYS,
                &mut dead_keys,
                text.len(),
                &mut length,
                text.as_mut_ptr(),
            )
        };
        if status != 0 || length != 1 {
            return None;
        }
        char::from_u32(u32::from(text[0]))
    }
}

impl Drop for Layout {
    fn drop(&mut self) {
        // SAFETY: `source` is owned and released once.
        unsafe { CFRelease(self.source) }
    }
}
