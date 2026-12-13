/** Shared focus helpers for modal dialogs and bottom sheets. */

export const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function isDisplayed(el: HTMLElement): boolean {
  if (el.hidden) return false;
  const style = getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden";
}

/** Visible, tabbable descendants of `container` in document order. */
export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  return Array.from(candidates).filter((el) => {
    if (el.hasAttribute("disabled")) return false;
    if (el.getAttribute("aria-hidden") === "true") return false;
    if (!el.matches(FOCUSABLE_SELECTOR)) return false;
    return isDisplayed(el);
  });
}

/**
 * Keeps Tab / Shift+Tab inside `container`. Returns true when the event was handled.
 */
export function trapTabKey(event: KeyboardEvent, container: HTMLElement): boolean {
  if (event.key !== "Tab") return false;

  const focusables = getFocusableElements(container);
  if (focusables.length === 0) return false;

  const first = focusables[0]!;
  const last = focusables[focusables.length - 1]!;
  const active = document.activeElement as HTMLElement | null;

  if (event.shiftKey) {
    if (active === first || !container.contains(active)) {
      event.preventDefault();
      last.focus();
      return true;
    }
    return false;
  }

  if (active === last || !container.contains(active)) {
    event.preventDefault();
    first.focus();
    return true;
  }

  return false;
}

/** First sensible focus target inside a modal panel (prefers explicit controls). */
export function focusInitialModal(panel: HTMLElement): void {
  const focusables = getFocusableElements(panel);
  const preferred =
    focusables.find((el) => el.matches("button, [href], input, select, textarea")) ??
    focusables[0];
  if (preferred) {
    preferred.focus();
    return;
  }
  if (panel.tabIndex < 0) {
    panel.tabIndex = -1;
  }
  panel.focus();
}