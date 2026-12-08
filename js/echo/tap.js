// 触屏点击兜底。
// 手机上游玩时左手一直压在摇杆上，右手再去点 HUD 按钮，浏览器会把这次多点触控的 click 吞掉：
// 第二个手指的 pointerdown 到了按钮上，但 pointerup / click 根本没派发（Chrome、WebKit 都是），
// 于是所有只监听 click 的按钮都「点了没反应」，看着就像有东西盖在界面上。
// 这里在 pointerdown 阶段就把按下当成一次点击，并吞掉浏览器随后补发的那次真实 click，避免一次点击触发两遍。

const TAP_TARGET = 'button:not([disabled]), [role="button"]:not([aria-disabled="true"]), summary';
const ECHO_WINDOW = 400;      // 毫秒：这段时间内到达的真实 click 算作同一次按下的回声

let synthesizing = false;     // 正在派发我们自己合成的 click
const echoes = new WeakMap();
let recentTouches = [];

export function installTapFallback() {
  document.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch' || event.button !== 0) return;
    const target = event.target.closest?.(TAP_TARGET);
    if (!target || !target.isConnected || target.matches('#echo-touch-jump,#echo-touch-boost,#echo-hud-restore,.echo-fishing [data-hold]')) return;
    event.preventDefault();                 // 别让浏览器再把这一下算成滚动或长按
    const at=performance.now();
    recentTouches=recentTouches.filter(touch=>at-touch.at<=ECHO_WINDOW);
    recentTouches.push({at,x:event.clientX,y:event.clientY,pointerId:event.pointerId});
    echoes.set(target,at + ECHO_WINDOW);
    synthesizing = true;
    try { target.click(); } finally { synthesizing = false; }
  }, true);

  document.addEventListener('click', event => {
    if (synthesizing) return;               // 上面那次合成 click 放行，让按钮自己的逻辑收到
    const target=event.target.closest?.(TAP_TARGET);
    if(!event.detail) return;
    const at=performance.now();
    // The synthetic click may remove its own button. The native click can then
    // arrive on a different control at the same screen position.
    const index=recentTouches.findIndex(touch=>at-touch.at<=ECHO_WINDOW&&
      (event.pointerType==='touch'&&event.pointerId===touch.pointerId||
        Math.hypot(event.clientX-touch.x,event.clientY-touch.y)<=24));
    if(index<0&&(!target||at>(echoes.get(target)??0))) return;
    if(index>=0) recentTouches.splice(index,1);
    if(target) echoes.delete(target);
    event.stopImmediatePropagation();      // 连 document 上的点击音一起挡掉，否则一次点击响两下
    event.preventDefault();
  }, true);
}
