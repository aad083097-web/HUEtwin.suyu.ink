const code=new URLSearchParams(location.hash.slice(1)).get('handoff');
const valid=code&&/^[\w-]{32}$/.test(code);
const status=document.getElementById('copy-status');
const copy=document.getElementById('copy');
if(!valid) {
  status.hidden=false;
  status.textContent='请回到「我的校园」重新生成链接。';
  copy.disabled=true;
} else if(!/MicroMessenger/i.test(navigator.userAgent)) {
  location.replace('./?echo=1#handoff='+encodeURIComponent(code));
}
copy.addEventListener('click',async()=>{
  status.hidden=false;
  try {
    await navigator.clipboard.writeText(location.href);
    status.textContent='已复制，打开系统浏览器并粘贴链接。';
  } catch {
    const field=document.getElementById('copy-url');
    field.hidden=false;
    field.value=location.href;
    field.select();
    status.textContent='链接已选中，请复制后到浏览器打开。';
  }
});
