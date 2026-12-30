//! Displays and windows on Windows, plain FFI.

use std::ffi::c_void;
use std::path::Path;

use super::{display_for_rect, CaptureDisplay, CaptureWindow};
use crate::studio::{StudioError, StudioResult};

/// Win32 RECT.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Rect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

const GWL_EXSTYLE: i32 = -20;
const WS_EX_TOOLWINDOW: i32 = 0x0000_0080;
const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;
const DWMWA_CLOAKED: u32 = 14;
const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;

#[link(name = "user32")]
extern "system" {
    fn EnumWindows(callback: unsafe extern "system" fn(isize, isize) -> i32, lparam: isize) -> i32;
    fn IsWindow(hwnd: isize) -> i32;
    fn IsWindowVisible(hwnd: isize) -> i32;
    fn IsIconic(hwnd: isize) -> i32;
    fn GetWindowTextLengthW(hwnd: isize) -> i32;
    fn GetWindowTextW(hwnd: isize, text: *mut u16, max_count: i32) -> i32;
    fn GetWindowLongW(hwnd: isize, index: i32) -> i32;
    fn GetWindowRect(hwnd: isize, rect: *mut Rect) -> i32;
    fn GetWindowThreadProcessId(hwnd: isize, process_id: *mut u32) -> u32;
}

#[link(name = "dwmapi")]
extern "system" {
    fn DwmGetWindowAttribute(hwnd: isize, attribute: u32, value: *mut c_void, size: u32) -> i32;
}

#[link(name = "kernel32")]
extern "system" {
    fn OpenProcess(access: u32, inherit: i32, process_id: u32) -> isize;
    fn QueryFullProcessImageNameW(process: isize, flags: u32, name: *mut u16, size: *mut u32) -> i32;
    fn CloseHandle(handle: isize) -> i32;
    fn GetModuleHandleW(name: *const u16) -> isize;
    fn GetProcAddress(module: isize, name: *const u8) -> *const c_void;
}

#[link(name = "dxgi")]
extern "system" {
    fn CreateDXGIFactory(riid: *const Guid, factory: *mut *mut c_void) -> i32;
}

/// Makes the calling thread per-monitor DPI aware, so user32 reports
/// physical pixels on it whatever the awareness of the process is.
/// `SetThreadDpiAwarenessContext` exists from Windows 10 1607 on, so it
/// is looked up at run time instead of being imported (an import that is
/// missing would stop the whole app from starting on an older Windows).
pub(crate) fn ensure_thread_dpi_awareness() {
    type SetThreadDpiAwarenessContext = unsafe extern "system" fn(isize) -> isize;
    let module_name: Vec<u16> = "user32.dll\0".encode_utf16().collect();
    // SAFETY: `module_name` and the symbol name are NUL-terminated and
    // alive for the calls. user32.dll is always loaded in a GUI process,
    // so the module handle stays valid. The address returned for this
    // exact symbol name is a function with the documented signature
    // `DPI_AWARENESS_CONTEXT SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT)`,
    // both pointer-sized, which is what the function pointer type says.
    unsafe {
        let module = GetModuleHandleW(module_name.as_ptr());
        if module == 0 {
            return;
        }
        let address = GetProcAddress(module, b"SetThreadDpiAwarenessContext\0".as_ptr());
        if address.is_null() {
            return;
        }
        let set: SetThreadDpiAwarenessContext =
            std::mem::transmute::<*const c_void, SetThreadDpiAwarenessContext>(address);
        // -4 is DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, -3 is PER_MONITOR_AWARE.
        if set(-4) == 0 {
            set(-3);
        }
    }
}

unsafe extern "system" fn collect_window(hwnd: isize, lparam: isize) -> i32 {
    // SAFETY: `lparam` is the address of the `Vec<isize>` owned by
    // `top_level_windows`, which is alive and not touched by anything
    // else for the whole `EnumWindows` call.
    let list = &mut *(lparam as *mut Vec<isize>);
    if list.len() < 4096 {
        list.push(hwnd);
    }
    1
}

fn top_level_windows() -> Vec<isize> {
    let mut list: Vec<isize> = Vec::with_capacity(256);
    // SAFETY: the callback only uses `lparam` as the pointer to `list`
    // (see `collect_window`), and `EnumWindows` returns before `list` is
    // read or dropped.
    unsafe {
        EnumWindows(collect_window, &mut list as *mut Vec<isize> as isize);
    }
    list
}

fn window_rect(hwnd: isize) -> Option<Rect> {
    let mut rect = Rect::default();
    // SAFETY: both calls write one RECT (16 bytes) into `rect`, and the
    // size passed to DwmGetWindowAttribute is the size of that RECT.
    // An invalid `hwnd` makes the calls fail, it is not undefined behavior.
    unsafe {
        let hr = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut rect as *mut Rect as *mut c_void,
            std::mem::size_of::<Rect>() as u32,
        );
        if (hr != 0 || rect.right <= rect.left) && GetWindowRect(hwnd, &mut rect) == 0 {
            return None;
        }
    }
    if rect.right > rect.left && rect.bottom > rect.top {
        Some(rect)
    } else {
        None
    }
}

