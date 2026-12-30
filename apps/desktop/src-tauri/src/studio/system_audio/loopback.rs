//! The loopback stream of the playback device (Windows).

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::Arc;
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Data, ErrorKind, FromSample, InputCallbackInfo, SampleFormat, SizedSample};

use super::{append_stereo_i16, Msg, Packet};

/// Keeps the cpal stream alive; dropping it stops the capture.
pub struct Stream {
    _stream: cpal::Stream,
}

fn to_f32<T>(data: &Data) -> Option<Vec<f32>>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let slice = data.as_slice::<T>()?;
    Some(slice.iter().map(|sample| <f32 as FromSample<T>>::from_sample_(*sample)).collect())
}

fn samples_as_f32(data: &Data) -> Option<Vec<f32>> {
    match data.sample_format() {
        SampleFormat::F32 => data.as_slice::<f32>().map(<[f32]>::to_vec),
        SampleFormat::F64 => to_f32::<f64>(data),
        SampleFormat::I16 => to_f32::<i16>(data),
        SampleFormat::I32 => to_f32::<i32>(data),
        SampleFormat::U16 => to_f32::<u16>(data),
        SampleFormat::U8 => to_f32::<u8>(data),
        SampleFormat::I8 => to_f32::<i8>(data),
        _ => None,
    }
}

/// Opens loopback capture on the default output device and starts it.
/// Returns the stream and the sample rate of the track.
pub fn open(tx: Sender<Msg>) -> Result<(Stream, u32), String> {
    let host = cpal::default_host();
    let device = host.default_output_device().ok_or_else(|| {
        "No playback device was found, so there is no system audio to record.".to_string()
    })?;
    let supported = device
        .default_output_config()
        .map_err(|e| format!("The playback device did not report its format: {e}"))?;
    let sample_format = supported.sample_format();
    let config = supported.config();
    let channels = config.channels;
    let rate = config.sample_rate;

    let data_tx = tx.clone();
    let on_data = move |data: &Data, info: &InputCallbackInfo| {
        // Map cpal's capture time onto the `Instant` clock the recorder
        // uses: now, minus how long ago the first frame was captured.
        let now = Instant::now();
        let stamp = info.timestamp();
        let delay = stamp.callback.duration_since(stamp.capture);
        let capture = now.checked_sub(delay).unwrap_or(now);
        let Some(floats) = samples_as_f32(data) else {
            return;
        };
        let mut samples = Vec::new();
        append_stereo_i16(&floats, channels, &mut samples);
        if samples.is_empty() {
            return;
        }
        let _ = data_tx.send(Msg::Packet(Packet { capture, samples }));
    };

    let lost_sent = Arc::new(AtomicBool::new(false));
    let error_tx = tx;
    let on_error = move |error: cpal::Error| {
        // A glitch or a reroute that cpal handled is not the end.
        if matches!(error.kind(), ErrorKind::Xrun | ErrorKind::DeviceChanged) {
            return;
        }
        if !lost_sent.swap(true, Ordering::SeqCst) {
            let _ = error_tx.send(Msg::Lost);
        }
    };

    let stream = device
        .build_input_stream_raw(
            config,
            sample_format,
            on_data,
            on_error,
            Some(Duration::from_secs(5)),
        )
        .map_err(|e| format!("System audio could not be opened: {e}"))?;
    stream
        .play()
        .map_err(|e| format!("System audio could not be started: {e}"))?;
    Ok((Stream { _stream: stream }, rate))
}
