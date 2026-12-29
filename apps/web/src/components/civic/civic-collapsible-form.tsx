"use client";

import { useState, type ReactNode } from "react";

export interface CivicCollapsibleFormProps {
  openLabel: string;
  closeLabel?: string;
  title?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

/**
 * Keeps creation and upload forms tucked behind a calm toggle button so lists
 * remain the visual focus until the user explicitly opens the form.
 */
export function CivicCollapsibleForm({
  openLabel,
  closeLabel,
  title,
  defaultOpen = false,
  children,
}: CivicCollapsibleFormProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="civic-collapsible-form">
      <div className="civic-collapsible-bar">
        <button
          type="button"
          className={open ? "button ghost" : "button"}
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          {open ? (closeLabel ?? "×") : openLabel}
        </button>
      </div>
      {open ? (
        <div className="civic-collapsible-panel">
          {title ? <h3 className="civic-collapsible-title">{title}</h3> : null}
          {children}
        </div>
      ) : null}
    </div>
  );
}
