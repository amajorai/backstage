// Pure parts of `system_audio.rs`: no device, no thread, no clock.

use super::*;

fn u16_at(bytes: &[u8], at: usize) -> u16 {
    u16::from_le_bytes([bytes[at], bytes[at + 1]])
}

fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]])
}

#[test]
fn wav_header_describes_16_bit_stereo_pcm() {
    let header = wav_header(48_000, 2, 16, 19_200);
    assert_eq!(header.len() as u64, WAV_HEADER_LEN);
    assert_eq!(&header[0..4], b"RIFF");
    assert_eq!(u32_at(&header, 4), 19_200 + 36);
    assert_eq!(&header[8..12], b"WAVE");
    assert_eq!(&header[12..16], b"fmt ");
    assert_eq!(u32_at(&header, 16), 16);
    assert_eq!(u16_at(&header, 20), 1, "integer PCM");
    assert_eq!(u16_at(&header, 22), 2);
    assert_eq!(u32_at(&header, 24), 48_000);
    assert_eq!(u32_at(&header, 28), 48_000 * 4, "byte rate");
    assert_eq!(u16_at(&header, 32), 4, "block align");
    assert_eq!(u16_at(&header, 34), 16);
    assert_eq!(&header[36..40], b"data");
    assert_eq!(u32_at(&header, 40), 19_200);
}

#[test]
fn wav_header_for_mono_44100() {
    let header = wav_header(44_100, 1, 16, 0);
    assert_eq!(u32_at(&header, 4), 36);
    assert_eq!(u32_at(&header, 28), 88_200);
    assert_eq!(u16_at(&header, 32), 2);
    assert_eq!(u32_at(&header, 40), 0);
}

#[test]
fn data_size_is_capped_below_the_32_bit_limit() {
    assert_eq!(data_bytes_for(0), 0);
    assert_eq!(data_bytes_for(10), 40);
    let cap = data_bytes_for(u64::MAX);
    assert_eq!(u64::from(cap), max_frames() * BLOCK_ALIGN);
    // RIFF size (data + 36) must still fit in 32 bits.
    assert!(u64::from(cap) + 36 <= u64::from(u32::MAX));
    assert_eq!(cap % 4, 0, "whole frames only");
}

#[test]
fn float_to_16_bit_rounds_clips_and_silences_nan() {
    assert_eq!(f32_to_i16(0.0), 0);
    assert_eq!(f32_to_i16(1.0), 32_767);
    assert_eq!(f32_to_i16(-1.0), -32_767);
    assert_eq!(f32_to_i16(0.5), 16_384);
    assert_eq!(f32_to_i16(-0.5), -16_384);
    assert_eq!(f32_to_i16(3.0), 32_767);
    assert_eq!(f32_to_i16(-7.5), -32_767);
    assert_eq!(f32_to_i16(f32::NAN), 0);
    assert_eq!(f32_to_i16(f32::INFINITY), 32_767);
}

#[test]
fn downmix_keeps_stereo_copies_mono_and_folds_centre() {
    assert_eq!(downmix_to_stereo(&[]), (0.0, 0.0));
    assert_eq!(downmix_to_stereo(&[0.25]), (0.25, 0.25));
    assert_eq!(downmix_to_stereo(&[0.1, -0.2]), (0.1, -0.2));
    let (left, right) = downmix_to_stereo(&[0.1, 0.2, 0.5, 0.9, 0.9, 0.9]);
    let centre = 0.5 * std::f32::consts::FRAC_1_SQRT_2;
    assert!((left - (0.1 + centre)).abs() < 1e-6);
    assert!((right - (0.2 + centre)).abs() < 1e-6);
}

#[test]
fn interleaved_six_channels_become_stereo_frames() {
    let samples = [
        0.5, -0.5, 0.0, 0.3, 0.3, 0.3, // frame 1
        1.0, 1.0, 0.0, 0.0, 0.0, 0.0, // frame 2
        0.9, 0.9, // partial frame, dropped
    ];
    let mut out = Vec::new();
    append_stereo_i16(&samples, 6, &mut out);
    assert_eq!(out, vec![16_384, -16_384, 32_767, 32_767]);
}

#[test]
fn interleaved_mono_is_duplicated_and_appended() {
    let mut out = vec![7, 7];
    append_stereo_i16(&[0.5, -1.0], 1, &mut out);
    assert_eq!(out, vec![7, 7, 16_384, 16_384, -32_767, -32_767]);
}

