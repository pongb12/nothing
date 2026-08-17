use std::sync::Mutex;

static WASAPI_EXCLUSIVE_ENABLED: Mutex<bool> = Mutex::new(false);

pub fn set_wasapi_exclusive(enabled: bool) {
    if let Ok(mut flag) = WASAPI_EXCLUSIVE_ENABLED.lock() {
        *flag = enabled;
    }
}

pub fn is_wasapi_exclusive() -> bool {
    WASAPI_EXCLUSIVE_ENABLED.lock().map(|f| *f).unwrap_or(false)
}

pub fn configure_audio_pipeline() -> Vec<String> {
    let mut args = Vec::new();
    if cfg!(target_os = "windows") && is_wasapi_exclusive() {
        args.push("wasapi2exclusive=true".to_owned());
        args.push("buffer-time=10000".to_owned());
        args.push("low-latency=true".to_owned());
    }
    args
}
