// Inline SVG icons (no emoji, no icon font, no remote files).
// Every icon is static, trusted markup drawn on a 24x24 grid.

const PATHS: Record<string, string> = {
  sparkles:
    '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z"/>',
  translate:
    '<path d="M4 5h8"/><path d="M8 3v2"/><path d="M10.5 5c-.7 3.2-2.6 5.7-5.5 7.5"/><path d="M6 9c1 2 2.6 3.7 4.5 5"/><path d="M13 20l4-9 4 9"/><path d="M14.5 17h5"/>',
  shuffle:
    '<path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  download: '<path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M4 20h16"/>',
  redo: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
  vary: '<path d="M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6L10 3z"/><path d="M18 14v6M15 17h6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  trash: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  alert: '<path d="M12 3l9.5 17h-19L12 3z"/><path d="M12 9v5"/><path d="M12 17.5v.5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M4 17l5-5 4 4 3-3 4 4"/>',
  square: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  portrait: '<rect x="7" y="3" width="10" height="18" rx="2"/>',
  landscape: '<rect x="3" y="7" width="18" height="10" rx="2"/>',
  phone: '<rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M10.5 18.5h3"/>',
  custom: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
};

/** Returns trusted inline SVG markup for an icon name. */
export function iconSvg(name: string): string {
  const body = PATHS[name] ?? PATHS.image;
  return `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

/** Creates an SVG icon element. */
export function makeIcon(name: string): SVGSVGElement {
  const template = document.createElement('template');
  template.innerHTML = iconSvg(name);
  return template.content.firstElementChild as SVGSVGElement;
}

/** Replaces the content of an element (a button, usually) with one icon. */
export function setIcon(target: Element, name: string): void {
  target.replaceChildren(makeIcon(name));
}
