//! Windows: the family names of DirectWrite's system font collection. WebView2
//! matches a CSS or canvas font family against this same collection, so every
//! name here resolves in the editor. (Reading the font files' name tables
//! instead gave names WebView2 does not know: "Sitka" for "Sitka Text",
//! "Franklin Gothic Medium Cond" for "Franklin Gothic", and fonts copied into
//! the user font folder without being installed.)

use windows::core::{w, BOOL};
use windows::Win32::Graphics::DirectWrite::{
    DWriteCreateFactory, IDWriteFactory, IDWriteFontCollection, IDWriteLocalizedStrings,
    DWRITE_FACTORY_TYPE_SHARED,
};

/// Blocks: DirectWrite reads the installed fonts the first time.
pub(super) fn installed_family_names() -> Result<Vec<String>, String> {
    // SAFETY: plain DirectWrite calls on owned COM pointers; the out
    // parameters are local and checked before use.
    unsafe { family_names() }.map_err(|error| format!("DirectWrite: {error}"))
}

unsafe fn family_names() -> windows::core::Result<Vec<String>> {
    let factory: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)?;
    let mut collection: Option<IDWriteFontCollection> = None;
    // true: a font installed while the app runs is in the list (refresh).
    factory.GetSystemFontCollection(&mut collection, true)?;
    let Some(collection) = collection else {
        return Ok(Vec::new());
    };
    let count = collection.GetFontFamilyCount();
    let mut names = Vec::with_capacity(count as usize);
    for index in 0..count {
        let family = collection.GetFontFamily(index)?;
        if let Some(name) = english_name(&family.GetFamilyNames()?)? {
            names.push(name);
        }
    }
    Ok(names)
}

/// The en-us name, else the first one (what WebView2 also matches).
unsafe fn english_name(names: &IDWriteLocalizedStrings) -> windows::core::Result<Option<String>> {
    if names.GetCount() == 0 {
        return Ok(None);
    }
    let mut index = 0u32;
    let mut exists = BOOL(0);
    names.FindLocaleName(w!("en-us"), &mut index, &mut exists)?;
    if !exists.as_bool() {
        index = 0;
    }
    let length = names.GetStringLength(index)? as usize;
    let mut buffer = vec![0u16; length + 1];
    names.GetString(index, &mut buffer)?;
    Ok(Some(String::from_utf16_lossy(&buffer[..length])))
}
