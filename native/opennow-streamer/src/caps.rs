use crate::protocol::{ColorQuality, VideoCodec};

pub fn gstreamer_caps_string(codec: VideoCodec, color_quality: ColorQuality, width: u32, height: u32, fps: u32) -> String {
    let base = format!("width=(int){width},height=(int){height},framerate=(fraction){fps}/1");
    match codec {
        VideoCodec::AV1 => {
            let profile = if color_quality.bit_depth() >= 10 { "main-10" } else { "main" };
            format!("video/x-av1,{base},profile=(string){profile}")
        }
        VideoCodec::H265 => {
            let profile = if color_quality.bit_depth() >= 10 { "main-10" } else { "main" };
            let tier = if color_quality.bit_depth() >= 10 { "high" } else { "main" };
            format!("video/x-h265,{base},profile=(string){profile},tier=(string){tier}")
        }
        VideoCodec::H264 => {
            format!("video/x-h264,{base},profile=(string)high")
        }
    }
}

pub fn detect_preferred_codec() -> Option<VideoCodec> {
    let gpu_name = std::env::var("OPENNOW_GPU_NAME").ok()?.to_lowercase();
    if gpu_name.contains("rtx 40") || gpu_name.contains("rtx 50") {
        return Some(VideoCodec::AV1);
    }
    if gpu_name.contains("intel arc") || gpu_name.contains("intel xe") {
        return Some(VideoCodec::AV1);
    }
    if gpu_name.contains("rx 7000") || gpu_name.contains("rx 9000") {
        return Some(VideoCodec::AV1);
    }
    if gpu_name.contains("rtx") || gpu_name.contains("gtx 16") || gpu_name.contains("quadro") {
        return Some(VideoCodec::H265);
    }
    if gpu_name.contains("intel") {
        return Some(VideoCodec::H265);
    }
    if gpu_name.contains("amd") || gpu_name.contains("radeon") {
        return Some(VideoCodec::H265);
    }
    None
}
