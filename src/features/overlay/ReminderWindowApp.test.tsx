import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReminderWindowApp } from "./ReminderWindowApp";
import type { ReminderAlertItem } from "../../types/note";

function makeAlert(overrides: Partial<ReminderAlertItem> = {}): ReminderAlertItem {
  return {
    taskId: "t-1",
    noteId: "n-1",
    taskTitle:
      "可以了！TypeScript 7.1 正式版已经发布，Vue 项目也可以使用 Go 重写的 TypeScript 编译器了，包括 .vue 文件的类型检查",
    taskRemark: "确认 vue-tsc --noEmit 执行时间与报错输出是否一致",
    noteTitle: "备注测试",
    noteColor: "yellow",
    remindAt: Date.now(),
    isMissed: false,
    fallbackReason: null,
    ...overrides,
  };
}

describe("ReminderWindowApp", () => {
  it("renders the full task title without clamping and displays taskRemark for a single alert", () => {
    const alert = makeAlert();
    render(<ReminderWindowApp initialAlerts={[alert]} />);

    const titleEl = screen.getByText(alert.taskTitle);
    expect(titleEl).toBeInTheDocument();
    expect(titleEl.className).not.toContain("line-clamp-2");
    expect(titleEl.className).not.toContain("truncate");
    expect(screen.getByText(alert.taskRemark!)).toBeInTheDocument();
  });

  it("renders full titles and remarks for multiple alerts", () => {
    const a1 = makeAlert({ taskId: "t-1", taskTitle: "任务一完整长标题内容", taskRemark: "任务一备注" });
    const a2 = makeAlert({ taskId: "t-2", taskTitle: "任务二完整长标题内容", taskRemark: "" });
    render(<ReminderWindowApp initialAlerts={[a1, a2]} />);

    const title1 = screen.getByText("任务一完整长标题内容");
    expect(title1.className).not.toContain("truncate");
    expect(screen.getByText("任务一备注")).toBeInTheDocument();
    expect(screen.getByText("任务二完整长标题内容")).toBeInTheDocument();
  });
});
