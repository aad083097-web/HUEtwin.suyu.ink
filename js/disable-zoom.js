// WebKit may dispatch its own zoom gestures even with a fixed viewport.
for (const type of ['gesturestart', 'gesturechange']) {
  document.addEventListener(type, event => event.preventDefault(), { capture: true, passive: false });
}
document.addEventListener('touchmove', event => {
  if (event.touches.length > 1 && event.cancelable) event.preventDefault();
}, { capture: true, passive: false });
