import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { DocsCenterPage } from "./DocsCenterPage";
import { docsApiFrom } from "./docs-data";
import { initializeTheme } from "./theme";
import "./styles.css";

initializeTheme();
const container = document.getElementById("root");
if (!container) throw new Error("缺少应用挂载节点 #root");
const query = new URLSearchParams(window.location.search);
// 副窗不挂载 App，因此不订阅项目、进化或软件更新，也不触发业务 IPC。
const content = query.get("view") === "docs"
  ? <DocsCenterPage detached api={docsApiFrom(window.zhishu)} initialSlug={query.get("slug") ?? ""} />
  : <App />;
createRoot(container).render(<React.StrictMode>{content}</React.StrictMode>);
