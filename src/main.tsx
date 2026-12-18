import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/app.css";
import { MainApp } from "./features/main/MainApp";
import { StickyNoteApp } from "./features/notes/StickyNoteApp";
import { ReminderWindowApp } from "./features/overlay/ReminderWindowApp";
import { TaskEditorWindowApp } from "./features/overlay/TaskEditorWindowApp";
import { ToastWindowApp } from "./features/overlay/ToastWindowApp";

const params = new URLSearchParams(window.location.search);
const windowType = params.get("window") ?? "main";

if (windowType === "main") {
  document.body.classList.add("window-main");
} else {
  document.body.classList.add("window-transparent");
}

function RootRouter() {
  switch (windowType) {
    case "note":
      return <StickyNoteApp />;
    case "toast":
      return <ToastWindowApp />;
    case "reminder":
      return <ReminderWindowApp />;
    case "task-editor":
      return <TaskEditorWindowApp />;
    default:
      return <MainApp />;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RootRouter />
  </StrictMode>,
);
