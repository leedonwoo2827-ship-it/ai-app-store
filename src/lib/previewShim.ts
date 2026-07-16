// 미리보기 전용 스토리지 shim(빌더 src/lib/previewShim.ts 계승, 그대로).
// sandbox iframe(allow-scripts, same-origin 없음)에서는 localStorage/sessionStorage
// 네이티브 접근이 SecurityError 로 죽는다. 앱 코드보다 먼저 실행되는 인메모리 shim 을
// 문서 맨 앞(head 시작)에 주입해 정상 동작시킨다.
// ⚠ 세션 한정·비영속(srcdoc 폴백용). 진짜 영속은 별도 오리진 서빙(번들 오리진).
export const STORAGE_SHIM = `<script>
(function(){
  function mem(){var s={};return{
    getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(s,k)?s[k]:null;},
    setItem:function(k,v){s[String(k)]=String(v);},
    removeItem:function(k){delete s[String(k)];},
    clear:function(){s={};},
    key:function(i){var ks=Object.keys(s);return i<ks.length?ks[i]:null;},
    get length(){return Object.keys(s).length;}
  };}
  try{Object.defineProperty(window,'localStorage',{value:mem(),configurable:true});}catch(e){}
  try{Object.defineProperty(window,'sessionStorage',{value:mem(),configurable:true});}catch(e){}
})();
</script>`;

export function withPreviewShim(html: string): string {
  const head = html.match(/<head[^>]*>/i);
  if (head) {
    const at = (head.index ?? 0) + head[0].length;
    return html.slice(0, at) + STORAGE_SHIM + html.slice(at);
  }
  const htmlOpen = html.match(/<html[^>]*>/i);
  if (htmlOpen) {
    const at = (htmlOpen.index ?? 0) + htmlOpen[0].length;
    return html.slice(0, at) + STORAGE_SHIM + html.slice(at);
  }
  return STORAGE_SHIM + html;
}
