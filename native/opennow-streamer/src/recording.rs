use std::collections::VecDeque;
use std::sync::Mutex;

pub struct CircularVideoBuffer {
    inner: Mutex<BufferInner>,
    capacity_bytes: usize,
}

struct BufferInner {
    chunks: VecDeque<VideoChunk>,
    total_bytes: usize,
    last_keyframe_offset: Option<usize>,
}

#[derive(Clone)]
pub struct VideoChunk {
    pub data: Vec<u8>,
    pub pts: u64,
    pub is_keyframe: bool,
    pub codec: String,
    pub width: u32,
    pub height: u32,
}

impl CircularVideoBuffer {
    pub fn new(duration_secs: u32, bitrate_kbps: u32) -> Self {
        let capacity_bytes = (duration_secs as usize).saturating_mul(bitrate_kbps as usize).saturating_mul(125);
        Self {
            inner: Mutex::new(BufferInner {
                chunks: VecDeque::new(),
                total_bytes: 0,
                last_keyframe_offset: None,
            }),
            capacity_bytes,
        }
    }

    pub fn push(&self, chunk: VideoChunk) {
        let mut inner = self.inner.lock().unwrap();
        let size = chunk.data.len();

        if chunk.is_keyframe {
            inner.last_keyframe_offset = Some(inner.chunks.len());
        }

        inner.chunks.push_back(chunk);
        inner.total_bytes += size;

        while inner.total_bytes > self.capacity_bytes && inner.chunks.len() > 1 {
            if let Some(removed) = inner.chunks.pop_front() {
                inner.total_bytes -= removed.data.len();
                if let Some(offset) = &mut inner.last_keyframe_offset {
                    if *offset > 0 {
                        *offset -= 1;
                    } else {
                        inner.last_keyframe_offset = None;
                    }
                }
            }
        }
    }

    pub fn export_last_n_seconds(&self, n_secs: u64, average_bitrate_kbps: u32) -> Vec<VideoChunk> {
        let inner = self.inner.lock().unwrap();
        let target_bytes = (n_secs as usize).saturating_mul(average_bitrate_kbps as usize).saturating_mul(125);

        let start_offset = inner.chunks.len().saturating_sub(
            inner.chunks.len().saturating_mul(target_bytes) / inner.total_bytes.max(1),
        );

        let keyframe_offset = inner.last_keyframe_offset.unwrap_or(start_offset);
        let start = keyframe_offset.min(inner.chunks.len());

        inner.chunks.iter().skip(start).cloned().collect()
    }

    pub fn clear(&self) {
        let mut inner = self.inner.lock().unwrap();
        inner.chunks.clear();
        inner.total_bytes = 0;
        inner.last_keyframe_offset = None;
    }

    pub fn estimated_duration_ms(&self) -> u64 {
        let inner = self.inner.lock().unwrap();
        if inner.chunks.len() < 2 {
            return 0;
        }
        let first_pts = inner.chunks.front().map(|c| c.pts).unwrap_or(0);
        let last_pts = inner.chunks.back().map(|c| c.pts).unwrap_or(0);
        last_pts.saturating_sub(first_pts)
    }
}
