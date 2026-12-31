//! Which library on macOS an address belongs to, from a list that is kept
//! while the app runs. Asking the loader in a crash (`dladdr`) would take
//! its lock, and the kernel knows the system's libraries only as one file.

use std::cell::UnsafeCell;
use std::ffi::CStr;
use std::mem::{size_of, MaybeUninit};
use std::sync::atomic::{AtomicUsize, Ordering};

use super::handler::Place;

/// The app has about 700, most of them of the system.
const MAX_IMAGES: usize = 2_048;
const MAX_NAME_BYTES: usize = 64;

/// `mach_header_64` of the system.
#[repr(C)]
struct Header {
    /// What the image is; not needed here.
    _kind: [u32; 4],
    commands: u32,
    _more: [u32; 3],
}

struct Image {
    start: AtomicUsize,
    /// 0 until the image is written in full.
    end: AtomicUsize,
    name: UnsafeCell<[u8; MAX_NAME_BYTES]>,
}

// SAFETY: `add` writes a name once, in a place only that call has, and gives
// it free with `end`; after that it is only read.
unsafe impl Sync for Image {}

static IMAGES: [Image; MAX_IMAGES] = [const {
    Image {
        start: AtomicUsize::new(0),
        end: AtomicUsize::new(0),
        name: UnsafeCell::new([0; MAX_NAME_BYTES]),
    }
}; MAX_IMAGES];
static COUNT: AtomicUsize = AtomicUsize::new(0);

extern "C" {
    /// Calls back for every image of now, and for each one that comes later.
    fn _dyld_register_func_for_add_image(func: unsafe extern "C" fn(*const Header, isize));
}

/// The size in memory of the code of an image.
///
/// # Safety
/// `header` is a loaded 64-bit image.
unsafe fn code_size(header: *const Header) -> Option<usize> {
    // SAFETY: the load commands follow the header, each with its own size.
    unsafe {
        let mut command = header.add(1).cast::<libc::load_command>();
        for _ in 0..(*header).commands {
            if (*command).cmd == libc::LC_SEGMENT_64 {
                let segment = &*command.cast::<libc::segment_command_64>();
                if segment.segname.iter().take(7).map(|letter| *letter as u8).eq(*b"__TEXT\0") {
                    return usize::try_from(segment.vmsize).ok();
                }
            }
            command = command.byte_add((*command).cmdsize as usize);
        }
    }
    None
}

/// The loader calls this for an image, outside of any crash.
unsafe extern "C" fn add(header: *const Header, _slide: isize) {
    let mut about = MaybeUninit::<libc::Dl_info>::zeroed();
    // SAFETY: the loader gives a loaded image; its name lives as long.
    let (size, name) = unsafe {
        let Some(size) = code_size(header) else {
            return;
        };
        if libc::dladdr(header.cast(), about.as_mut_ptr()) == 0 {
            return;
        }
        let name = about.assume_init().dli_fname;
        if name.is_null() {
            return;
        }
        (size, CStr::from_ptr(name).to_bytes())
    };
    let Some(image) = IMAGES.get(COUNT.fetch_add(1, Ordering::SeqCst)) else {
        return;
    };
    let name = name.rsplit(|byte| *byte == b'/').next().unwrap_or_default();
    let length = name.len().min(MAX_NAME_BYTES);
    // SAFETY: this call alone has this place, and nobody reads it yet.
    unsafe { (&mut *image.name.get())[..length].copy_from_slice(&name[..length]) };
    image.start.store(header as usize, Ordering::SeqCst);
    image.end.store(header as usize + size, Ordering::SeqCst);
}

pub(super) fn prepare() {
    debug_assert_eq!(size_of::<usize>(), 8);
    // SAFETY: `add` has the form the loader asks for and lives as long as
    // the process.
    unsafe { _dyld_register_func_for_add_image(add) };
}

pub(super) fn place(address: usize) -> Option<Place> {
    let count = COUNT.load(Ordering::SeqCst).min(MAX_IMAGES);
    // The newest first: a library that went can have left its place to it.
    let image = IMAGES[..count].iter().rev().find(|image| {
        let end = image.end.load(Ordering::SeqCst);
        address < end && address >= image.start.load(Ordering::SeqCst)
    })?;
    // SAFETY: `end` was set, so the name is written and does not change.
    let name = unsafe { &*image.name.get() };
    let letters = name.iter().copied().take_while(|byte| *byte != 0);
    Some(Place::new(letters, address - image.start.load(Ordering::SeqCst)))
}