fn window_title(hwnd: isize) -> String {
    // SAFETY: the buffer holds `buffer.len()` UTF-16 units and that
    // length is what GetWindowTextW is told, so it cannot write past it.
    unsafe {
        let length = GetWindowTextLengthW(hwnd);
        if length <= 0 {
            return String::new();
        }
        let mut buffer = vec![0u16; (length as usize).min(1023) + 1];
        let copied = GetWindowTextW(hwnd, buffer.as_mut_ptr(), buffer.len() as i32);
        let copied = (copied.max(0) as usize).min(buffer.len());
        String::from_utf16_lossy(&buffer[..copied])
    }
}

fn is_cloaked(hwnd: isize) -> bool {
    let mut cloaked: u32 = 0;
    // SAFETY: DWMWA_CLOAKED writes one 32-bit value, and `cloaked` is one.
    let hr = unsafe {
        DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            &mut cloaked as *mut u32 as *mut c_void,
            std::mem::size_of::<u32>() as u32,
        )
    };
    hr == 0 && cloaked != 0
}

fn window_process_id(hwnd: isize) -> u32 {
    let mut process_id: u32 = 0;
    // SAFETY: the call writes one u32 into `process_id`.
    unsafe {
        GetWindowThreadProcessId(hwnd, &mut process_id);
    }
    process_id
}

/// File name of the program that owns a window, without `.exe`.
fn process_name(process_id: u32) -> String {
    // SAFETY: the handle returned by OpenProcess is checked, used for one
    // query and closed. The buffer holds `size` UTF-16 units as the call
    // is told, and the call sets `size` to the number of units written.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, process_id);
        if handle == 0 {
            return String::new();
        }
        let mut buffer = vec![0u16; 1024];
        let mut size = buffer.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, 0, buffer.as_mut_ptr(), &mut size);
        CloseHandle(handle);
        if ok == 0 {
            return String::new();
        }
        let path = String::from_utf16_lossy(&buffer[..(size as usize).min(buffer.len())]);
        Path::new(&path)
            .file_stem()
            .map(|stem| stem.to_string_lossy().into_owned())
            .unwrap_or_default()
    }
}

/// Visible top-level windows of other programs, front to back.
pub(crate) fn list_windows(displays: &[CaptureDisplay]) -> Vec<CaptureWindow> {
    ensure_thread_dpi_awareness();
    let own_process = std::process::id();
    let mut windows = Vec::new();
    for hwnd in top_level_windows() {
        // SAFETY: these calls only read window state and fail cleanly on
        // a window that has been closed since the enumeration.
        let (visible, iconic, ex_style) = unsafe {
            (
                IsWindowVisible(hwnd) != 0,
                IsIconic(hwnd) != 0,
                GetWindowLongW(hwnd, GWL_EXSTYLE),
            )
        };
        if !visible || iconic || (ex_style & WS_EX_TOOLWINDOW) != 0 || is_cloaked(hwnd) {
            continue;
        }
        let process_id = window_process_id(hwnd);
        if process_id == own_process {
            continue;
        }
        let title = window_title(hwnd);
        if title.trim().is_empty() {
            continue;
        }
        let Some(rect) = window_rect(hwnd) else {
            continue;
        };
        let width = (rect.right - rect.left) as u32;
        let height = (rect.bottom - rect.top) as u32;
        if width < 48 || height < 48 {
            continue;
        }
        let Some(display) = display_for_rect(
            displays,
            rect.left as i64,
            rect.top as i64,
            rect.right as i64,
            rect.bottom as i64,
        ) else {
            continue;
        };
        windows.push(CaptureWindow {
            id: format!("hwnd:{:x}", hwnd as usize),
            title,
            app_name: process_name(process_id),
            x: rect.left,
            y: rect.top,
            width,
            height,
            display_id: display.id,
        });
    }
    windows
}

/// Bounds and title of a window from its id (`hwnd:<hex>`), read again
/// at the moment a recording starts.
pub(crate) fn window_bounds(window_id: &str) -> StudioResult<(Rect, String)> {
    let gone = || StudioError::new("That window is no longer open. Pick a window again.");
    let hex = window_id.strip_prefix("hwnd:").ok_or_else(gone)?;
    let hwnd = usize::from_str_radix(hex, 16).map_err(|_| gone())? as isize;
    // SAFETY: IsWindow and IsIconic accept any value and answer false for
    // one that is not a window.
    let (exists, iconic) = unsafe { (IsWindow(hwnd) != 0, IsIconic(hwnd) != 0) };
    if hwnd == 0 || !exists {
        return Err(gone());
    }
    if iconic {
        return Err(StudioError::new(
            "That window is minimized. Restore it, then start the recording.",
        ));
    }
    let rect = window_rect(hwnd).ok_or_else(gone)?;
    Ok((rect, window_title(hwnd)))
}

