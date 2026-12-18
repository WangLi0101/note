import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { getLocalToday } from "../../lib/date";
import { ChecklistEditor } from "./ChecklistEditor";
import type { Task } from "../../types/note";

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "t-1",
    noteId: "n-1",
    title: "核对报价",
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

describe("ChecklistEditor (PRD 4.1)", () => {
  it("guards Enter during Chinese IME composition and submits on confirmed Enter", async () => {
    const onAddTasks = vi.fn().mockResolvedValue(undefined);
    render(
      <ChecklistEditor
        name=""
        tasks={[]}
        isDraft
        defaultDueDate={null}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onAddTasks={onAddTasks}
        onUpdateTaskTitle={vi.fn().mockResolvedValue(undefined)}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={vi.fn().mockResolvedValue(undefined)}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const input = screen.getByLabelText("添加待办");
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: "hedui" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onAddTasks).not.toHaveBeenCalled();

    fireEvent.compositionEnd(input);
    fireEvent.change(input, { target: { value: "核对报价" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(onAddTasks).toHaveBeenCalledWith([
        { title: "核对报价", dueDate: getLocalToday() },
      ]);
    });
  });

  it("keeps defaulting subsequent tasks and inline-inserted tasks to today, while allowing explicit clear", async () => {
    const onAddTasks = vi.fn().mockResolvedValue(undefined);
    const today = getLocalToday();
    render(
      <ChecklistEditor
        name="清单"
        tasks={[makeTask({ id: "t-1", title: "已有任务" })]}
        isDraft={false}
        defaultDueDate={null}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onAddTasks={onAddTasks}
        onUpdateTaskTitle={vi.fn().mockResolvedValue(undefined)}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={vi.fn().mockResolvedValue(undefined)}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    // 1. First new task defaults to today
    const input = screen.getByLabelText("添加待办");
    fireEvent.change(input, { target: { value: "任务A" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(onAddTasks).toHaveBeenNthCalledWith(1, [{ title: "任务A", dueDate: today }]);
    });

    // 2. Second new task still defaults to today
    fireEvent.change(input, { target: { value: "任务B" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(onAddTasks).toHaveBeenNthCalledWith(2, [{ title: "任务B", dueDate: today }]);
    });

    // 3. Clearing date explicitly submits dueDate: null, then resets back to today
    fireEvent.change(input, { target: { value: "无日期任务" } });
    fireEvent.click(screen.getByLabelText("新任务日期与提醒"));
    fireEvent.click(screen.getByRole("button", { name: "清除" }));
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(onAddTasks).toHaveBeenNthCalledWith(3, [{ title: "无日期任务", dueDate: null }]);
    });

    // 4. Inline insert below existing task also defaults to today
    const existingInput = screen.getByLabelText("编辑任务：已有任务");
    fireEvent.keyDown(existingInput, { key: "Enter" });
    const inlineInput = screen.getByPlaceholderText("输入新待办，回车继续...");
    fireEvent.change(inlineInput, { target: { value: "插入任务" } });
    fireEvent.keyDown(inlineInput, { key: "Enter" });
    await waitFor(() => {
      expect(onAddTasks).toHaveBeenNthCalledWith(
        4,
        [expect.objectContaining({ title: "插入任务", dueDate: today })],
        "t-1",
      );
    });
  });

  it("splits multi-line paste in empty row into multiple ordered non-empty tasks (T01)", async () => {
    const onAddTasks = vi.fn().mockResolvedValue(undefined);
    render(
      <ChecklistEditor
        name="清单"
        tasks={[]}
        isDraft={false}
        defaultDueDate="2026-12-18"
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onAddTasks={onAddTasks}
        onUpdateTaskTitle={vi.fn().mockResolvedValue(undefined)}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={vi.fn().mockResolvedValue(undefined)}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const input = screen.getByLabelText("添加待办");
    fireEvent.paste(input, {
      clipboardData: {
        getData: () => "发给客户\n\n  \n安排评审\n",
      },
    });

    await waitFor(() => {
      expect(onAddTasks).toHaveBeenCalledWith([
        { title: "发给客户", dueDate: "2026-12-18" },
        { title: "安排评审", dueDate: "2026-12-18" },
      ]);
    });
  });

  it("restores original text when clearing an existing task and blurring", () => {
    const onUpdateTaskTitle = vi.fn().mockResolvedValue(undefined);
    render(
      <ChecklistEditor
        name="清单"
        tasks={[makeTask()]}
        isDraft={false}
        defaultDueDate={null}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onAddTasks={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskTitle={onUpdateTaskTitle}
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
        defaultDueDate={null}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onAddTasks={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskTitle={vi.fn().mockResolvedValue(undefined)}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={onReorderIncomplete}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    // Mock bounding rects for the two task card elements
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

  it("renders symmetrical Incomplete and Completed group headers with counts", () => {
    const t1 = makeTask({ id: "t-1", title: "待办项" });
    const t2 = makeTask({ id: "t-2", title: "已完成项", completedAt: 5000 });

    render(
      <ChecklistEditor
        name="清单"
        tasks={[t1, t2]}
        isDraft={false}
        defaultDueDate={null}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onAddTasks={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskTitle={vi.fn().mockResolvedValue(undefined)}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={vi.fn().mockResolvedValue(undefined)}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByText("未完成")).toBeInTheDocument();
    expect(screen.getByText("已完成")).toBeInTheDocument();
  });

  it("places add-task composer above incomplete and completed sections", () => {
    const t1 = makeTask({ id: "t-1", title: "待办项" });
    const t2 = makeTask({ id: "t-2", title: "已完成项", completedAt: 5000 });

    const { rerender } = render(
      <ChecklistEditor
        name="清单"
        tasks={[t1, t2]}
        isDraft={false}
        defaultDueDate={null}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onAddTasks={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskTitle={vi.fn().mockResolvedValue(undefined)}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={vi.fn().mockResolvedValue(undefined)}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const composer = screen.getByLabelText("添加待办");
    const incompleteHeading = screen.getByText("未完成");
    expect(
      composer.compareDocumentPosition(incompleteHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    rerender(
      <ChecklistEditor
        name="清单"
        tasks={[t2]}
        isDraft={false}
        defaultDueDate={null}
        highlightTaskId={null}
        onNameChange={vi.fn()}
        onNameBlur={vi.fn()}
        onAddTasks={vi.fn().mockResolvedValue(undefined)}
        onUpdateTaskTitle={vi.fn().mockResolvedValue(undefined)}
        onToggleTask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSchedule={vi.fn().mockResolvedValue(undefined)}
        onReorderIncomplete={vi.fn().mockResolvedValue(undefined)}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByLabelText("添加待办")).toBeInTheDocument();
    expect(screen.getByText("全部待办已完成")).toBeInTheDocument();
    expect(screen.queryByText("未完成")).not.toBeInTheDocument();
  });
});
