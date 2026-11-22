import { useEffect, useRef } from 'react';

/**
 * Hook to manage focus trapping inside modals and dialogs.
 * Ensures:
 * 1. Focus enters the modal container on open (only once on transition to open).
 * 2. Focus is trapped (Tab and Shift+Tab cycle within focusable elements).
 * 3. Escape key calls onClose.
 * 4. Focus returns to the trigger element when closed.
 */
export function useModalFocusTrap({
  isOpen,
  onClose,
  initialFocusRef,
}: {
  isOpen: boolean;
  onClose?: () => void;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef<boolean>(false);
  const onCloseRef = useRef<(() => void) | undefined>(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        // Restore focus to trigger when closing
        if (triggerRef.current && typeof triggerRef.current.focus === 'function') {
          triggerRef.current.focus();
        }
      }
      return;
    }

    const container = containerRef.current;
    if (!container) return;

    // Only capture trigger and move initial focus on the transition from closed -> open
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      triggerRef.current = document.activeElement as HTMLElement | null;

      // Only move focus if the active element is not already inside the container
      if (!container.contains(document.activeElement)) {
        const focusTarget =
          initialFocusRef?.current ||
          container.querySelector<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
          );
        if (focusTarget) {
          requestAnimationFrame(() => {
            // Re-check in RAF to ensure we don't steal focus if user already interacted
            if (!container.contains(document.activeElement)) {
              focusTarget.focus();
            }
          });
        }
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onCloseRef.current) {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key === 'Tab') {
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled])'
          )
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);

        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === first || !container.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last || !container.contains(document.activeElement)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen, initialFocusRef]);

  return containerRef;
}

