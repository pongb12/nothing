export interface ChangelogEntry {
  version: string;
  date: string;
  sections: ChangelogSection[];
}

export interface ChangelogSection {
  title: string;
  items: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "0.5.5",
    date: "2026-07-23",
    sections: [
      {
        title: "Upscale Mode Modernization",
        items: [
          "Chế độ Upscale mới: Native, FSR, Anime4K",
          "Phát hiện GPU tự động đề xuất chế độ phù hợp nhất",
          "Bộ lọc FSR — AMD FidelityFX Edge Adaptive Spatial Upsampling",
          "Bộ lọc Anime4K — nâng cấp hình ảnh tối ưu cho nội dung hoạt hình",
        ],
      },
      {
        title: "Stream Health",
        items: [
          "Chip trạng thái stream trực tiếp: Good/Fair/Poor/Connecting",
          "Lưu dữ liệu sức khỏe phiên khi kết thúc stream",
          "Theo dõi RTT, jitter, FPS, mất gói, thay đổi độ phân giải",
          "Hỗ trợ cả Chromium WebRTC và Native Streamer",
        ],
      },
      {
        title: "Bug Fixes",
        items: [
          "Sửa lỗi Stream Health không thu thập dữ liệu trong phiên chơi",
          "Sửa lỗi storeSessionHealth không bao giờ được gọi",
          "Sửa lỗi getStreamHealthSummary không được sử dụng trong giao diện",
        ],
      },
    ],
  },
  {
    version: "0.5.4",
    date: "2026-07-15",
    sections: [
      {
        title: "New Features",
        items: [
          "Tự động tạo phiên thay thế khi phiên GFN hết hạn",
        ],
      },
      {
        title: "Bug Fixes",
        items: [
          "Sửa lỗi Discord Rich Presence hiển thị mã số thay vì tên game",
        ],
      },
    ],
  },
];
