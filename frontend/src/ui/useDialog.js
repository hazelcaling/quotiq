import { useEffect, useRef } from "react";

/** Escape to close, focus trap, restore focus, lock body scroll. */
export default function useDialog(open, onClose) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const node = ref.current;
    const focusables = () => Array.from(node?.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])'
    ) || []).filter((el) => el.offsetParent !== null);
    window.requestAnimationFrame(() => {
      const auto = node?.querySelector("[data-autofocus]") || focusables()[0];
      auto?.focus();
    });
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (document.querySelector(".rt-pop")) return; // let open popovers close first
        e.stopPropagation();
        onClose?.();
      }
      if (e.key === "Tab") {
        const list = focusables();
        if (!list.length) return;
        const first = list[0];
        const last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (prev && prev.focus) prev.focus();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return ref;
}