#[test]
fn frame_and_millisecond_conversions() {
    assert_eq!(frames_for_ms(1000.0, 48_000), 48_000);
    assert_eq!(frames_for_ms(33.333, 48_000), 1600);
    assert_eq!(frames_for_ms(-5.0, 48_000), 0);
    assert_eq!(frames_for_ms(f64::NAN, 48_000), 0);
    assert_eq!(ms_for_frames(44_100, 44_100), 1000.0);
    assert_eq!(ms_for_frames(10, 0), 0.0);
    assert_eq!(frames_for_nanos(1_000_000_000, 48_000), 48_000);
    assert_eq!(frames_for_nanos(-1_000_000_000, 48_000), -48_000);
    assert_eq!(frames_for_nanos(10_416, 48_000), 0, "just under half a frame is 0 frames");
    assert_eq!(frames_for_nanos(10_417, 48_000), 1);
    assert_eq!(frames_for_nanos(0, 48_000), 0);
}

#[test]
fn signed_nanos_works_both_ways() {
    let origin = Instant::now();
    let later = origin + Duration::from_millis(250);
    assert_eq!(signed_nanos(later, origin), 250_000_000);
    assert_eq!(signed_nanos(origin, later), -250_000_000);
    assert_eq!(signed_nanos(origin, origin), 0);
}

#[test]
fn packet_on_time_is_appended_as_it_is() {
    let placed = place_packet(4800, 4800, 480, 960);
    assert_eq!(placed, Placement { silence_frames: 0, skip_frames: 0 });
    // Jitter inside the tolerance: still appended, no click.
    assert_eq!(place_packet(4800, 4805, 480, 960), Placement { silence_frames: 0, skip_frames: 0 });
    assert_eq!(place_packet(4800, 4790, 480, 960), Placement { silence_frames: 0, skip_frames: 0 });
}

#[test]
fn packet_after_a_quiet_gap_gets_silence_before_it() {
    // Nothing played for one second at 48 kHz: the packet belongs at 52 800.
    let placed = place_packet(4800, 52_800, 480, 960);
    assert_eq!(placed, Placement { silence_frames: 48_000, skip_frames: 0 });
}

#[test]
fn packet_overlapping_filled_silence_is_cut_at_the_front() {
    // The filler went 2 000 frames past where this packet starts.
    let placed = place_packet(10_000, 8_000, 4_800, 960);
    assert_eq!(placed, Placement { silence_frames: 0, skip_frames: 2_000 });
}

#[test]
fn packet_entirely_in_the_past_is_dropped() {
    let placed = place_packet(10_000, 2_000, 480, 960);
    assert_eq!(placed.skip_frames, 480);
}

#[test]
fn packet_before_the_span_start_keeps_only_its_tail() {
    // Pre-roll packet: starts 300 frames before track frame 0.
    let placed = place_packet(0, -300, 480, 960);
    assert_eq!(placed, Placement { silence_frames: 0, skip_frames: 300 });
    // Entirely before the start.
    assert_eq!(place_packet(0, -900, 480, 960).skip_frames, 480);
}

#[test]
fn silence_fill_only_beyond_the_tolerance() {
    assert_eq!(silence_to_fill(1000, 1500, 960), 0);
    assert_eq!(silence_to_fill(1000, 1960, 960), 0);
    assert_eq!(silence_to_fill(1000, 1961, 960), 961);
    assert_eq!(silence_to_fill(1000, -50, 960), 0);
    assert_eq!(silence_to_fill(0, 48_000, 0), 48_000);
}

#[test]
fn span_alignment_pads_or_cuts_to_the_screen_length() {
    assert_eq!(align_to(48_000, 48_000), Align::Exact);
    assert_eq!(align_to(47_000, 48_000), Align::Pad(1_000));
    assert_eq!(align_to(60_000, 48_000), Align::Truncate(48_000));
}

#[test]
fn spans_line_up_with_paused_screen_segments() {
    // Segment 1: 2.5 s, segment 2 starts at base 2500 ms and lasts 1.25 s.
    let rate = 48_000;
    let end_one = frames_for_ms(2500.0, rate);
    let base_two = frames_for_ms(2500.0, rate);
    let end_two = base_two + frames_for_ms(1250.0, rate);
    assert_eq!(end_one, base_two, "the second span starts where the first ended");
    assert_eq!(ms_for_frames(end_two, rate), 3750.0);
}

#[test]
fn track_source_has_offset_zero_and_the_real_duration() {
    let track = track_source(72_000, 48_000).expect("a track");
    assert_eq!(track.path, SYSTEM_AUDIO_FILE);
    assert_eq!(track.offset_ms, 0.0);
    assert_eq!(track.duration_ms, 1500.0);
    let rounded = track_source(1, 44_100).expect("a track");
    assert_eq!(rounded.duration_ms, 0.0);
    assert!(track_source(0, 48_000).is_none());
    assert!(track_source(10, 0).is_none());
}
