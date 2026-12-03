/**
 * The overlay's stylesheet. Colors and sizes follow @mikuexe/annotator-react
 * so both tools read as one product: slate surfaces, a sky hover outline,
 * orange selections and pins, and a dark palette for
 * `prefers-color-scheme: dark`.
 */
export const overlayStyles = `
:host {
  all: initial;
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  pointer-events: none;
  margin: 0;
  padding: 0;
  border: 0;
  width: auto;
  height: auto;
  max-width: none;
  max-height: none;
  overflow: visible;
  background: transparent;
  --text: #0f172a;
  --muted: #64748b;
  --subtle: #475569;
  --surface: #ffffff;
  --active-surface: #0f172a;
  --active-text: #ffffff;
  --border: #cbd5e1;
  --active-border: #0f172a;
  --shadow: rgba(15, 23, 42, 0.18);
  --floating-shadow: rgba(15, 23, 42, 0.16);
  --hover-border: #38bdf8;
  --hover-background: rgba(56, 189, 248, 0.08);
  --selected-border: #f97316;
  --selected-background: rgba(249, 115, 22, 0.1);
  --badge-background: #e2e8f0;
  --badge-text: #334155;
  --link-border: #bfdbfe;
  --link-background: #eff6ff;
  --link-text: #1d4ed8;
  --danger-border: #fecaca;
  --danger-background: #fff1f2;
  --danger-text: #be123c;
  --pin-background: #f97316;
  --pin-text: #ffffff;
  color-scheme: light;
  font: 13px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color: var(--text);
}

@media (prefers-color-scheme: dark) {
  :host {
    --text: #e2e8f0;
    --muted: #94a3b8;
    --subtle: #cbd5e1;
    --surface: #0f172a;
    --active-surface: #e2e8f0;
    --active-text: #0f172a;
    --border: #334155;
    --active-border: #e2e8f0;
    --shadow: rgba(0, 0, 0, 0.42);
    --floating-shadow: rgba(0, 0, 0, 0.36);
    --hover-background: rgba(56, 189, 248, 0.16);
    --selected-border: #fb923c;
    --selected-background: rgba(251, 146, 60, 0.18);
    --badge-background: #334155;
    --badge-text: #e2e8f0;
    --link-border: #2563eb;
    --link-background: #172554;
    --link-text: #bfdbfe;
    --danger-border: #be123c;
    --danger-background: #4c0519;
    --danger-text: #fecdd3;
    color-scheme: dark;
  }
}

*, *::before, *::after { box-sizing: border-box; }

button, textarea { font: inherit; color: inherit; }

.launcher {
  position: fixed;
  right: 16px;
  bottom: 16px;
  pointer-events: auto;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
  border-radius: 999px;
  padding: 10px 14px;
  font-weight: 700;
  box-shadow: 0 10px 25px var(--floating-shadow);
  cursor: pointer;
}

.launcher[aria-pressed="true"] {
  background: var(--active-surface);
  color: var(--active-text);
  border-color: var(--active-border);
}

:host([data-position$="left"]) .launcher,
:host([data-position$="left"]) .panel,
:host([data-position$="left"]) .toast {
  right: auto;
  left: 16px;
}

:host([data-position^="top"]) .launcher { bottom: auto; top: 16px; }

:host([data-position^="top"]) .panel,
:host([data-position^="top"]) .toast {
  bottom: auto;
  top: 68px;
}

.box {
  position: fixed;
  border-radius: 6px;
  pointer-events: none;
}

.box[data-kind="hover"] {
  border: 2px solid var(--hover-border);
  background: var(--hover-background);
}

.box[data-kind="selected"] {
  border: 2px solid var(--selected-border);
  background: var(--selected-background);
}

.box-label {
  position: absolute;
  left: -2px;
  bottom: 100%;
  margin-bottom: 2px;
  max-width: 420px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--hover-border);
  color: #0f172a;
  font: 11px/16px ui-monospace, SFMono-Regular, Menlo, monospace;
}

.box-label[data-below] { bottom: auto; top: 100%; margin: 2px 0 0; }

.pin {
  position: fixed;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
  background: var(--pin-background);
  color: var(--pin-text);
  font-size: 12px;
  font-weight: 800;
  box-shadow: 0 8px 18px var(--shadow);
  cursor: pointer;
  padding: 0;
}

.popover, .preview, .panel {
  position: fixed;
  margin: 0;
  pointer-events: auto;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--border);
}

.popover {
  z-index: 2;
  width: 320px;
  border-radius: 12px;
  padding: 12px;
  box-shadow: 0 18px 45px var(--shadow);
}

.popover-title { font-weight: 800; margin-bottom: 4px; }

.meta {
  color: var(--muted);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

textarea {
  display: block;
  width: 100%;
  margin-top: 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px;
  resize: vertical;
  background: var(--surface);
  color: var(--text);
  caret-color: var(--text);
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 10px;
}

.secondary, .primary {
  border-radius: 8px;
  padding: 7px 10px;
  cursor: pointer;
}

.secondary {
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
}

.primary {
  border: 1px solid var(--active-border);
  background: var(--active-surface);
  color: var(--active-text);
}

button:disabled { cursor: not-allowed; opacity: 0.55; }

.panel {
  z-index: 1;
  right: 16px;
  bottom: 68px;
  width: 300px;
  border-radius: 12px;
  padding: 12px;
  box-shadow: 0 18px 45px var(--shadow);
}

.panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.badge {
  min-width: 20px;
  height: 20px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--badge-background);
  color: var(--badge-text);
  font-weight: 700;
  font-size: 12px;
}

.list {
  list-style: decimal;
  margin: 0 0 10px 18px;
  padding: 0;
  max-height: 180px;
  overflow: auto;
}

.item { display: grid; gap: 8px; align-items: start; margin-bottom: 8px; }

.item-content { min-width: 0; }

.item-actions { display: flex; gap: 8px; flex-wrap: wrap; }

.note { font-weight: 650; overflow-wrap: anywhere; }

.empty { color: var(--muted); margin: 6px 0 10px; }

.mode { color: var(--subtle); margin: 0 0 8px; font-size: 12px; }

.footer {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.footer button {
  border-radius: 8px;
  padding: 9px 10px;
  font-weight: 800;
  cursor: pointer;
}

.footer .cancel {
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
}

.footer .collect {
  border: 1px solid var(--active-border);
  background: var(--active-surface);
  color: var(--active-text);
}

.notice { margin-top: 8px; color: var(--subtle); font-size: 12px; }

.link, .danger {
  border-radius: 999px;
  padding: 4px 7px;
  font-size: 11px;
  font-weight: 750;
  cursor: pointer;
}

.link {
  border: 1px solid var(--link-border);
  background: var(--link-background);
  color: var(--link-text);
}

.danger {
  border: 1px solid var(--danger-border);
  background: var(--danger-background);
  color: var(--danger-text);
}

.icon {
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  line-height: 1;
}

.preview {
  max-width: 260px;
  border-radius: 10px;
  padding: 10px;
  box-shadow: 0 14px 35px var(--shadow);
}

.preview-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.preview-title { color: var(--subtle); font-size: 12px; font-weight: 800; }

.preview-actions { display: inline-flex; gap: 6px; }

.toast {
  position: fixed;
  right: 16px;
  bottom: 68px;
  z-index: 3;
  min-width: 220px;
  max-width: 320px;
  pointer-events: auto;
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--border);
  box-shadow: 0 14px 35px var(--shadow);
}

.toast[data-tone="success"] { border-left: 4px solid #16a34a; }
.toast[data-tone="error"] { border-left: 4px solid var(--danger-text); }
.toast-title { font-weight: 800; }
.toast-description { color: var(--muted); font-size: 12px; margin-top: 2px; }
`;
