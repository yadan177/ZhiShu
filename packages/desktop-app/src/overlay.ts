import { useEffect, type RefObject } from "react";

/** 共享键盘焦点边界；命令面板、帮助与外观浮层退出后恢复到原触发控件。 */
export function useOverlay(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = ref.current;
    (node?.querySelector<HTMLElement>("[autofocus]") ?? node?.querySelector<HTMLElement>('[aria-checked="true"]') ?? node?.querySelector<HTMLElement>("input, button:not(:disabled)") ?? node)?.focus();
    function keydown(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); return; }
      if (event.key !== "Tab" || !node) return;
      const controls = Array.from(node.querySelectorAll<HTMLElement>("button:not(:disabled):not([tabindex='-1']), input:not(:disabled), textarea:not(:disabled), [tabindex='0']"));
      const first = controls[0], last = controls.at(-1);
      if (!first) { event.preventDefault(); node.focus(); }
      else if (event.shiftKey && (document.activeElement === first || !node.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !node.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    }
    // 捕获 Escape，防止与下面业务页的弹窗关闭逻辑互相穿透。
    window.addEventListener("keydown", keydown, true);
    return () => { window.removeEventListener("keydown", keydown, true); if (previous?.isConnected) previous.focus(); };
  }, [ref, onClose]);
}

export function hasOpenDialog(): boolean {
  return Boolean(document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"], .asset-drawer, .modal-backdrop'));
}
