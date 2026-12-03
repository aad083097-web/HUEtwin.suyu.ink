export const WINDOW_CLOSE_HINT='<kbd class="echo-window-key" aria-hidden="true">空格 / Esc</kbd>';

const closeControls=[
  '.echo-world-confirm[open] button[value=cancel]',
  '#echo-dialog:modal #echo-close',
  '.wx-gate .wx-x',
  '.appearance-gate :is([data-act=cancel],[data-act=skip])',
  '#story-ui:not([hidden]) .story-x',
  '#echo-phone:not([hidden]) [data-phone=close]',
  '.social-sheet:not([hidden]) .social-x',
  '#echo-dialog[open] #echo-close',
  '#echo-mobile-menu[aria-expanded=true]',
];

export function bindWindowClose() {
  let heldKey;
  window.addEventListener('keydown',event=>{
    if(event.code!=='Space'&&event.code!=='Escape') return;
    if(event.ctrlKey||event.altKey||event.metaKey||event.isComposing) return;
    const suppress=()=>{
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    if(event.repeat&&event.code===heldKey) {suppress();return;}
    if(event.code==='Space'&&event.target.closest?.('input,textarea,select,[contenteditable]')) return;

    for(const selector of closeControls) {
      const button=document.querySelector(selector);
      if(!button||button.disabled||!button.getClientRects().length) continue;
      suppress();
      if(!event.repeat) {
        heldKey=event.code;
        button.click();
      }
      return;
    }
  },true);
  window.addEventListener('keyup',event=>{
    if(event.code===heldKey) heldKey=undefined;
  },true);
  window.addEventListener('blur',()=>{heldKey=undefined;});
}
