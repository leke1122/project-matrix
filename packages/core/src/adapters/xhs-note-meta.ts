/** 小红书笔记链接与类型（搜索/详情 API 字段不统一时的归一化） */

export type XhsNoteType = "video" | "image" | "unknown";

export function buildXhsNoteUrl(noteId: string, existingUrl?: string): string | undefined {
  const url = (existingUrl ?? "").trim();
  if (url && /^https?:\/\//i.test(url)) return url;

  const id = noteId.trim();
  if (!id) return undefined;

  if (/^https?:\/\//i.test(id)) return id;

  return `https://www.xiaohongshu.com/explore/${encodeURIComponent(id)}`;
}

export function parseXhsNoteType(raw: Record<string, unknown>): XhsNoteType {
  const noteCard = raw.noteCard as Record<string, unknown> | undefined;
  const candidates = [
    raw.type,
    raw.note_type,
    raw.noteType,
    raw.model_type,
    noteCard?.type,
    noteCard?.noteType,
    noteCard?.model_type,
  ];

  for (const v of candidates) {
    const s = String(v ?? "").toLowerCase();
    if (!s) continue;
    if (
      s.includes("video") ||
      s === "2" ||
      s.includes("视频")
    ) {
      return "video";
    }
    if (
      s.includes("normal") ||
      s.includes("image") ||
      s.includes("图文") ||
      s === "1" ||
      s.includes("图集")
    ) {
      return "image";
    }
  }

  if (raw.video || raw.video_info || noteCard?.video) return "video";
  if (raw.image_list || raw.images || noteCard?.cover) return "image";

  return "unknown";
}

export function formatXhsNoteTypeLabel(t: XhsNoteType): string {
  switch (t) {
    case "video":
      return "视频";
    case "image":
      return "图文";
    default:
      return "未知";
  }
}