// ----- DXGI: which output index has which desktop rectangle -----

#[repr(C)]
struct Guid {
    data1: u32,
    data2: u16,
    data3: u16,
    data4: [u8; 8],
}

/// IID_IDXGIFactory, 7b7166ec-21c7-44ae-b21a-c9ae321ae369
const IID_IDXGI_FACTORY: Guid = Guid {
    data1: 0x7b71_66ec,
    data2: 0x21c7,
    data3: 0x44ae,
    data4: [0xb2, 0x1a, 0xc9, 0xae, 0x32, 0x1a, 0xe3, 0x69],
};

/// DXGI_OUTPUT_DESC
#[repr(C)]
struct OutputDesc {
    device_name: [u16; 32],
    desktop_coordinates: Rect,
    attached_to_desktop: i32,
    rotation: u32,
    monitor: isize,
}

pub(crate) struct DxgiOutput {
    pub index: u32,
    pub rect: Rect,
    /// True when the output is rotated; ddagrab is not used for those.
    pub rotated: bool,
}

/// `IDXGIFactory::EnumAdapters` and `IDXGIAdapter::EnumOutputs` have the same shape.
type EnumChildFn = unsafe extern "system" fn(*mut c_void, u32, *mut *mut c_void) -> i32;
type GetDescFn = unsafe extern "system" fn(*mut c_void, *mut OutputDesc) -> i32;
type ReleaseFn = unsafe extern "system" fn(*mut c_void) -> u32;

/// Slot `index` of a COM object's method table.
///
/// SAFETY (caller): `object` is a live COM interface pointer, whose first
/// field is the pointer to its method table, and `index` is a slot that
/// the interface has.
unsafe fn method(object: *mut c_void, index: usize) -> *const c_void {
    let table = *(object as *const *const *const c_void);
    *table.add(index)
}

/// SAFETY (caller): `object` is a live COM interface pointer that the
/// caller owns one reference to. Slot 2 of every COM interface is Release.
unsafe fn release(object: *mut c_void) {
    let release: ReleaseFn = std::mem::transmute::<*const c_void, ReleaseFn>(method(object, 2));
    release(object);
}

/// The outputs of the default adapter (adapter 0), which is the adapter
/// ffmpeg's ddagrab uses when it creates its own D3D11 device. An empty
/// list means DXGI gave no answer and the caller falls back.
pub(crate) fn default_adapter_outputs() -> Vec<DxgiOutput> {
    let mut outputs = Vec::new();
    // SAFETY: method table slots, in the order of dxgi.h:
    //   IUnknown: 0 QueryInterface, 1 AddRef, 2 Release
    //   IDXGIObject: 3 SetPrivateData, 4 SetPrivateDataInterface, 5 GetPrivateData, 6 GetParent
    //   IDXGIFactory: 7 EnumAdapters(UINT, IDXGIAdapter**)
    //   IDXGIAdapter: 7 EnumOutputs(UINT, IDXGIOutput**)
    //   IDXGIOutput: 7 GetDesc(DXGI_OUTPUT_DESC*)
    // Every pointer is checked for failure (negative HRESULT or null)
    // before it is used, every object obtained is released exactly once,
    // and `OutputDesc` has the layout of DXGI_OUTPUT_DESC (WCHAR[32],
    // RECT, BOOL, DXGI_MODE_ROTATION, HMONITOR), plain data for which
    // the all-zero value is valid.
    unsafe {
        let mut factory: *mut c_void = std::ptr::null_mut();
        if CreateDXGIFactory(&IID_IDXGI_FACTORY, &mut factory) < 0 || factory.is_null() {
            return outputs;
        }
        let enum_adapters: EnumChildFn =
            std::mem::transmute::<*const c_void, EnumChildFn>(method(factory, 7));
        let mut adapter: *mut c_void = std::ptr::null_mut();
        if enum_adapters(factory, 0, &mut adapter) >= 0 && !adapter.is_null() {
            let enum_outputs: EnumChildFn =
                std::mem::transmute::<*const c_void, EnumChildFn>(method(adapter, 7));
            for index in 0..16u32 {
                let mut output: *mut c_void = std::ptr::null_mut();
                if enum_outputs(adapter, index, &mut output) < 0 || output.is_null() {
                    break;
                }
                let get_desc: GetDescFn =
                    std::mem::transmute::<*const c_void, GetDescFn>(method(output, 7));
                let mut desc: OutputDesc = std::mem::zeroed();
                if get_desc(output, &mut desc) >= 0 && desc.attached_to_desktop != 0 {
                    outputs.push(DxgiOutput {
                        index,
                        rect: desc.desktop_coordinates,
                        // 0 is unspecified, 1 is identity, 2 to 4 are rotations.
                        rotated: desc.rotation > 1,
                    });
                }
                release(output);
            }
            release(adapter);
        }
        release(factory);
    }
    outputs
}
