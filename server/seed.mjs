// 시드 — 스토어가 비지 않도록 샘플 앱 몇 개를 '게시됨'으로 넣는다(빌더 marketplaceApps 계승).
// 자체완결 단일 HTML(외부 의존 없음, 온프레미스 안전). `npm run seed` 로 실행.
import { validateFiles } from "./fileGuard.mjs";
import { writeBundle, detectKindEntry } from "./bundleStore.mjs";
import { manifestToYaml, buildMcpDescriptor } from "./manifest.mjs";
import { upsertVersion, transition, getApp } from "./registry.mjs";

function page(title, bodyInner) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>
 body{font-family:system-ui,"Malgun Gothic",sans-serif;background:#f5f5f7;margin:0;padding:24px;color:#1d1d1f}
 .app{max-width:460px;margin:0 auto;background:#fff;border-radius:16px;padding:20px 22px;box-shadow:0 10px 30px rgba(0,0,0,.08)}
 h1{font-size:18px;margin:0 0 14px}
 .row{display:flex;gap:8px}
 input,select{flex:1;padding:9px 11px;border:1px solid #d2d2d7;border-radius:10px;font-size:14px}
 button{border:0;border-radius:10px;background:#0066cc;color:#fff;font-weight:600;padding:9px 14px;cursor:pointer}
 button:active{transform:scale(.95)}
 ul{list-style:none;padding:0;margin:16px 0 0;display:flex;flex-direction:column;gap:8px}
 li{display:flex;align-items:center;gap:10px;padding:10px 12px;background:#f5f5f7;border-radius:10px;font-size:14px}
 li span{flex:1}.bar{height:10px;border-radius:6px;background:#0066cc}
</style></head><body><div class="app">${bodyInner}</div></body></html>`;
}

const TODO = page("할 일 목록", `<h1>할 일 목록</h1>
<div class="row"><input id="t" placeholder="할 일 입력 후 추가"><button onclick="add()">추가</button></div>
<ul id="list"></ul>
<script>
 const K='todos';let items=JSON.parse(localStorage.getItem(K)||'[]');
 function save(){localStorage.setItem(K,JSON.stringify(items))}
 function render(){const l=document.getElementById('list');l.innerHTML='';items.forEach((it,i)=>{const li=document.createElement('li');li.innerHTML='<span>'+it+'</span>';const b=document.createElement('button');b.textContent='삭제';b.onclick=()=>{items.splice(i,1);save();render()};li.appendChild(b);l.appendChild(li)})}
 function add(){const t=document.getElementById('t');if(t.value.trim()){items.push(t.value.trim());t.value='';save();render()}}
 render();
</script>`);

const POLL = page("간이 설문", `<h1>점심 메뉴 설문</h1>
<div id="opts"></div>
<script>
 const opts=['한식','중식','일식','분식'];const K='poll';let v=JSON.parse(localStorage.getItem(K)||'{}');
 function vote(o){v[o]=(v[o]||0)+1;localStorage.setItem(K,JSON.stringify(v));render()}
 function render(){const max=Math.max(1,...Object.values(v));document.getElementById('opts').innerHTML=opts.map(o=>'<div style="margin:10px 0"><div class="row"><span style="flex:1">'+o+' ('+(v[o]||0)+')</span><button onclick="vote(\\''+o+'\\')">투표</button></div><div class="bar" style="width:'+((v[o]||0)/max*100)+'%;margin-top:6px"></div></div>').join('')}
 render();
</script>`);

const NOTE = page("빠른 메모", `<h1>빠른 메모</h1>
<textarea id="m" style="width:100%;height:180px;border:1px solid #d2d2d7;border-radius:10px;padding:10px;font-family:inherit" placeholder="메모는 자동 저장됩니다"></textarea>
<script>
 const K='note';const m=document.getElementById('m');m.value=localStorage.getItem(K)||'';
 m.addEventListener('input',()=>localStorage.setItem(K,m.value));
</script>`);

const SAMPLES = [
  { app_id: "todo-list", name: "할 일 목록", creator: "김교육", division: "교육사업부", access: "company", category: "생산성", desc: "간단한 할 일 관리. 로컬에 저장됩니다.", tags: ["생산성", "예제"], rag: ["전사 공통 문서"], mcp: ["사내 검색"], html: TODO },
  { app_id: "lunch-poll", name: "점심 메뉴 설문", creator: "이지원", division: "경영지원", access: "company", category: "협업", desc: "팀의 점심 메뉴를 투표로 정합니다.", tags: ["설문", "협업"], rag: ["경영지원 인덱스"], mcp: ["일정 조회"], html: POLL },
  { app_id: "quick-note", name: "빠른 메모", creator: "최플랫", division: "플랫폼", access: "department", category: "생산성", desc: "자동 저장되는 초간단 메모장.", tags: ["메모"], rag: ["플랫폼 문서"], mcp: [], html: NOTE },
];

let published = 0;
for (const s of SAMPLES) {
  const manifest = {
    app_id: s.app_id, name: s.name, creator: s.creator, division: s.division,
    access: s.access, category: s.category, rag_scope: s.rag, mcp_allow: s.mcp, status: "draft",
  };
  const mcp = buildMcpDescriptor(manifest, "v1");
  const { files } = validateFiles([
    { path: "index.html", content: s.html },
    { path: "app.yaml", content: manifestToYaml(manifest) },
    { path: "app.mcp.json", content: JSON.stringify(mcp, null, 2) },
  ]);
  const wrote = writeBundle(s.app_id, "v1", files);
  const { kind, entry } = detectKindEntry(s.app_id, "v1");
  upsertVersion({
    appId: s.app_id, version: "v1", kind, entry,
    size: wrote.size, fileCount: wrote.fileCount, checksum: wrote.checksum,
    hasSkill: false, manifest, mcp, source: "upload",
    desc: s.desc, tags: s.tags, status: "review",
  });
  // review → approved → published
  transition(s.app_id, "v1", "approved");
  transition(s.app_id, "v1", "published");
  if (getApp(s.app_id)?.currentVersion === "v1") published++;
}
console.log(`[seed] 샘플 앱 ${published}/${SAMPLES.length}개 게시 완료.`);
