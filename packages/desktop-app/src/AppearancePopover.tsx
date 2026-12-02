import { useRef } from "react";
import { Check, Monitor, Moon, Sun } from "@phosphor-icons/react";
import { useOverlay } from "./overlay";
import { THEME_OPTIONS, type ThemeMode } from "./theme";

export function AppearancePopover({ mode, onChange, onClose }: { mode: ThemeMode; onChange: (mode: ThemeMode) => void; onClose: () => void }) {
  const dialog = useRef<HTMLElement>(null);
  useOverlay(dialog, onClose);
  const icons = { system: Monitor, light: Sun, dark: Moon };
  return <div className="shell-popover-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="shell-popover appearance-popover" ref={dialog} role="dialog" aria-modal="true" aria-label="外观偏好" tabIndex={-1}><h2>外观</h2><div role="radiogroup" aria-label="外观模式" onKeyDown={(event) => {
      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault(); const index = THEME_OPTIONS.findIndex((item) => item.value === mode);
      const next = (index + (["ArrowUp", "ArrowLeft"].includes(event.key) ? -1 : 1) + 3) % 3;
      onChange(THEME_OPTIONS[next].value); event.currentTarget.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
    }}>{THEME_OPTIONS.map((item) => { const Icon = icons[item.value]; return <button key={item.value} type="button" role="radio" aria-checked={mode === item.value} tabIndex={mode === item.value ? 0 : -1} className={mode === item.value ? "active" : ""} onClick={() => onChange(item.value)}><Icon size={18} /><span>{item.label}</span>{mode === item.value && <Check size={16} />}</button>; })}</div></section>
  </div>;
}
