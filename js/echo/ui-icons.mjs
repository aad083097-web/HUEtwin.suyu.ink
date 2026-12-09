// 统一轻量化线性 SVG 图标库（替代系统 Emoji，保证跨设备视觉统一与精致感）

const SVG_PATHS = {
  pin: '<path d="M12 21s-6-5.4-6-10a6 6 0 1 1 12 0c0 4.6-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>',
  compass: '<circle cx="12" cy="12" r="9"/><polygon points="16.2 7.8 14.1 14.1 7.8 16.2 9.9 9.9 16.2 7.8"/>',
  trophy: '<path d="M6 9H4a2 2 0 0 1-2-2V5h4m12 4h2a2 2 0 0 0 2-2V5h-4M6 4h12v6a6 6 0 0 1-12 0V4zM12 16v4m-4 0h8"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  bike: '<circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><path d="M15 6a1 1 0 1 0 2 0 1 1 0 0 0-2 0zm-3 11.5V14l-3-3 4-3 2 3h2"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  runner: '<circle cx="15" cy="4.5" r="2"/><path d="m12.5 8-3 4.5 4 2.5-2 4.5M9.5 12.5l-3.5 2-2.5-1m9-5.5 4 2 2.5-2"/>',
  bottle: '<path d="M10 3h4v3l3 4v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9l3-4V3z"/><path d="M9 13h6"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  coffee: '<path d="M17 8h1a4 4 0 0 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8z"/><path d="M6 2v3m4-3v3m4-3v3"/>',
  utensils: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20m14-7V2a5 5 0 0 0-5 5v6h5zm0 0v7"/>',
  cup: '<path d="M6 8h12l-1.5 12a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2L6 8z"/><path d="M5 8h14M12 3v5"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/><path d="M12 8H8.5a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8zm0 0h3.5a2.5 2.5 0 0 0 0-5C13 3 12 8 12 8z"/>',
  sparkles: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z"/>',
  fish: '<path d="M3 12s4-5 9-5c3 0 5 3 5 5s-2 5-5 5c-5 0-9-5-9-5zm14 0 4-4v8l-4-4z"/><circle cx="7.5" cy="11" r=".8" fill="currentColor"/>',
  shop: '<path d="M3 9l1-5h16l1 5"/><path d="M4 9v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M9 21v-7h6v7"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10m-2.5-7.5h4a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3h4"/>',
  bag: '<path d="M6 7h12l1 13H5L6 7z"/><path d="M9 7V5a3 3 0 0 1 6 0v2"/>',
  camera: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="m8 6 2-3h4l2 3"/><circle cx="12" cy="12" r="3"/>',
  shoe: '<path d="M3 16c0-2 2-3 4-3l3-4 2 2 3 1c3 1 6 2 6 5H3v-1z"/>',
  award: '<circle cx="12" cy="9" r="6"/><path d="M8.5 14.5 7 22l5-2.5L17 22l-1.5-7.5"/>',
  heart: '<path d="M12 20.5S4 15.2 4 9.5A4.5 4.5 0 0 1 12 6.6a4.5 4.5 0 0 1 8 2.9c0 5.7-8 11-8 11z"/>',
  megaphone: '<path d="m3 11 14-5v12L3 13v-2z"/><path d="M17 9a3 3 0 0 1 0 6M7 14l1.5 5.5"/>',
  calendar: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4m8-4v4M3 10h18"/>',
  package: '<path d="m12 3 9 4.5v9L12 21l-9-4.5v-9L12 3z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3z"/>',
  chat: '<path d="M4 5h16v11h-9l-5 4v-4H4z"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2V5z"/><path d="M8 7h7m-7 4h5"/>',
  star: '<polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.7 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>',
  mountain: '<path d="m3 19 6-10 4 6 3-4 5 8H3z"/>',
  fire: '<path d="M12 2c1 4-2 6-2 9a4 4 0 0 0 8 0c0-3-2-5-2-7-1 2-2 2-4-2z"/>',
  volume: '<path d="M11 5 6 9H3v6h3l5 4V5zm4.5 3.5a5 5 0 0 1 0 7"/>',
  mute: '<path d="M11 5 6 9H3v6h3l5 4V5zm5 4 5 6m0-6-5 6"/>',
  pen: '<path d="m12 20 7-7-3-3-7 7-1 4 4-1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};

export function uiIcon(name, cls = 'ui-ico') {
  const body = SVG_PATHS[name] || SVG_PATHS.sparkles;
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
