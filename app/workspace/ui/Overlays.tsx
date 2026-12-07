"use client";
import type * as React from "react";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export function useOverlayLifecycle(close: () => void) {
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  }, [close]);
  useEffect(() => {
    const body = document.body;
    const count = Number(body.dataset.overlayCount || "0") + 1;
    body.dataset.overlayCount = String(count);
    body.classList.add("overlay-open");
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      const remaining = Math.max(
        0,
        Number(body.dataset.overlayCount || "1") - 1,
      );
      if (remaining === 0) {
        delete body.dataset.overlayCount;
        body.classList.remove("overlay-open");
      } else body.dataset.overlayCount = String(remaining);
    };
  }, []);
}

export function ActivityShell({
  title,
  sub,
  close,
  children,
}: {
  title: string;
  sub: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  useOverlayLifecycle(close);
  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    panel.current?.querySelector<HTMLButtonElement>("header button")?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="activity-backdrop overlay-layer">
      <button
        type="button"
        className="overlay-dismiss"
        tabIndex={-1}
        aria-label={`${title} 닫기`}
        onClick={close}
      />
      <aside
        ref={panel}
        className="activity-panel"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>(
              "button:not([disabled]), select:not([disabled]), summary, a[href]",
            ),
          ).filter((control) => control.getClientRects().length > 0);
          const first = controls[0],
            last = controls.at(-1);
          if (event.shiftKey && event.target === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && event.target === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <header>
          <div>
            <h2>{title}</h2>
            <p>{sub}</p>
          </div>
          <button type="button" aria-label="닫기" onClick={close}>
            ×
          </button>
        </header>
        {children}
      </aside>
    </div>,
    document.body,
  );
}

export function EmptyActivity({ text }: { text: string }) {
  return (
    <div className="empty-activity">
      <b>✓</b>
      <p>{text}</p>
    </div>
  );
}

export function PopupShell({
  title,
  children,
  close,
}: {
  title: string;
  children: React.ReactNode;
  close: () => void;
}) {
  useOverlayLifecycle(close);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="modal-backdrop overlay-layer">
      <button
        type="button"
        className="overlay-dismiss"
        aria-label={`${title} 닫기`}
        onClick={close}
      />
      <div
        className="modal wide-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <button className="close" onClick={close}>
          ×
        </button>
        <span className="eyebrow">정보 수정</span>
        <h3>{title}</h3>
        {children}
      </div>
    </div>,
    document.body,
  );
}
