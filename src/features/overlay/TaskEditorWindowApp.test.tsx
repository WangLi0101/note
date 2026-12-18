import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TaskEditorWindowApp } from "./TaskEditorWindowApp";

describe("TaskEditorWindowApp", () => {
  it("validates empty title, guards IME Enter, submits full fields, and closes after submit", async () => {
    const onSubmitted = vi.fn();
    const onClosed = vi.fn();

    render(
      <TaskEditorWindowApp
        initialContext={{
          mode: "create",
          noteId: "n-1",
          taskId: null,
          isDraftNote: false,
          defaultDueDate: "2026-12-18",
        }}
        onSubmitted={onSubmitted}
        onClosed={onClosed}
      />,
    );

    // Submitting blank title shows validation error and does not close
    fireEvent.click(screen.getByRole("button", { name: "添加待办" }));
    expect(screen.getByRole("alert")).toHaveTextContent("请输入待办内容");
    expect(onSubmitted).not.toHaveBeenCalled();
    expect(onClosed).not.toHaveBeenCalled();

    // IME Enter guard
    const titleInput = screen.getByLabelText("待办内容");
    fireEvent.compositionStart(titleInput);
    fireEvent.change(titleInput, { target: { value: "ceshi" } });
    fireEvent.keyDown(titleInput, { key: "Enter" });
    expect(onSubmitted).not.toHaveBeenCalled();

    fireEvent.compositionEnd(titleInput, { target: { value: "上线前核对" } });
    fireEvent.change(titleInput, { target: { value: "上线前核对" } });

    // Fill remark, status (进行中), and priority (高)
    fireEvent.change(screen.getByLabelText("备注（可选）"), {
      target: { value: "确认数据库迁移脚本与监控告警" },
    });
    fireEvent.click(screen.getByRole("radio", { name: "进行中" }));
    fireEvent.click(screen.getByRole("radio", { name: "高" }));

    // Submit closes window automatically
    fireEvent.click(screen.getByRole("button", { name: "添加待办" }));

    await waitFor(() => {
      expect(onSubmitted).toHaveBeenCalledTimes(1);
      expect(onClosed).toHaveBeenCalledTimes(1);
    });
  });

  it("closes on Escape and shows checklist picker when opened without noteId", async () => {
    const onClosed = vi.fn();

    render(
      <TaskEditorWindowApp
        initialContext={{
          mode: "create",
          noteId: null,
          taskId: null,
          defaultDueDate: "2026-12-18",
        }}
        onClosed={onClosed}
      />,
    );

    expect(screen.getByLabelText("添加到清单")).toBeInTheDocument();
    expect(screen.getByLabelText("新清单名称")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(onClosed).toHaveBeenCalledTimes(1);
    });
  });
});
