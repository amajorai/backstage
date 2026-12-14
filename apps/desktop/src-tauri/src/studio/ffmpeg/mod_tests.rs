//! Unit tests of the pure parts of the ffmpeg module: version parsing, the
//! pinned downloads, the `-progress` parser, the stderr tail and the base
//! command. Nothing here downloads or starts a program.

use std::path::Path;

use super::binary::{parse_major_minor, BinarySource, MIN_VERSION};
use super::pins::{
    asset_is_valid, current_pin, current_target, pin_version_is_valid, PinnedAsset, FFMPEG_PINS,
    FFMPEG_PIN_VERSION, PIN_BASE_URL,
};
use super::process::{ffmpeg_command, ffprobe_command, ProgressParser, StderrTail, StdinMode};
use super::{to_hex, MAX_DOWNLOAD_BYTES};
use crate::studio::lock;

fn args_of(cmd: &tokio::process::Command) -> Vec<String> {
    cmd.as_std()
        .get_args()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect()
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

#[test]
fn parse_major_minor_reads_release_versions() {
    assert_eq!(parse_major_minor("7.1-essentials_build"), Some((7, 1)));
    assert_eq!(parse_major_minor("6.1.1"), Some((6, 1)));
    assert_eq!(parse_major_minor("n6.0"), Some((6, 0)));
    assert_eq!(parse_major_minor("N7.0.2"), Some((7, 0)));
    assert_eq!(parse_major_minor("5"), Some((5, 0)));
    assert_eq!(parse_major_minor("6.x"), Some((6, 0)));
}

#[test]
fn parse_major_minor_gives_none_for_development_builds_and_noise() {
    assert_eq!(parse_major_minor("N-112233-gabcdef"), None);
    assert_eq!(parse_major_minor("git-2024-01-01"), None);
    assert_eq!(parse_major_minor(""), None);
    assert_eq!(parse_major_minor("n"), None);
    // Ten digits do not fit the parser's limit and are not a version.
    assert_eq!(parse_major_minor("1234567890.1"), None);
}

#[test]
fn the_minimum_version_is_below_the_pinned_one() {
    let pinned = parse_major_minor(FFMPEG_PIN_VERSION).expect("pinned version parses");
    assert!(pinned >= MIN_VERSION, "{pinned:?} < {MIN_VERSION:?}");
}

// ---------------------------------------------------------------------------
// Pinned downloads
// ---------------------------------------------------------------------------

#[test]
fn every_pinned_row_is_well_formed() {
    assert!(pin_version_is_valid());
    assert!(PIN_BASE_URL.starts_with("https://"));
    assert!(PIN_BASE_URL.ends_with('/'));
    let mut targets: Vec<&str> = Vec::new();
    for pin in FFMPEG_PINS {
        assert!(asset_is_valid(&pin.ffmpeg), "{} ffmpeg", pin.target);
        assert!(asset_is_valid(&pin.ffprobe), "{} ffprobe", pin.target);
        assert!(pin.ffmpeg.asset.starts_with("ffmpeg-"), "{}", pin.ffmpeg.asset);
        assert!(pin.ffprobe.asset.starts_with("ffprobe-"), "{}", pin.ffprobe.asset);
        assert_ne!(pin.ffmpeg.sha256, pin.ffprobe.sha256, "{}", pin.target);
        assert!(!targets.contains(&pin.target), "duplicate {}", pin.target);
        targets.push(pin.target);
    }
}

#[test]
fn this_platform_has_a_usable_pin_when_it_has_a_target() {
    match current_target() {
        Some(target) => {
            let pin = current_pin().expect("a pin for a known target");
            assert_eq!(pin.target, target);
        }
        None => assert!(current_pin().is_err()),
    }
}

#[test]
fn asset_is_valid_refuses_malformed_rows() {
    let good = PinnedAsset {
        asset: "ffmpeg-win32-x64.gz",
        bytes: 1000,
        sha256: "754a678672298bc68156adff58aa7385a592c2b30b1d0ae8750c45c915c4bac0",
    };
    assert!(asset_is_valid(&good));
    let bad = [
        PinnedAsset { asset: "", ..good },
        PinnedAsset { asset: "ffmpeg-win32-x64.zip", ..good },
        PinnedAsset { asset: "../ffmpeg.gz", ..good },
        PinnedAsset { asset: "ffmpeg win.gz", ..good },
        PinnedAsset { bytes: 0, ..good },
        PinnedAsset { bytes: MAX_DOWNLOAD_BYTES + 1, ..good },
        PinnedAsset { sha256: "abc", ..good },
        PinnedAsset {
            sha256: "zz4a678672298bc68156adff58aa7385a592c2b30b1d0ae8750c45c915c4bac0",
            ..good
        },
    ];
    for asset in &bad {
        assert!(!asset_is_valid(asset), "accepted {} {} {}", asset.asset, asset.bytes, asset.sha256);
    }
}

#[test]
fn hex_is_lowercase_and_two_digits_per_byte() {
    assert_eq!(to_hex(&[0x00, 0x0f, 0xab, 0xff]), "000fabff");
    assert_eq!(to_hex(&[]), "");
}

#[test]
fn binary_source_names() {
    assert_eq!(BinarySource::Managed.as_str(), "managed");
    assert_eq!(BinarySource::Custom.as_str(), "custom");
}

// ---------------------------------------------------------------------------
// -progress parser
// ---------------------------------------------------------------------------

#[test]
fn progress_blocks_close_on_the_progress_line() {
    let mut parser = ProgressParser::default();
    assert!(parser.feed("frame=120").is_none());
    assert!(parser.feed("out_time_us=4000000").is_none());
    assert!(parser.feed("drop_frames=2").is_none());
    assert!(parser.feed("dup_frames=1").is_none());
    let block = parser.feed("progress=continue").expect("a block");
    assert_eq!(block.frame, 120);
    assert_eq!(block.out_time_us, Some(4_000_000));
    assert_eq!(block.drop_frames, 2);
    assert_eq!(block.dup_frames, 1);
    assert!(!block.end);

    assert!(parser.feed(" frame = 240 ").is_none());
    let last = parser.feed("progress=end").expect("the last block");
    assert_eq!(last.frame, 240);
    assert!(last.end);
}

#[test]
fn progress_parser_skips_noise_and_keeps_the_last_good_numbers() {
    let mut parser = ProgressParser::default();
    assert!(parser.feed("frame=10").is_none());
    assert!(parser.feed("frame=garbage").is_none());
    assert!(parser.feed("out_time_us=N/A").is_none());
    assert!(parser.feed("no equals sign").is_none());
    assert!(parser.feed("bitrate=1000kbits/s").is_none());
    assert!(parser.feed("").is_none());
    let block = parser.feed("progress=continue").expect("a block");
    assert_eq!(block.frame, 10);
    assert_eq!(block.out_time_us, None);
}

// ---------------------------------------------------------------------------
// stderr tail
// ---------------------------------------------------------------------------

#[test]
fn stderr_tail_keeps_the_last_lines() {
    let tail = StderrTail::default();
    for line in ["first", "", "second", "third"] {
        tail.push_line(line);
    }
    assert_eq!(tail.last(2), "second\nthird");
    assert_eq!(tail.last(10), "first\nsecond\nthird");
}

#[test]
fn stderr_tail_stays_bounded_and_cuts_on_a_character_boundary() {
    let tail = StderrTail::default();
    // Three bytes per character, so a cut at a fixed byte count can land
    // inside one; the tail must not panic and must stay valid text.
    let line = "\u{20ac}".repeat(100);
    for _ in 0..500 {
        tail.push_line(&line);
    }
    tail.push_line("the end");
    let text = lock(&tail.0).clone();
    assert!(text.len() <= 8192, "{}", text.len());
    assert!(text.ends_with("the end\n"));
    assert_eq!(tail.last(1), "the end");
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[test]
fn ffmpeg_command_turns_keys_off_unless_stdin_carries_them() {
    let path = Path::new("/opt/ffmpeg/ffmpeg");
    assert_eq!(args_of(&ffmpeg_command(path, StdinMode::Keys)), vec!["-hide_banner"]);
    assert_eq!(args_of(&ffmpeg_command(path, StdinMode::Data)), vec!["-hide_banner", "-nostdin"]);
    assert_eq!(args_of(&ffmpeg_command(path, StdinMode::Closed)), vec!["-hide_banner", "-nostdin"]);
    assert_eq!(args_of(&ffprobe_command(Path::new("/opt/ffmpeg/ffprobe"))), vec!["-hide_banner"]);
}

#[test]
fn commands_never_inherit_an_ffreport_setting() {
    let cmd = ffmpeg_command(Path::new("/opt/ffmpeg/ffmpeg"), StdinMode::Closed);
    let removed = cmd
        .as_std()
        .get_envs()
        .any(|(key, value)| key == "FFREPORT" && value.is_none());
    assert!(removed);
}
