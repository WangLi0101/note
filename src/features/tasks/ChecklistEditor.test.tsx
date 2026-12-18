import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChecklistEditor } from "./ChecklistEditor";
import type { Task } from "../../types/note";

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "t-1",
    noteId: "n-1",
    title: "核对报价",
    remark: "",
    priority: "none",
    status: "todo",
    position: 1000,
    createdAt: 1000,
    completedAt: null,
    dueDate: null,
    remindAt: null,
    notifiedAt: null,
    revision: 1,
    ...overrides,
  };
}

describe("ChecklistEditor", () => {
  it("opens the dedicated Task Editor popup when clicking Add Task or Edit Details", () => {
    const onOpenAddTask = vi.fn();
    const onOpenEditTask = vi.fn();
    const task = makeTask({ id: "t-1", title: "核对报价", remark: "确认含税价格" });

    render(
      <ChecklistEditor
        name="发布清单"
        tasks={[task]}
        isDraft={false}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onOpenAddTask={onOpenAddTask}
        onOpenEditTask={onOpenEditTask}
        onUpdateTaskTitle={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskPriority={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskStatus={vi.fn().mockResolvedValue(undefined)}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={vi.fn().mockResolvedValue(undefined)}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /添加待办/ }));
    expect(onOpenAddTask).toHaveBeenCalledTimes(1);

    // Remark is collapsed by default; expanding shows remark and clicking opens Edit Details
    expect(screen.queryByText("确认含税价格")).not.toBeInTheDocument();
    const expandBtn = screen.getByRole("button", { name: "展开备注：核对报价" });
    expect(expandBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(expandBtn);

    expect(screen.getByRole("button", { name: "收起备注：核对报价" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    fireEvent.click(screen.getByText("确认含税价格"));
    expect(onOpenEditTask).toHaveBeenCalledWith(task);

    // Collapsing hides the remark again
    fireEvent.click(screen.getByRole("button", { name: "收起备注：核对报价" }));
    expect(screen.queryByText("确认含税价格")).not.toBeInTheDocument();

    // Opening more menu -> 编辑详情 also triggers onOpenEditTask
    fireEvent.click(screen.getByLabelText("更多任务操作：核对报价"));
    fireEvent.click(screen.getByRole("menuitem", { name: "编辑详情" }));
    expect(onOpenEditTask).toHaveBeenCalledTimes(2);
  });

  it("supports expanding and collapsing remarks on completed tasks", () => {
    const onOpenEditTask = vi.fn();
    const completedWithRemark = makeTask({
      id: "t-done",
      title: "归档合同",
      remark: "已上传至共享网盘",
      status: "completed",
      completedAt: 5000,
    });

    render(
      <ChecklistEditor
        name="发布清单"
        tasks={[completedWithRemark]}
        isDraft={false}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onOpenAddTask={vi.fn()}
        onOpenEditTask={onOpenEditTask}
        onUpdateTaskTitle={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskPriority={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskStatus={vi.fn().mockResolvedValue(undefined)}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={vi.fn().mockResolvedValue(undefined)}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^已完成\s*1$/ }));
    expect(screen.queryByText("已上传至共享网盘")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "展开备注：归档合同" }));
    fireEvent.click(screen.getByText("已上传至共享网盘"));
    expect(onOpenEditTask).toHaveBeenCalledWith(completedWithRemark);

    fireEvent.click(screen.getByRole("button", { name: "收起备注：归档合同" }));
    expect(screen.queryByText("已上传至共享网盘")).not.toBeInTheDocument();
  });

  it("restores original text when clearing an existing task and blurring", () => {
    const onUpdateTaskTitle = vi.fn().mockResolvedValue(undefined);
    render(
      <ChecklistEditor
        name="清单"
        tasks={[makeTask()]}
        isDraft={false}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onOpenAddTask={vi.fn()}
        onOpenEditTask={vi.fn()}
        onUpdateTaskTitle={onUpdateTaskTitle}
        onUpdateTaskPriority={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskStatus={vi.fn().mockResolvedValue(undefined)}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={vi.fn().mockResolvedValue(undefined)}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const taskInput = screen.getByLabelText("编辑任务：核对报价") as HTMLTextAreaElement;
    fireEvent.change(taskInput, { target: { value: "   " } });
    fireEvent.blur(taskInput);

    expect(onUpdateTaskTitle).not.toHaveBeenCalled();
    expect(taskInput.value).toBe("核对报价");
  });

  it("reorders incomplete tasks via pointer drag on the drag handle", () => {
    const onReorderIncomplete = vi.fn().mockResolvedValue(undefined);
    const t1 = makeTask({ id: "t-1", title: "第一项", position: 1000 });
    const t2 = makeTask({ id: "t-2", title: "第二项", position: 2000 });

    render(
      <ChecklistEditor
        name="清单"
        tasks={[t1, t2]}
        isDraft={false}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onOpenAddTask={vi.fn()}
        onOpenEditTask={vi.fn()}
        onUpdateTaskTitle={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskPriority={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskStatus={vi.fn().mockResolvedValue(undefined)}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={onReorderIncomplete}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const card1 = screen.getByLabelText("编辑任务：第一项").closest("div")!;
    const card2 = screen.getByLabelText("编辑任务：第二项").closest("div")!;
    vi.spyOn(card1, "getBoundingClientRect").mockReturnValue({
      top: 100,
      bottom: 140,
      height: 40,
      left: 0,
      right: 280,
      width: 280,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    });
    vi.spyOn(card2, "getBoundingClientRect").mockReturnValue({
      top: 150,
      bottom: 190,
      height: 40,
      left: 0,
      right: 280,
      width: 280,
      x: 0,
      y: 150,
      toJSON: () => ({}),
    });

    const handle2 = screen.getByLabelText("拖动排序：第二项");
    fireEvent.pointerDown(handle2, { button: 0, clientY: 170 });
    fireEvent.pointerMove(window, { clientY: 110 });
    fireEvent.pointerUp(window, { clientY: 110 });

    expect(onReorderIncomplete).toHaveBeenCalledWith(["t-2", "t-1"]);
  });

  it("places add-task trigger above incomplete and completed sections", () => {
    const t1 = makeTask({ id: "t-1", title: "待办项" });
    const t2 = makeTask({ id: "t-2", title: "已完成项", status: "completed", completedAt: 5000 });

    const { rerender } = render(
      <ChecklistEditor
        name="清单"
        tasks={[t1, t2]}
        isDraft={false}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onOpenAddTask={vi.fn()}
        onOpenEditTask={vi.fn()}
        onUpdateTaskTitle={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskPriority={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskStatus={vi.fn().mockResolvedValue(undefined)}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={vi.fn().mockResolvedValue(undefined)}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const addTrigger = screen.getByRole("button", { name: /添加待办/ });
    const incompleteHeading = screen.getByText("未完成");
    expect(
      addTrigger.compareDocumentPosition(incompleteHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    rerender(
      <ChecklistEditor
        name="清单"
        tasks={[t2]}
        isDraft={false}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onOpenAddTask={vi.fn()}
        onOpenEditTask={vi.fn()}
        onUpdateTaskTitle={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskPriority={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskStatus={vi.fn().mockResolvedValue(undefined)}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={vi.fn().mockResolvedValue(undefined)}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByRole("button", { name: /添加待办/ })).toBeInTheDocument();
    expect(screen.getByText("全部待办已完成")).toBeInTheDocument();
    expect(screen.queryByText("未完成")).not.toBeInTheDocument();
  });

  it("allows changing priority and switching task status within the unified Incomplete + Completed groups", async () => {
    const onUpdateTaskStatus = vi.fn().mockResolvedValue(undefined);
    const onUpdateTaskPriority = vi.fn().mockResolvedValue(undefined);
    const todoTask = makeTask({
      id: "t-1",
      title: "待开始任务",
      status: "todo",
      priority: "medium",
      position: 1000,
    });
    const inProgressTask = makeTask({
      id: "t-2",
      title: "正在开发任务",
      status: "in_progress",
      position: 2000,
    });
    const completedTask = makeTask({
      id: "t-3",
      title: "已完成任务",
      status: "completed",
      completedAt: 5000,
      position: 3000,
    });

    render(
      <ChecklistEditor
        name="迭代清单"
        tasks={[todoTask, inProgressTask, completedTask]}
        isDraft={false}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onOpenAddTask={vi.fn()}
        onOpenEditTask={vi.fn()}
        onUpdateTaskTitle={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskPriority={onUpdateTaskPriority}
        onUpdateTaskStatus={onUpdateTaskStatus}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={vi.fn().mockResolvedValue(undefined)}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    // Unified 2-group layout: 未完成 (with 进行中 count badge) + 已完成
    expect(screen.getByRole("button", { name: /未完成\s*2.*1 进行中/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^已完成\s*1$/ })).toBeInTheDocument();

    // Priority switch
    fireEvent.click(screen.getByLabelText("设置优先级：待开始任务"));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "高优先级" }));
    await waitFor(() => {
      expect(onUpdateTaskPriority).toHaveBeenCalledWith(todoTask, "high");
    });

    // Start todo task via More menu
    fireEvent.click(screen.getByLabelText("更多任务操作：待开始任务"));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "进行中" }));
    await waitFor(() => {
      expect(onUpdateTaskStatus).toHaveBeenCalledWith(todoTask, "in_progress");
    });

    // Switch status via status pill on in-progress task
    fireEvent.click(screen.getByLabelText("切换状态：正在开发任务"));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "已完成" }));
    await waitFor(() => {
      expect(onUpdateTaskStatus).toHaveBeenCalledWith(inProgressTask, "completed");
    });
  });

  it("sorts incomplete tasks as in-progress first, then high, medium, low, none priority, preserving position within each tier", () => {
    const tNone = makeTask({ id: "t-none", title: "无优先级", status: "todo", priority: "none", position: 100 });
    const tLow = makeTask({ id: "t-low", title: "低优先级", status: "todo", priority: "low", position: 200 });
    const tMed = makeTask({ id: "t-med", title: "中优先级", status: "todo", priority: "medium", position: 300 });
    const tHigh = makeTask({ id: "t-high", title: "高优先级", status: "todo", priority: "high", position: 400 });
    const tIpNone = makeTask({ id: "t-ip-none", title: "进行中无优", status: "in_progress", priority: "none", position: 500 });
    const tIpHigh = makeTask({ id: "t-ip-high", title: "进行中高优", status: "in_progress", priority: "high", position: 600 });

    render(
      <ChecklistEditor
        name="排序测试"
        tasks={[tNone, tLow, tMed, tHigh, tIpNone, tIpHigh]}
        isDraft={false}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onOpenAddTask={vi.fn()}
        onOpenEditTask={vi.fn()}
        onUpdateTaskTitle={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskPriority={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskStatus={vi.fn().mockResolvedValue(undefined)}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={vi.fn().mockResolvedValue(undefined)}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const orderedTitles = [
      "进行中高优",
      "进行中无优",
      "高优先级",
      "中优先级",
      "低优先级",
      "无优先级",
    ];
    const inputs = orderedTitles.map((title) => screen.getByLabelText(`编辑任务：${title}`));
    for (let i = 0; i < inputs.length - 1; i++) {
      expect(
        inputs[i]!.compareDocumentPosition(inputs[i + 1]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });
});
