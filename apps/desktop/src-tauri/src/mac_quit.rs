//! "Quit Backstage" (Cmd+Q) in the Mac menu bar. The item of Tauri's default
//! menu sends `terminate:`, which ends the process without closing the
//! window: a waiting update was not installed and the page got no moment to
//! save. Ours quits the way the menu bar icon does (`background::quit`).
//! Quit in the Dock and a shutdown still send `terminate:`.

use tauri::menu::{MenuItem, MenuItemKind};
use tauri::{AppHandle, Wry};

use crate::studio::background;

/// Not the "quit" of the tray menu: every handler gets every menu's events.
const QUIT_ID: &str = "app-menu-quit";

/// In the app's setup, on the main thread. On an error the default item stays.
pub fn install(app: &AppHandle) {
    app.on_menu_event(|app, event| {
        if event.id().as_ref() == QUIT_ID {
            background::quit(app);
        }
    });
    if let Err(error) = replace_item(app) {
        eprintln!("[menu] default Quit kept: {error}");
    }
}

/// Puts our item in place of the default one, the last of the app menu.
fn replace_item(app: &AppHandle) -> tauri::Result<()> {
    let Some(menu) = app.menu() else {
        return Ok(());
    };
    let menus = menu.items()?;
    let Some(app_menu) = menus.first().and_then(|item| item.as_submenu()) else {
        return Ok(());
    };
    let items = app_menu.items()?;
    let Some(last) = items.last().filter(|item| is_default_quit(item)) else {
        return Ok(());
    };
    let quit = MenuItem::with_id(app, QUIT_ID, "Quit Backstage", true, Some("CmdOrCtrl+Q"))?;
    app_menu.append(&quit)?;
    app_menu.remove(last.as_predefined_menuitem_unchecked())
}

fn is_default_quit(item: &MenuItemKind<Wry>) -> bool {
    item.as_predefined_menuitem()
        .and_then(|item| item.text().ok())
        .is_some_and(|text| text.contains("Quit"))
}
