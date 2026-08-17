#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod backend;
#[cfg(feature = "gstreamer")]
mod gstreamer_backend;
#[cfg(feature = "gstreamer")]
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
mod input;
mod protocol;
mod runtime;
mod shortcuts;
mod sdp;

use std::io;
use std::sync::mpsc;

use backend::create_backend;
use protocol::Event;

fn main() -> io::Result<()> {
    let (event_sender, event_receiver) = mpsc::channel::<Event>();
    let backend = create_backend(Some(event_sender));
    let mut runtime = runtime::Runtime::new(backend);
    runtime.run(event_receiver)
}
