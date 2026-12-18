import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Flag,
  LayoutGrid,
  List,
  ListTodo,
  Monitor,
  MoreHorizontal,
  Pin,
  PlayCircle,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { EmptyStateIcon } from "../../components/EmptyStateIcon";
import { FloatingPopover } from "../../components/FloatingPopover";
import { formatDueDateLabel, formatTimestamp, getLocalToday } from "../../lib/date";
import { ipc } from "../../lib/ipc/client";
import { getPriorityMeta } from "../../lib/priority";
import { getStatusMeta, resolveTaskStatus } from "../../lib/status";
import { NOTE_COLORS, NOTE_COLOR_MAP } from "../../lib/theme";
import type {
  NoteColor,
  NoteDetail,
  NotePartition,
  NoteSummary,
  PreviewTask,
} from "../../types/note";

interface NotesGridViewProps {
  partition: NotePartition;
  items: NoteSummary[];
  keyword: string;
  loading: boolean;
  onOpenNote: (noteId: string) => void;
  onTogglePreviewTask: (task: PreviewTask) => Promise<void>;
  onChangeColor: (note: NoteSummary, color: NoteColor) => Promise<void>;
  onMoveToPrimary: (noteId: string) => Promise<void>;
  onExportNote: (noteId: string) => Promise<void>;
  onTrashNote: (note: NoteSummary) => Promise<void>;
  onRestoreNote: (note: NoteSummary) => Promise<void>;
  onPurgeNote: (note: NoteSummary) => Promise<void>;
  onCreateNote: (kind: "checklist" | "text") => void;
  onClearSearch: () => void;
  onSwitchPartition: (target: NotePartition) => void;
}

