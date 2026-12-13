"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type PointerEvent,
  type TouchEvent,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import {
  focusInitialModal,
  getFocusableElements,
  trapTabKey,
} from "@/lib/modal-focus";

const DISMISS_DRAG_PX = 80;
const DISMISS_VELOCITY = 0.45;

let openSheetCount = 0;

function syncSheetChrome() {
  if (typeof document === "undefined") return;
  const fab = document.querySelector<HTMLElement>(".hearth-create-fab");
  if (openSheetCount > 0) {
    document.body.dataset.hearthSheetOpen = "";
    fab?.setAttribute("aria-hidden", "true");
    return;
  }
  delete document.body.dataset.hearthSheetOpen;
  fab?.removeAttribute("aria-hidden");
}

function setSheetOpenAttribute(active: boolean) {
  if (typeof document === "undefined") return;
  if (active) {
    openSheetCount += 1;
  } else {
    openSheetCount = Math.max(0, openSheetCount - 1);
  }
  syncSheetChrome();
}

export default function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  className = "",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartY = useRef(0);
  const dragStartTime = useRef(0);
  const dragOffset = useRef(0);
  const dragActive = useRef(false);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setSheetOpenAttribute(true);
    return () => setSheetOpenAttribute(false);
  }, [open]);

  useEffect(() => {
    if (!open) {
      const previous = returnFocusRef.current;
      returnFocusRef.current = null;
      if (previous?.isConnected) {
        queueMicrotask(() => previous.focus());
      }
      return;
    }

    returnFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const frame = requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (panel) focusInitialModal(panel);
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      const panel = panelRef.current;
      if (panel) trapTabKey(e, panel);
    };

    const onFocusIn = (e: FocusEvent) => {
      const panel = panelRef.current;
      if (!panel || !(e.target instanceof Node)) return;
      if (panel.contains(e.target)) return;
      const focusables = getFocusableElements(panel);
      (focusables[0] ?? panel).focus();
    };

    window.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [open, onClose]);

  const finishDrag = useCallback(
    (offset: number, velocity: number) => {
      dragActive.current = false;
      setIsDragging(false);
      if (offset > DISMISS_DRAG_PX || velocity > DISMISS_VELOCITY) {
        setDragY(0);
        onClose();
        return;
      }
      setDragY(0);
    },
    [onClose],
  );

  const beginDrag = (clientY: number) => {
    dragActive.current = true;
    setIsDragging(true);
    dragStartY.current = clientY;
    dragStartTime.current = Date.now();
    dragOffset.current = 0;
    setDragY(0);
  };

  const moveDrag = (clientY: number) => {
    if (!dragActive.current) return;
    const delta = Math.max(0, clientY - dragStartY.current);
    dragOffset.current = delta;
    setDragY(delta);
  };

  const endDrag = () => {
    if (!dragActive.current) return;
    const offset = dragOffset.current;
    const elapsed = Math.max(Date.now() - dragStartTime.current, 1);
    const velocity = offset / elapsed;
    finishDrag(offset, velocity);
  };

  const onHeaderTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    beginDrag(touch.clientY);
  };

  const onHeaderTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (!dragActive.current) return;
    const touch = e.touches[0];
    if (!touch) return;
    moveDrag(touch.clientY);
    if (dragOffset.current > 0) e.preventDefault();
  };

  const onHeaderTouchEnd = () => {
    endDrag();
  };

  const onHeaderPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    beginDrag(e.clientY);
  };

  const onHeaderPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragActive.current || e.pointerType === "touch") return;
    moveDrag(e.clientY);
  };

  const onHeaderPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") return;
    endDrag();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };

  if (!open || !mounted || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center pb-[calc(var(--mobile-tab-bar-height)+max(12px,env(safe-area-inset-bottom,0px)))]"
    >
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        className="absolute inset-0 bg-ink/40"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{
          transform: open && dragY > 0 ? `translateY(${dragY}px)` : undefined,
          transition: isDragging ? "none" : "transform 200ms ease-out",
        }}
        className={`relative z-10 flex max-h-[min(85dvh,720px)] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-rule bg-paper-raised shadow-none ${className}`}
      >
        <div
          className="flex shrink-0 touch-none flex-col items-center px-4 pb-2 pt-3"
          onTouchStart={onHeaderTouchStart}
          onTouchMove={onHeaderTouchMove}
          onTouchEnd={onHeaderTouchEnd}
          onTouchCancel={onHeaderTouchEnd}
          onPointerDown={onHeaderPointerDown}
          onPointerMove={onHeaderPointerMove}
          onPointerUp={onHeaderPointerUp}
          onPointerCancel={onHeaderPointerUp}
        >
          <span
            aria-hidden
            className="mb-3 h-1 w-10 rounded-pill bg-rule-strong"
          />
          <div className="grid w-full grid-cols-[2.25rem_1fr_2.25rem] items-center gap-x-2 gap-y-0.5">
            <span
              aria-hidden
              className={`h-9 w-9 ${subtitle ? "row-span-2 self-center" : ""}`}
            />
            <h2
              id={titleId}
              className="truncate text-center text-lg font-semibold text-ink"
            >
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close panel"
              className={`btn-quiet h-9 w-9 shrink-0 rounded-pill p-0 ${
                subtitle ? "row-span-2 self-center" : ""
              }`}
            >
              <X size={18} aria-hidden />
            </button>
            {subtitle ? (
              <p className="col-start-2 truncate text-center text-sm text-ink-soft">
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3">
          {children}
        </div>
        {footer ? (
          <div className="shrink-0 border-t border-rule px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
