"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface CivicTabItem {
  id: string;
  label: string;
  count?: number;
  content: ReactNode;
}

export interface CivicTabsProps {
  label: string;
  tabs: CivicTabItem[];
  defaultTabId?: string;
}

/**
 * Focused horizontal tab bar that splits multi-section pages into distinct
 * single-purpose views. Follows the WAI-ARIA tablist keyboard pattern.
 */
export function CivicTabs({ label, tabs, defaultTabId }: CivicTabsProps) {
  const baseId = useId();
  const initialId =
    defaultTabId && tabs.some((tab) => tab.id === defaultTabId)
      ? defaultTabId
      : (tabs[0]?.id ?? "");
  const [activeId, setActiveId] = useState<string>(initialId);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex = -1;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const target = tabs[nextIndex];
    if (!target) return;
    setActiveId(target.id);
    buttonRefs.current[nextIndex]?.focus();
  }

  return (
    <div className="civic-tabs">
      <div className="civic-tablist" role="tablist" aria-label={label}>
        {tabs.map((tab, index) => {
          const selected = tab.id === activeId;
          const tabId = `${baseId}-tab-${tab.id}`;
          const panelId = `${baseId}-panel-${tab.id}`;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                buttonRefs.current[index] = el;
              }}
              id={tabId}
              type="button"
              role="tab"
              className="civic-tab"
              aria-selected={selected}
              aria-controls={panelId}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveId(tab.id)}
              onKeyDown={(event) => onKeyDown(event, index)}
            >
              <span>{tab.label}</span>
              {typeof tab.count === "number" ? (
                <span className="civic-tab-count">{tab.count}</span>
              ) : null}
            </button>
          );
        })}
      </div>
      {tabs.map((tab) => {
        const selected = tab.id === activeId;
        const tabId = `${baseId}-tab-${tab.id}`;
        const panelId = `${baseId}-panel-${tab.id}`;
        return (
          <div
            key={tab.id}
            id={panelId}
            role="tabpanel"
            aria-labelledby={tabId}
            hidden={!selected}
            className="civic-tabpanel"
          >
            {selected ? tab.content : null}
          </div>
        );
      })}
    </div>
  );
}
