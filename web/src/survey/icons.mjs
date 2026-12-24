const paths={
  play:'<path d="M6 4v16l14-8z" fill="currentColor"/>',stop:'<rect x="5" y="5" width="14" height="14" rx="1.8" fill="currentColor"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',reset:'<path d="M4 5v6h6M4 11a8 8 0 1 1 2 6"/>',
  undo:'<path d="M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2"/>',redo:'<path d="m15 5 6 6-6 6m6-6H10a6 6 0 0 0-6 6v2"/>',
  left:'<path d="m15 5-7 7 7 7"/>',right:'<path d="m9 5 7 7-7 7"/>',
  cube:'<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10"/>',fit:'<path d="M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5"/>',
  plus:'<path d="M12 4v16M4 12h16"/>',minus:'<path d="M4 12h16"/>',tag:'<path d="M4 3h9l9 9-10 10-9-9V3z"/><circle cx="8.5" cy="8.5" r="1.4"/>',
  locate:'<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
  equal:'<path d="M4 5v14M12 5v14M20 5v14M4 12h16"/>',mouse:'<rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 7v3"/>',
  pencil:'<path d="m15 5 4 4m-1-7 4 4L8 20l-6 2 2-6z"/>'
}
export const icon=name=>'<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round">'+paths[name]+'</svg>'
export function putIcons(root){for(const el of root.querySelectorAll('[data-icon]'))el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon))}
