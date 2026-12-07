//! macOS and Linux: the family names in the system font folders, read with
//! fontdb (macOS Library/Fonts folders, Linux fontconfig folders). fontdb
//! gives each face's typographic family name in English (US) first, the name
//! CoreText and fontconfig group a family by.

/// Blocks: reads every font file's name table.
pub(super) fn installed_family_names() -> Result<Vec<String>, String> {
    let mut database = fontdb::Database::new();
    database.load_system_fonts();
    Ok(database
        .faces()
        .filter_map(|face| face.families.first().map(|(name, _)| name.clone()))
        .collect())
}