export function NotesGridView({
  partition,
  items,
  keyword,
  loading,
  onOpenNote,
  onTogglePreviewTask,
  onChangeColor,
  onMoveToPrimary,
  onExportNote,
  onTrashNote,
  onRestoreNote,
  onPurgeNote,
  onCreateNote,
  onClearSearch,
  onSwitchPartition,
}: NotesGridViewProps) {
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [kindFilter, setKindFilter] = useState<"all" | "checklist" | "text">("all");
  const [menuNoteId, setMenuNoteId] = useState<string | null>(null);
  const [previewDetail, setPreviewDetail] = useState<NoteDetail | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<NoteSummary | null>(null);

  useEffect(() => {
    const closeMenu = () => setMenuNoteId(null);
    document.addEventListener("click", closeMenu);
    return () => document.removeEventListener("click", closeMenu);
  }, []);

  const isTrash = partition === "trash";
  const today = getLocalToday();
  const checklistCount = items.filter((n) => n.kind === "checklist").length;
  const textCount = items.filter((n) => n.kind === "text").length;
  const visibleItems =
    isTrash || kindFilter === "all"
      ? items
      : items.filter((n) => n.kind === kindFilter);

  const handleCardClick = async (note: NoteSummary) => {
    if (isTrash) {
      try {
        const detail = await ipc.getNote(note.id);
        setPreviewDetail(detail);
      } catch {
        // ignore
      }
    } else {
      onOpenNote(note.id);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold leading-[30px] text-[var(--text-primary)]">
            {isTrash ? "回收站" : "便签墙"}
          </h1>
          <p className="mt-0.5 text-[13px] leading-[19px] text-[var(--text-secondary)]">
            {isTrash
              ? "已移至回收站的便签可只读预览、恢复或永久删除，暂不自动清理"
              : "汇总所有桌面贴纸（含清单与文本便签），点击卡片打开或聚焦浮窗"}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {!isTrash && (
            <div
              role="tablist"
              aria-label="便签类型筛选"
              className="flex items-center gap-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 text-[12.5px]"
            >
              {(
                [
                  { key: "all", label: "全部", count: items.length },
                  { key: "checklist", label: "清单", count: checklistCount },
                  { key: "text", label: "文本", count: textCount },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  role="tab"
                  aria-selected={kindFilter === opt.key}
                  onClick={() => setKindFilter(opt.key)}
                  className={`flex items-center gap-1.5 rounded-[7px] px-2.5 py-1 font-medium transition tabular-nums ${
                    kindFilter === opt.key
                      ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className="text-[11px] opacity-75">{opt.count}</span>
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
            <button
              type="button"
              aria-label="网格视图"
              title="网格瀑布流"
              onClick={() => setViewMode("grid")}
              className={`rounded-[7px] p-1.5 transition ${
                viewMode === "grid"
                  ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="列表视图"
              title="列表视图"
              onClick={() => setViewMode("list")}
              className={`rounded-[7px] p-1.5 transition ${
                viewMode === "list"
                  ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
              }`}
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Empty States */}
      {loading && items.length === 0 ? (
        <div className="rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center text-[13px] text-[var(--text-muted)]">
          正在加载...
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-14 text-center">
          {keyword.trim() ? (
            <>
              <EmptyStateIcon variant="search" />
              <div className="mt-3 text-[15px] font-semibold text-[var(--text-primary)]">
                未找到匹配的便签
              </div>
              <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                {isTrash ? "回收站" : "便签墙"}中没有包含“{keyword.trim()}”的记录
              </p>
              <div className="mt-4 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClearSearch}
                  className="rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                >
                  清空搜索
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchPartition(isTrash ? "all" : "trash")}
                  className="rounded-[10px] bg-[var(--accent-primary)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--accent-on-primary)] hover:bg-[var(--accent-hover)]"
                >
                  {isTrash ? "返回便签墙" : "在回收站中查找"}
                </button>
              </div>
            </>
          ) : isTrash ? (
            <>
              <EmptyStateIcon variant="trash" />
              <div className="mt-3 text-[15px] font-semibold text-[var(--text-primary)]">
                回收站为空
              </div>
              <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                从更多菜单移至回收站的便签会显示在这里
              </p>
            </>
          ) : kindFilter !== "all" ? (
            <>
              <EmptyStateIcon variant={kindFilter} />
              <div className="mt-3 text-[15px] font-semibold text-[var(--text-primary)]">
                {kindFilter === "checklist" ? "还没有清单便签" : "还没有文本便签"}
              </div>
              <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                {kindFilter === "checklist"
                  ? "清单便签支持多项任务勾选、截止日期和提醒"
                  : "文本便签适合贴在桌面上随手记录灵感、备忘或草稿"}
              </p>
              <div className="mt-4 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onCreateNote(kindFilter)}
                  className="flex items-center gap-1.5 rounded-[10px] bg-[var(--accent-primary)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--accent-on-primary)] hover:bg-[var(--accent-hover)]"
                >
                  <Plus className="h-4 w-4" />
                  {kindFilter === "checklist" ? "新建清单便签" : "新建文本便签"}
                </button>
                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setKindFilter("all")}
                    className="rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                  >
                    查看全部 ({items.length})
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <EmptyStateIcon variant="notes" />
              <div className="mt-3 text-[15px] font-semibold text-[var(--text-primary)]">
                便签墙还是空的
              </div>
              <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                新建清单便签或纯文本便签，贴在桌面随时记录
              </p>
              <div className="mt-4 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onCreateNote("checklist")}
                  className="flex items-center gap-1.5 rounded-[10px] bg-[var(--accent-primary)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--accent-on-primary)] hover:bg-[var(--accent-hover)]"
                >
                  <Plus className="h-4 w-4" />
                  新建清单便签
                </button>
                <button
                  type="button"
                  onClick={() => onCreateNote("text")}
                  className="rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                >
                  新建文本便签
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div
          className={
            viewMode === "grid"
              ? "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
              : "flex flex-col gap-2.5"
          }
        >
          {visibleItems.map((note) => {
            const allDone =
              note.kind === "checklist" &&
              note.progress.total > 0 &&
              note.progress.completed === note.progress.total;
            const remainingMore =
              note.kind === "checklist"
                ? Math.max(0, note.progress.total - note.previewTasks.length)
                : 0;
            const dotColor = NOTE_COLOR_MAP[note.color]?.dot ?? "#F5C842";

            if (viewMode === "list") {
              return (
                <div
                  key={note.id}
                  data-color={note.color}
                  onClick={() => handleCardClick(note)}
                  className={`group relative flex cursor-pointer items-center gap-3 rounded-[14px] border px-4 py-3 shadow-[var(--note-card-shadow)] transition hover:shadow-[var(--shadow-card-hover)] ${
                    isTrash
                      ? "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                      : "border-[var(--note-border)] bg-[var(--note-bg)]"
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20"
                    style={{ backgroundColor: dotColor }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`truncate text-[14.5px] font-semibold ${
                          isTrash ? "text-[var(--text-primary)]" : "text-[var(--note-text)]"
                        }`}
                      >
                        {note.displayTitle}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                          !isTrash && allDone
                            ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                            : isTrash
                              ? "bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                              : "bg-[var(--note-pill-bg)] text-[var(--note-text-secondary)]"
                        }`}
                      >
                        {note.kind === "checklist"
                          ? note.progress.total === 0
                            ? "空清单"
                            : allDone
                              ? "✓ 清单完成"
                              : note.progress.inProgress > 0
                                ? `清单 · ${note.progress.inProgress} 进行中 · ${note.progress.completed}/${note.progress.total}`
                                : `清单 · ${note.progress.completed}/${note.progress.total}`
                          : "文本便签"}
                      </span>
                      {!isTrash && note.isOpen && (
                        <span
                          title="已在桌面打开"
                          className="h-2 w-2 rounded-full bg-[var(--success-text)]"
                        />
                      )}
                      {!isTrash && note.pinned && (
                        <Pin className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                      )}
                    </div>
                    {note.excerpt && (
                      <p
                        className={`mt-0.5 truncate text-[12.5px] ${
                          isTrash
                            ? "text-[var(--text-secondary)]"
                            : "text-[var(--note-text-secondary)]"
                        }`}
                      >
                        {note.excerpt}
                      </p>
                    )}
                  </div>
                  <span
                    title={isTrash && note.deletedAt ? "删除时间" : "最后更新时间"}
                    className={`shrink-0 text-[11.5px] tabular-nums ${
                      isTrash ? "text-[var(--text-muted)]" : "text-[var(--note-text-muted)]"
                    }`}
                  >
                    {isTrash && note.deletedAt ? "删除于 " : "更新于 "}
                    {formatTimestamp(isTrash && note.deletedAt ? note.deletedAt : note.updatedAt)}
                  </span>
                  {isTrash ? (
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        aria-label="恢复便签"
                        title="恢复"
                        onClick={() => onRestoreNote(note)}
                        className="rounded-[8px] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--accent-primary)]"
                      >
                        <RotateCcw className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="永久删除"
                        title="永久删除"
                        onClick={() => setPurgeTarget(note)}
                        className="rounded-[8px] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label="打开便签"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenNote(note.id);
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-[var(--note-pill-bg)] text-[var(--note-text)] transition hover:brightness-95 dark:hover:bg-white/15 dark:hover:brightness-100"
                    >
                      <ArrowUpRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              );
            }

            // Bento Masonry Card
            return (
              <article
                key={note.id}
                data-color={note.color}
                onClick={() => handleCardClick(note)}
                className={`group relative flex min-h-[156px] cursor-pointer flex-col justify-between overflow-hidden rounded-[16px] border p-4 shadow-[var(--note-card-shadow)] transition duration-150 hover:-translate-y-0.5 hover:shadow-[var(--shadow-card-hover)] ${
                  isTrash
                    ? "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                    : "border-[var(--note-border)] bg-[var(--note-bg)]"
                }`}
              >
                <div>
                  {/* Top Meta Row */}
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                        isTrash
                          ? "bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                          : allDone
                            ? "bg-[var(--success-bg)]/75 text-[var(--success-text)]"
                            : "bg-[var(--note-surface)] text-[var(--note-text-secondary)]"
                      }`}
                    >
                      {isTrash ? (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20"
                          style={{ backgroundColor: dotColor }}
                        />
                      ) : note.kind === "checklist" ? (
                        allDone ? (
                          <CheckCircle2 className="h-3 w-3 shrink-0" />
                        ) : (
                          <ListTodo className="h-3 w-3 shrink-0 text-[var(--note-tone-accent)]" />
                        )
                      ) : (
                        <FileText className="h-3 w-3 shrink-0 text-[var(--note-tone-accent)]" />
                      )}
                      {note.kind === "checklist"
                        ? note.progress.total === 0
                          ? "空清单"
                          : allDone
                            ? `清单 · 全部完成`
                            : `清单 ${note.progress.completed}/${note.progress.total}`
                        : "文本便签"}
                    </span>

                    {!isTrash && (
                      <div className="flex items-center gap-1.5">
                        {note.kind === "checklist" && !allDone && note.progress.inProgress > 0 && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F766E] tabular-nums dark:text-[#5EEAD4]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#0D9488] dark:bg-[#2DD4BF]" />
                            {note.progress.inProgress} 进行中
                          </span>
                        )}
                        {note.isOpen && (
                          <span
                            title="已在桌面打开"
                            aria-label="已在桌面打开"
                            className="h-2 w-2 rounded-full bg-[var(--success-text)] ring-2 ring-[var(--note-pill-bg)]"
                          />
                        )}
                        {note.pinned && (
                          <span title="已置顶" aria-label="已置顶">
                            <Pin className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Card Title */}
                  <h3
                    className={`line-clamp-2 text-[15.5px] font-semibold leading-[22px] tracking-[-0.01em] ${
                      isTrash ? "text-[var(--text-primary)]" : "text-[var(--note-text)]"
                    }`}
                  >
                    {note.displayTitle}
                  </h3>

                  {/* Content Preview */}
                  <div className="mt-2.5">
                    {note.kind === "checklist" ? (
                      note.previewTasks.length > 0 ? (
                        <ul className="space-y-1.5">
                          {note.previewTasks.map((t) => {
                            const pMeta = getPriorityMeta(t.priority);
                            const hasPriority = Boolean(t.priority && t.priority !== "none");
                            const hasRemark = (t.remark ?? "").trim().length > 0;
                            const isInProgress =
                              !t.completed && resolveTaskStatus(t.status, null) === "in_progress";
                            const hasMeta =
                              isInProgress ||
                              (hasPriority && !t.completed) ||
                              Boolean(t.dueDate) ||
                              hasRemark;
                            return (
                              <li
                                key={t.id}
                                className={`rounded-[9px] px-2 py-1.5 text-[13px] leading-[19px] ${
                                  isTrash
                                    ? "bg-[var(--bg-input)]/70"
                                    : "bg-[var(--note-surface)]"
                                }`}
                              >
                                <div className="flex items-start gap-2">
                                  <button
                                    type="button"
                                    disabled={isTrash}
                                    aria-label={t.completed ? `取消完成：${t.title}` : `完成：${t.title}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (!isTrash) {
                                        void onTogglePreviewTask(t);
                                      }
                                    }}
                                    className={`mt-[2px] flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition ${
                                      t.completed
                                        ? isTrash
                                          ? "border-[var(--text-muted)]/60 bg-[var(--text-muted)]/60 text-white"
                                          : "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-on-primary)]"
                                        : isTrash
                                          ? "border-[var(--border-strong)] bg-[var(--bg-input)]/70"
                                          : isInProgress
                                            ? "border-[#0D9488] bg-[#F0FDFA]/90 dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/16"
                                            : hasPriority
                                              ? pMeta.checkboxClass
                                              : "border-black/25 bg-white/55 hover:border-[var(--note-tone-accent)] dark:border-white/30 dark:bg-black/25"
                                    }`}
                                  >
                                    {t.completed ? (
                                      <Check className="h-2.5 w-2.5" strokeWidth={3} />
                                    ) : isInProgress ? (
                                      <span className="h-1.5 w-1.5 rounded-full bg-[#0D9488] dark:bg-[#2DD4BF]" />
                                    ) : null}
                                  </button>
                                  <span
                                    className={`min-w-0 flex-1 line-clamp-2 break-words [overflow-wrap:anywhere] ${
                                      t.completed
                                        ? isTrash
                                          ? "text-[var(--text-muted)] line-through"
                                          : "text-[var(--note-text-muted)] line-through"
                                        : isTrash
                                          ? "text-[var(--text-primary)]"
                                          : "text-[var(--note-text)]"
                                    }`}
                                  >
                                    {t.title}
                                  </span>
                                </div>

                                {hasMeta && (
                                  <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-[23px]">
                                    {isInProgress && (
                                      <span
                                        title="进行中"
                                        className={`inline-flex h-[18px] items-center gap-0.5 rounded-full px-1.5 text-[10px] font-semibold leading-none ${
                                          isTrash
                                            ? "bg-[var(--bg-surface-hover)] text-[var(--text-muted)]"
                                            : getStatusMeta("in_progress").pillClass
                                        }`}
                                      >
                                        <PlayCircle className="h-2.5 w-2.5 shrink-0" />
                                        <span>进行中</span>
                                      </span>
                                    )}
                                    {hasPriority && !t.completed && (
                                      <span
                                        title={pMeta.label}
                                        className={`inline-flex h-[18px] items-center gap-0.5 rounded-full px-1.5 text-[10px] font-semibold leading-none ${
                                          isTrash
                                            ? "bg-[var(--bg-surface-hover)] text-[var(--text-muted)]"
                                            : pMeta.pillClass
                                        }`}
                                      >
                                        <Flag className="h-2.5 w-2.5 shrink-0 fill-current" />
                                        <span>{pMeta.shortLabel}</span>
                                      </span>
                                    )}
                                    {t.dueDate && (
                                      <span
                                        className={`inline-flex h-[18px] items-center rounded-full px-1.5 text-[10px] font-medium leading-none tabular-nums ${
                                          !isTrash && !t.completed && t.dueDate < today
                                            ? "bg-[var(--danger-bg)] text-[var(--danger-text)]"
                                            : isTrash
                                              ? "bg-[var(--bg-surface-hover)] text-[var(--text-muted)]"
                                              : "bg-[var(--note-pill-bg)] text-[var(--note-text-secondary)]"
                                        }`}
                                      >
                                        {formatDueDateLabel(t.dueDate, today)}
                                      </span>
                                    )}
                                    {hasRemark && (
                                      <span
                                        title={`备注：${t.remark}`}
                                        aria-label={`备注：${t.remark}`}
                                        className={`inline-flex h-[18px] items-center gap-0.5 rounded-full px-1.5 text-[10px] font-medium leading-none ${
                                          isTrash
                                            ? "bg-[var(--bg-surface-hover)] text-[var(--text-muted)]"
                                            : "bg-[var(--note-pill-bg)] text-[var(--note-text-muted)]"
                                        }`}
                                      >
                                        <FileText className="h-2.5 w-2.5 shrink-0" />
                                        <span>备注</span>
                                      </span>
                                    )}
                                  </div>
                                )}
                              </li>
                            );
                          })}
                          {remainingMore > 0 && (
                            <li
                              className={`px-1 text-[11.5px] font-medium ${
                                isTrash ? "text-[var(--text-muted)]" : "text-[var(--note-text-muted)]"
                              }`}
                            >
                              +{remainingMore} 项更多
                            </li>
                          )}
                        </ul>
                      ) : (
                        <p
                          className={`text-[12.5px] ${
                            isTrash ? "text-[var(--text-muted)]/85" : "text-[var(--note-text-muted)]"
                          }`}
                        >
                          空清单
                        </p>
                      )
                    ) : (
                      <p
                        className={`line-clamp-3 whitespace-pre-wrap text-[13.5px] leading-[20px] ${
                          isTrash
                            ? "text-[var(--text-secondary)]"
                            : "text-[var(--note-text-secondary)]"
                        }`}
                      >
                        {note.excerpt || "（无更多正文）"}
                      </p>
                    )}
                  </div>
                </div>

                {/* Footer */}
                <div
                  className={`mt-3.5 flex items-center justify-between gap-2 border-t pt-2.5 ${
                    isTrash ? "border-[var(--border-subtle)]/80" : "border-[var(--note-divider)]"
                  }`}
                >
                  <span
                    title={isTrash ? "删除时间" : "最后更新时间"}
                    className={`inline-flex items-center gap-1 truncate text-[11.5px] tabular-nums ${
                      isTrash ? "text-[var(--text-muted)]" : "text-[var(--note-text-muted)]"
                    }`}
                  >
                    {isTrash ? (
                      <>
                        <Trash2 className="h-3 w-3 shrink-0 opacity-75" />
                        <span className="truncate">
                          删除于 {formatTimestamp(note.deletedAt ?? note.updatedAt)}
                        </span>
                      </>
                    ) : (
                      <>
                        <Clock className="h-3 w-3 shrink-0 opacity-75" />
                        <span className="truncate">
                          更新于 {formatTimestamp(note.updatedAt)}
                        </span>
                      </>
                    )}
                  </span>

                  {isTrash ? (
                    <div
                      className="flex shrink-0 items-center gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        aria-label="恢复便签"
                        title="恢复"
                        onClick={() => onRestoreNote(note)}
                        className="flex h-7 w-7 items-center justify-center rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition hover:border-[var(--accent-primary)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-primary)]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="永久删除便签"
                        title="永久删除"
                        onClick={() => setPurgeTarget(note)}
                        className="flex h-7 w-7 items-center justify-center rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition hover:border-[var(--danger-text)]/35 hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div
                      className="relative flex shrink-0 items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        aria-label="更多操作"
                        title="更多操作"
                        onClick={() =>
                          setMenuNoteId(menuNoteId === note.id ? null : note.id)
                        }
                        className={`flex h-7 w-7 items-center justify-center rounded-[8px] transition ${
                          menuNoteId === note.id
                            ? "bg-[var(--note-pill-bg)] text-[var(--note-text)]"
                            : "bg-[var(--note-surface)] text-[var(--note-text-secondary)] hover:bg-[var(--note-pill-bg)] hover:text-[var(--note-text)]"
                        }`}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        aria-label="打开便签窗口"
                        title="打开 / 聚焦窗口"
                        onClick={() => onOpenNote(note.id)}
                        className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-[var(--note-pill-bg)] text-[var(--note-text)] transition hover:brightness-95 dark:hover:bg-white/15 dark:hover:brightness-100"
                      >
                        <ArrowUpRight className="h-4 w-4" />
                      </button>

                      {/* Card Context Menu */}
                      {menuNoteId === note.id && (
                        <FloatingPopover
                          role="menu"
                          ariaLabel="便签操作菜单"
                          width={196}
                          onClose={() => setMenuNoteId(null)}
                        >
                          <div className="p-2 text-[var(--text-primary)]">
                            <div className="mb-1.5 flex items-center justify-between px-1.5 py-1">
                              {NOTE_COLORS.map((c) => (
                                <button
                                  key={c.key}
                                  type="button"
                                  aria-label={`更换颜色为${c.label}`}
                                  title={c.label}
                                  onClick={() => {
                                    setMenuNoteId(null);
                                    void onChangeColor(note, c.key);
                                  }}
                                  style={{ backgroundColor: c.dot }}
                                  className={`h-5 w-5 rounded-full border border-black/15 transition hover:scale-110 dark:border-white/20 ${
                                    note.color === c.key
                                      ? "ring-2 ring-[var(--accent-primary)] ring-offset-1 ring-offset-[var(--bg-elevated)]"
                                      : ""
                                  }`}
                                />
                              ))}
                            </div>
                            <div className="my-1 border-t border-[var(--border-subtle)]" />
                            <button
                              type="button"
                              onClick={() => {
                                setMenuNoteId(null);
                                void onMoveToPrimary(note.id);
                              }}
                              className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-surface-hover)]"
                            >
                              <Monitor className="h-3.5 w-3.5" />
                              移回主屏幕
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMenuNoteId(null);
                                void onExportNote(note.id);
                              }}
                              className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] hover:bg-[var(--bg-surface-hover)]"
                            >
                              <Download className="h-3.5 w-3.5" />
                              导出为文本 (.txt)
                            </button>
                            <div className="my-1 border-t border-[var(--border-subtle)]" />
                            <button
                              type="button"
                              onClick={() => {
                                setMenuNoteId(null);
                                void onTrashNote(note);
                              }}
                              className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12.5px] text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              移至回收站
                            </button>
                          </div>
                        </FloatingPopover>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Trash Read-Only Preview Modal */}
      {previewDetail && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="回收站便签只读预览"
          onClick={() => setPreviewDetail(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px] dark:bg-black/65"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[80vh] w-full max-w-[460px] flex-col overflow-hidden rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-floating)] dark:border-white/15"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
              <div className="min-w-0">
                <div className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  只读预览 · 删除于{" "}
                  {formatTimestamp(previewDetail.note.deletedAt ?? previewDetail.note.updatedAt)}
                </div>
                <h3 className="truncate text-[15px] font-semibold text-[var(--text-primary)]">
                  {previewDetail.displayTitle}
                </h3>
              </div>
              <button
                type="button"
                aria-label="关闭预览"
                onClick={() => setPreviewDetail(null)}
                className="rounded-[8px] p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="thin-scrollbar flex-1 overflow-y-auto px-5 py-4">
              {previewDetail.note.kind === "checklist" ? (
                previewDetail.tasks.length > 0 ? (
                  <ul className="space-y-2">
                    {previewDetail.tasks.map((t) => {
                      const pMeta = getPriorityMeta(t.priority);
                      const hasPriority = t.priority && t.priority !== "none";
                      const hasRemark = (t.remark ?? "").trim().length > 0;
                      const isInProgress =
                        resolveTaskStatus(t.status, t.completedAt) === "in_progress";
                      return (
                        <li key={t.id} className="flex flex-col gap-1 text-[14px]">
                          <div className="flex items-start gap-2.5">
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border ${
                                t.completedAt
                                  ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-on-primary)]"
                                  : isInProgress
                                    ? "border-[#0D9488] bg-[#F0FDFA] dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/18"
                                    : "border-[var(--border-strong)]"
                              }`}
                            >
                              {t.completedAt ? (
                                <Check className="h-3 w-3" strokeWidth={3} />
                              ) : isInProgress ? (
                                <span className="h-1.5 w-1.5 rounded-full bg-[#0D9488] dark:bg-[#2DD4BF]" />
                              ) : null}
                            </span>
                            <span
                              className={`min-w-0 flex-1 ${
                                t.completedAt
                                  ? "text-[var(--text-muted)] line-through"
                                  : "text-[var(--text-primary)]"
                              }`}
                            >
                              {t.title}
                            </span>
                            {isInProgress && (
                              <span
                                className={`shrink-0 inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${getStatusMeta("in_progress").pillClass}`}
                              >
                                <PlayCircle className="h-2.5 w-2.5" />
                                <span>进行中</span>
                              </span>
                            )}
                            {hasPriority && (
                              <span
                                className={`shrink-0 inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${pMeta.pillClass}`}
                              >
                                <Flag className="h-2.5 w-2.5 fill-current" />
                                <span>{pMeta.shortLabel}</span>
                              </span>
                            )}
                            {t.dueDate && (
                              <span className="shrink-0 rounded bg-[var(--bg-input)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
                                {t.dueDate}
                              </span>
                            )}
                          </div>
                          {hasRemark && (
                            <div className="ml-6.5 flex items-start gap-1.5 text-[12px] leading-[17px] text-[var(--text-secondary)]">
                              <FileText className="mt-[2px] h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                              <span className="whitespace-pre-wrap break-words">{t.remark}</span>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-[13px] text-[var(--text-muted)]">空清单</p>
                )
              ) : (
                <pre className="whitespace-pre-wrap break-words font-sans text-[14px] leading-[21px] text-[var(--text-primary)]">
                  {previewDetail.note.body || "（空白便签）"}
                </pre>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  const targetSummary = items.find((i) => i.id === previewDetail.note.id);
                  setPreviewDetail(null);
                  if (targetSummary) setPurgeTarget(targetSummary);
                }}
                className="rounded-[10px] border border-[var(--danger-bg)] bg-[var(--danger-bg)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--danger-text)] hover:opacity-90"
              >
                永久删除
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetSummary = items.find((i) => i.id === previewDetail.note.id);
                  setPreviewDetail(null);
                  if (targetSummary) await onRestoreNote(targetSummary);
                }}
                className="rounded-[10px] bg-[var(--accent-primary)] px-4 py-1.5 text-[13px] font-medium text-[var(--accent-on-primary)] hover:bg-[var(--accent-hover)]"
              >
                恢复
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permanent Delete Confirmation (Default focus on Cancel per PRD F05) */}
      <ConfirmDialog
        open={purgeTarget !== null}
        title={`永久删除“${purgeTarget?.displayTitle ?? ""}”？`}
        description="删除后无法撤销，清单内所有任务将一并清除。"
        confirmLabel="永久删除"
        cancelLabel="取消"
        danger
        defaultFocus="cancel"
        onCancel={() => setPurgeTarget(null)}
        onConfirm={async () => {
          const target = purgeTarget;
          setPurgeTarget(null);
          if (target) {
            await onPurgeNote(target);
          }
        }}
      />
    </div>
  );
}
