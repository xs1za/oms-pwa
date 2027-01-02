export function applyNoReferrerPolicy(): () => void {
  if (typeof document === "undefined") return () => undefined;

  const existing = document.head.querySelector<HTMLMetaElement>('meta[name="referrer"]');
  if (existing) {
    const previousContent = existing.getAttribute("content");
    existing.setAttribute("content", "no-referrer");
    return () => {
      if (previousContent === null) existing.removeAttribute("content");
      else existing.setAttribute("content", previousContent);
    };
  }

  const meta = document.createElement("meta");
  meta.name = "referrer";
  meta.content = "no-referrer";
  document.head.appendChild(meta);
  return () => {
    meta.remove();
  };
}
