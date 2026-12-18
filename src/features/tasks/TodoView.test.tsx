import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TaskListResult, TaskWithNote } from "../../types/note";
import { TodoView } from "./TodoView";

function makeItem(
  id: string,
  title: string,
  overrides: Partial<TaskWithNote["task"]> = {},
): TaskWithNote {
  return {
    task: {
      id,
      noteId: "n-1",
      title,
      remark: "",
      priority: "none",
      status: "todo",
      position: 1000,
      createdAt: 1000,
      completedAt: null,
      dueDate: "2026-12-18",
      remindAt: null,
      notifiedAt: null,
      revision: 1,
      ...overrides,
    },
    noteTitle: "工作清单",
    noteColor: "blue",
    noteIsOpen: true,
    isOverdue: false,
  };
}

describe("TodoView remark, priority, status & popup triggers", () => {
  it("supports opening task editor, filtering/sorting by priority and status, and quick updates", async () => {
    const onOpenAddTask = vi.fn();
    const onOpenEditTask = vi.fn();
    const onUpdatePriority = vi.fn().mockResolvedValue(undefined);
    const onUpdateStatus = vi.fn().mockResolvedValue(undefined);
    const onFilterChange = vi.fn();
    const lowItem = makeItem("t-low", "整理文档", {
      priority: "low",
      status: "todo",
      remark: "补全接口说明",
      dueDate: "2026-12-18",
    });
    const highItem = makeItem("t-high", "紧急修复", {
      priority: "high",
      status: "in_progress",
      remark: "",
      dueDate: "2026-12-19",
    });

    const data: TaskListResult = {
      items: [lowItem, highItem],
      total: 2,
      counts: {
        todayTotal: 1,
        todayOverdue: 0,
        todayDue: 1,
        inProgress: 1,
        incomplete: 2,
        overdue: 0,
        completed: 0,
      },
      todayDate: "2026-12-18",
    };

    render(
      <TodoView
        data={data}
        filter="incomplete"
        keyword=""
        loading={false}
        onFilterChange={onFilterChange}
        onOpenAddTask={onOpenAddTask}
        onOpenEditTask={onOpenEditTask}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onUpdatePriority={onUpdatePriority}
        onUpdateStatus={onUpdateStatus}
        onLocateTask={vi.fn()}
        onCreateChecklist={vi.fn()}
        onClearSearch={vi.fn()}
        onSwitchToAllNotes={vi.fn()}
      />,
    );

    // Header Add Task button opens independent Task Editor window
    fireEvent.click(screen.getByRole("button", { name: "添加待办" }));
    expect(onOpenAddTask).toHaveBeenCalledTimes(1);

    // Click In Progress stat card
    fireEvent.click(screen.getByRole("button", { name: /进行中.*1 项推进中/ }));
    expect(onFilterChange).toHaveBeenCalledWith("in_progress");

    // Remark shown under task title; clicking remark opens Edit Task popup
    fireEvent.click(screen.getByText("补全接口说明"));
    expect(onOpenEditTask).toHaveBeenCalledWith(lowItem);

    // Sort by priority puts high priority task ahead of earlier-dated low priority task
    fireEvent.click(screen.getByRole("button", { name: "按到期日期排序" }));
    const highBtn = screen.getByRole("button", { name: "紧急修复" });
    const lowBtn = screen.getByRole("button", { name: "整理文档" });
    expect(
      highBtn.compareDocumentPosition(lowBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Filter by high priority hides low priority task
    fireEvent.click(screen.getByRole("tab", { name: /高/ }));
    expect(screen.getByText("紧急修复")).toBeInTheDocument();
    expect(screen.queryByText("整理文档")).not.toBeInTheDocument();

    // Open More menu -> 编辑详情 on row
    fireEvent.click(screen.getByLabelText("更多任务操作：紧急修复"));
    fireEvent.click(screen.getByRole("menuitem", { name: "编辑详情" }));
    expect(onOpenEditTask).toHaveBeenCalledWith(highItem);

    // Change priority in TodoView
    fireEvent.click(screen.getByLabelText("设置优先级：紧急修复"));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "中优先级" }));

    await waitFor(() => {
      expect(onUpdatePriority).toHaveBeenCalledWith(highItem, "medium");
    });

    // Change status in TodoView
    fireEvent.click(screen.getByLabelText("切换状态：紧急修复"));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "已完成" }));

    await waitFor(() => {
      expect(onUpdateStatus).toHaveBeenCalledWith(highItem, "completed");
    });
  });
});
