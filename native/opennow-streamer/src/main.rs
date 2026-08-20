#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod backend;
#[cfg(feature = "gstreamer")]
mod gstreamer_backend;
// Present/input policy helpers are pure Rust and stay available for unit tests
// even when the optional GStreamer feature is off.
mod gstreamer_config;
#[cfg(feature = "gstreamer")]
mod gstreamer_input;
#[cfg(feature = "gstreamer")]
mod gstreamer_liveness;
#[cfg(feature = "gstreamer")]
mod gstreamer_pipeline;
#[cfg(feature = "gstreamer")]
mod gstreamer_platform;
#[cfg(feature = "gstreamer")]
mod gstreamer_transitions;
#[cfg(feature = "gstreamer")]
mod internal_renderer;
mod input;
mod nvst_video;
mod protocol;
mod runtime;
mod shortcuts;
mod sdp;
#[cfg(target_os = "windows")]
mod windows_dpi;

use std::io;
use std::sync::mpsc;

use backend::create_backend;
use protocol::Event;

fn main() -> io::Result<()> {

    #[cfg(target_os = "windows")]
    windows_dpi::enable_per_monitor_awareness();

    let stdin = io::stdin();

    let (event_sender, event_receiver) = mpsc::channel::<Event>();
    let backend = create_backend(Some(event_sender));
    let mut runtime = runtime::Runtime::new(backend);
    runtime.run(event_receiver)
}
