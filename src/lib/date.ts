export function isMacOS(): boolean {
  if (typeof navigator === "undefined") return true;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

export function formatShortcut(keys: "newChecklist" | "newText" | "search" | "close" | "save"): string {
  const mac = isMacOS();
  switch (keys) {
    case "newChecklist":
      return mac ? "⌘N" : "Ctrl+N";
    case "newText":
      return mac ? "⌘⇧N" : "Ctrl+Shift+N";
    case "search":
      return mac ? "⌘⇧F" : "Ctrl+Shift+F";
    case "close":
      return mac ? "⌘W" : "Ctrl+W";
    case "save":
      return mac ? "⌘S" : "Ctrl+S";
  }
}

export function formatLocalDateYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getLocalToday(): string {
  return formatLocalDateYMD(new Date());
}

export function getLocalTomorrow(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return formatLocalDateYMD(d);
}

export function formatDueDateLabel(dueDate: string | null, today = getLocalToday()): string {
  if (!dueDate) return "";
  if (dueDate === today) return "今天";
  const tomorrow = getLocalTomorrow();
  if (dueDate === tomorrow) return "明天";

  const parts = dueDate.split("-");
  if (parts.length !== 3) return dueDate;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const curYear = new Date().getFullYear();
  const md = `${month}月${day}日`;
  const formatted = year === curYear ? md : `${year}年${md}`;

  if (dueDate < today) {
    return `已逾期 · ${formatted}`;
  }
  return formatted;
}

export function formatTimestamp(ms: number): string {
  const date = new Date(ms);
  const now = new Date();
  const todayStr = formatLocalDateYMD(now);
  const targetStr = formatLocalDateYMD(date);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");

  if (targetStr === todayStr) {
    return `今天 ${hh}:${mm}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (targetStr === formatLocalDateYMD(yesterday)) {
    return `昨天 ${hh}:${mm}`;
  }

  const month = date.getMonth() + 1;
  const day = date.getDate();
  if (date.getFullYear() === now.getFullYear()) {
    return `${month}月${day}日 ${hh}:${mm}`;
  }
  return `${date.getFullYear()}年${month}月${day}日`;
}

export function formatReminderShort(ms: number): string {
  const d = new Date(ms);
  const todayStr = getLocalToday();
  const targetStr = formatLocalDateYMD(d);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (targetStr === todayStr) {
    return `今天 ${hh}:${mm}`;
  }
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`;
}

export function toLocalDateTimeInputValue(ms?: number | null): string {
  const d = ms ? new Date(ms) : new Date(Date.now() + 30 * 60 * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${day}T${hh}:${mm}`;
}
