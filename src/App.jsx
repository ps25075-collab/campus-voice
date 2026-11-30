import { useState, useEffect, useRef, useCallback, createContext, useContext } from "react";
import { supabase, supabasePublic } from './lib/supabase';
import { AdminMessages, ReporterMessages, useUnreadMessages } from './Messages';
import { Search, X, TrendingUp, Instagram, Facebook, ArrowLeft, Bold, Italic, List, LogIn, LogOut, Edit2, Trash2, Save, Eye, AlertTriangle, ShieldCheck, Clock, CheckCircle, XCircle, FileText, PenLine, MessageSquarePlus, RefreshCw, Send, Inbox, MessageCircle, Share2, Copy, Link, Mail, Bookmark, BookmarkCheck, BookOpen, Download, ImagePlus, Heart, Menu } from "lucide-react";

/* ── 날짜 헬퍼 ── */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}.${String(d.getMonth()+1).padStart(2,"0")}.${String(d.getDate()).padStart(2,"0")}`;
};

const CATEGORIES  = ["전체","긴급","학교","정치","사회","경제","문화","기술"];
const catColor    = { 긴급:"bg-red-600", 학교:"bg-sky-600", 정치:"bg-indigo-600", 사회:"bg-orange-600", 경제:"bg-blue-600", 문화:"bg-pink-500", 기술:"bg-emerald-600" };
const typeColor   = { 기사:"bg-slate-600", 칼럼:"bg-amber-500" };
const catGradient = {
  학교:"linear-gradient(135deg,#0c4a6e,#0ea5e9)",
  정치:"linear-gradient(135deg,#312e81,#6366f1)",
  사회:"linear-gradient(135deg,#7c2d12,#f97316)",
  경제:"linear-gradient(135deg,#1e3a8a,#3b82f6)",
  문화:"linear-gradient(135deg,#831843,#ec4899)",
  기술:"linear-gradient(135deg,#064e3b,#10b981)",
  긴급:"linear-gradient(135deg,#7f1d1d,#ef4444)",
};
const SC  = "#1a6b3c";
const SC_DARK = "#4ade80";
const HEADER_GREEN = "#1a6b3c";   // 헤더는 다크 모드에서도 브랜드 짙은 녹색 유지
const SCContext = createContext(SC);
const SCD = "#145530";

// 글자 크기 문법: {크게}텍스트{/크게} — em 단위라 본문 반응형 크기에 비례한다.
const FONT_SIZES = { 작게:"0.85em", 크게:"1.25em", 아주크게:"1.6em" };
const FONT_SIZE_RE = /^\{(작게|크게|아주크게)\}/;

function renderInlineMarkdown(text){
  const tokens = [];
  let i = 0, buf = "", key = 0;
  const flush = () => { if(buf){ tokens.push(buf); buf = ""; } };
  while(i < text.length){
    if(text[i]==="{"){
      const m = FONT_SIZE_RE.exec(text.slice(i));
      const end = m ? text.indexOf(`{/${m[1]}}`, i+m[0].length) : -1;
      if(end > i+m[0].length){
        flush();
        tokens.push(<span key={`s${key++}`} style={{fontSize:FONT_SIZES[m[1]], lineHeight:1.4}}>{renderInlineMarkdown(text.slice(i+m[0].length,end))}</span>);
        i = end + m[1].length + 3; continue;
      }
    }
    if(text[i]==="*" && text[i+1]==="*"){
      const end = text.indexOf("**", i+2);
      if(end > i+2){ flush(); tokens.push(<strong key={`b${key++}`}>{text.slice(i+2,end)}</strong>); i = end+2; continue; }
    }
    if(text[i]==="_"){
      const end = text.indexOf("_", i+1);
      if(end > i+1){ flush(); tokens.push(<em key={`i${key++}`}>{text.slice(i+1,end)}</em>); i = end+1; continue; }
    }
    buf += text[i]; i++;
  }
  flush();
  return tokens;
}

const readingTime = (body) => Math.max(1, Math.round((body||'').length / 700));

// 카드 요약용: 마크다운 문법 문자(**굵게**, _기울임_, - 목록 등)를 제거한 순수 텍스트
const stripMarkdown = (s) => (s||"")
  .replace(/\{사진:[^}\n]*\}/g, "")
  .replace(/\{\/?(작게|크게|아주크게)\}/g, "")
  .replace(/\*\*([^*]+)\*\*/g, "$1")
  .replace(/__([^_]+)__/g, "$1")
  .replace(/_([^_]+)_/g, "$1")
  .replace(/^\s*[-*]\s+/gm, "")
  .replace(/^#{1,6}\s+/gm, "")
  .replace(/\s+/g, " ")
  .trim();

const makeSummary = (body) => {
  const clean = stripMarkdown(body);
  if (clean.length <= 90) return clean;
  let cut = clean.slice(0, 90);
  const lastSpace = cut.lastIndexOf(" ");
  if (lastSpace > 55) cut = cut.slice(0, lastSpace);   // 단어 중간에서 잘리지 않도록
  return cut.replace(/[\s.,·…]+$/, "") + "…";          // 끝의 공백·구두점 정리 후 말줄임표
};

const getAnonId = () => {
  try {
    let id = localStorage.getItem('cv_anon_id');
    if (!id) {
      id = 'anon:' + (crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36));
      localStorage.setItem('cv_anon_id', id);
    }
    return id;
  } catch { return 'anon:unknown'; }
};

const relTime = (ts) => {
  if (!ts) return null;
  const d = Math.floor((Date.now() - new Date(ts)) / 1000);
  if (d < 60) return "방금 전";
  if (d < 3600) return `${Math.floor(d/60)}분 전`;
  if (d < 86400) return `${Math.floor(d/3600)}시간 전`;
  if (d < 604800) return `${Math.floor(d/86400)}일 전`;
  return new Date(ts).toLocaleDateString('ko-KR');
};

// 본문 중간 사진 문법(한 줄 전체): {사진:https://주소|설명|출처} — 주소는 https만 허용.
const INLINE_IMAGE_RE = /^\{사진:(https:\/\/[^|}\s]+)\|([^|}]*)\|([^|}]*)\}\s*$/;
const makeInlineImageTag = (url, caption="", source="") =>
  `{사진:${url}|${caption.replace(/[|}\n]/g," ")}|${source.replace(/[|}\n]/g," ")}}`;

// preview: 작성 화면 미리보기 — 출처가 빠진 사진에 경고를 표시한다.
function renderArticleBody(text, { preview=false } = {}){
  if(!text) return null;
  const lines = text.split("\n");
  const out = [];
  let list = [];
  let key = 0;
  const flushList = () => {
    if(list.length){
      out.push(<ul key={`ul${key++}`} className="list-disc pl-6 my-2 space-y-1">{list.map((it,idx)=><li key={idx}>{renderInlineMarkdown(it)}</li>)}</ul>);
      list = [];
    }
  };
  lines.forEach((line)=>{
    const img = INLINE_IMAGE_RE.exec(line);
    if(/^- /.test(line)){ list.push(line.slice(2)); }
    else if(img){
      flushList();
      const [, src, caption, source] = img;
      out.push(
        <figure key={`img${key++}`} className="my-5 md:my-6">
          <img src={src} alt={caption.trim()} loading="lazy" className="w-full rounded-xl"/>
          {caption.trim()&&<figcaption className="text-sm text-gray-500 text-center mt-2 leading-snug">{caption.trim()}</figcaption>}
          {source.trim()
            ? <p className="text-xs text-gray-400 text-right mt-1">▲ 사진 출처: {source.trim()}</p>
            : preview&&<p className="text-xs text-red-500 text-right mt-1">⚠ 사진 출처를 입력해 주세요 (마지막 | 뒤)</p>}
        </figure>
      );
    }
    else{
      flushList();
      if(line.trim()===""){ out.push(<div key={`sp${key++}`} className="h-3"/>); }
      else{ out.push(<p key={`p${key++}`} className="mb-2">{renderInlineMarkdown(line)}</p>); }
    }
  });
  flushList();
  return out;
}

// editor 스태프 계정은 없음 → 권한 체크에서 제외(admin 스태프 + 회원 columnist/reporter만 유효).
const canWrite    = r => ["admin","columnist","reporter"].includes(r);
const canReadBox  = r => r === "admin";       // 건의함 열람·삭제 모두 관리자만
const canDelComment = r => r === "admin";      // 댓글 모더레이션은 관리자만
const allowedTypes  = r => r==="columnist" ? ["칼럼"] : ["기사","칼럼"];

const DARK_KEY = "campus_voice_dark";

const statusLabel = { published:"게재됨", pending:"승인 대기", rejected:"반려됨" };
const statusStyle = { published:"bg-green-100 text-green-700", pending:"bg-yellow-100 text-yellow-700", rejected:"bg-red-100 text-red-600" };
const roleLabel   = { admin:"👑 관리자", reporter:"📰 기자 회원", columnist:"✒️ 칼럼니스트", pending:"⏳ 승인 대기", rejected:"❌ 미승인" };
const memberRoleLabel = { pending:"승인 대기", reporter:"기자 승인됨", columnist:"칼럼니스트 승인됨", rejected:"가입 거절" };
const memberRoleStyle = { pending:"bg-yellow-100 text-yellow-700", reporter:"bg-blue-100 text-blue-700", columnist:"bg-green-100 text-green-700", rejected:"bg-red-100 text-red-600" };

/* ── 이미지 컴포넌트 ── */
const CAT_EMOJI = { 긴급:"⚠️", 학교:"🏫", 정치:"🏛️", 사회:"👥", 경제:"💰", 문화:"🎨", 기술:"💡" };

// 비동기 동작 버튼 공통 컴포넌트.
// 클릭하면 onClick 의 작업(주로 네트워크/DB)이 끝날 때까지 버튼이 자동으로 비활성화되고
// "처리 중..." 표시로 바뀐다 → 응답이 늦을 때 사용자가 두 번 눌러 중복 제출하는 실수를 막는다.
// - onClick 이 Promise 를 반환하면 그 동안 busy 유지(완료/실패 후 자동 복귀).
// - busyRef(동기)로 같은 틱의 연타도 즉시 차단(setState 는 비동기라 두 번째 클릭이 옛 값을 읽을 수 있음).
// - busyLabel 로 "삭제 중" 등 문구를 지정(기본: 스피너 + "처리 중...").
// - 기존 <button> 속성(className/style/title/aria-label 등)은 그대로 통과.
function AsyncButton({ onClick, children, busyLabel, busyIcon=true, disabled=false, className="", ...rest }) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const run = async (e) => {
    if(busyRef.current || disabled || !onClick) return;
    busyRef.current = true; setBusy(true);
    try{ await onClick(e); }
    finally{ busyRef.current = false; setBusy(false); }
  };
  return (
    <button {...rest} disabled={disabled||busy} aria-busy={busy} onClick={run}
      className={`${className}${busy?" opacity-60 cursor-not-allowed":""}`}>
      {busy
        ? (busyLabel!==undefined
            ? busyLabel
            : <><RefreshCw size={14} className="animate-spin"/>처리 중...</>)
        : children}
    </button>
  );
}

// fit: 잘라내지 않고 원본 비율 그대로 전체를 보여준다(헤드라인 전용). 높이는 이미지가 정하고,
// 너무 긴 세로 사진은 80vh로 제한하되 남는 여백은 같은 사진을 흐리게 깔아 채운다.
function ArticleImage({ image, category, title, priority=false, fit=false, className="", style={} }) {
  const [failed, setFailed] = useState(false);
  const show = image && !failed;
  const emoji = CAT_EMOJI[category];
  if (fit && show) return (
    <div className={`relative overflow-hidden flex items-center justify-center ${className}`}
      style={{ background: catGradient[category]||"linear-gradient(135deg,#374151,#6b7280)", ...style }}>
      <img src={image} alt="" aria-hidden="true" decoding="async"
        className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-60"/>
      <img src={image} alt={title||""}
        loading={priority?"eager":"lazy"}
        fetchpriority={priority?"high":"auto"}
        decoding="async"
        className="relative block w-full h-auto max-h-[80vh] object-contain" onError={()=>setFailed(true)}/>
    </div>
  );
  return (
    <div className={`relative overflow-hidden ${className}`}
      style={{ background: catGradient[category]||"linear-gradient(135deg,#374151,#6b7280)", ...style }}>
      {show
        ? <img src={image} alt={title||""}
            loading={priority?"eager":"lazy"}
            fetchpriority={priority?"high":"auto"}
            decoding="async"
            className="w-full h-full object-cover absolute inset-0" onError={()=>setFailed(true)}/>
        : <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-white select-none">
            {emoji
              ? <span className="text-4xl md:text-5xl drop-shadow-md leading-none">{emoji}</span>
              : <FileText size={26} className="drop-shadow-md opacity-90"/>}
            <span className="text-white/90 font-semibold text-xs md:text-sm tracking-wide drop-shadow">{category||"기사"}</span>
          </div>}
    </div>
  );
}

/* ── 북마크 토글 버튼 ── */
function BookmarkButton({ articleId, user, bookmarks, onToggle, dark }) {
  const active = bookmarks.includes(articleId);
  if (!user) return null;
  return (
    <button onClick={()=>onToggle(articleId, !active)}
      aria-label={active?"북마크 해제":"북마크 추가"}
      className={`flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border transition-all ${active?"bg-amber-500 border-amber-500 text-white hover:bg-amber-600":(dark?"border-gray-700 text-gray-300 hover:bg-gray-800":"border-gray-300 text-gray-600 hover:bg-gray-50")}`}>
      {active ? <BookmarkCheck size={13}/> : <Bookmark size={13}/>}
      {active ? "저장됨" : "저장"}
    </button>
  );
}

/* ── 관련 기사 추천 ── */
function RelatedArticles({ current, articles, onOpen, dark }) {
  const SC = useContext(SCContext);
  const card = dark ? "bg-gray-900 border-gray-800" : "bg-white border-gray-200";
  const related = articles
    .filter(a => a.id !== current.id && a.status === "published" && a.category === current.category)
    .slice(0, 4);
  if (related.length === 0) return null;
  return (
    <div className="mt-10 md:mt-12">
      <h3 className="font-bold text-base md:text-lg mb-4 flex items-center gap-2"><FileText size={17} style={{color:dark?SC_DARK:SC}}/> 이 기사와 관련된 글</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:gap-4">
        {related.map(a => (
          <ArticleLink key={a.id} article={a} onOpen={onOpen}
            className={`block cursor-pointer rounded-xl border overflow-hidden hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 group ${card} ${a.type==="칼럼"?"border-l-4 border-l-amber-400":""}`}>
            <ArticleImage image={a.image} category={a.category} title={a.title} className="w-full h-24 sm:h-28"/>
            <div className="p-3">
              <div className="flex gap-1 mb-1.5">
                <span className={`text-[10px] text-white px-2 py-0.5 rounded-full ${typeColor[a.type]||"bg-gray-500"}`}>{a.type||"기사"}</span>
                <span className={`text-[10px] text-white px-2 py-0.5 rounded-full ${catColor[a.category]||"bg-gray-500"}`}>{a.category}</span>
              </div>
              <p className="font-semibold text-sm leading-snug line-clamp-2 group-hover:opacity-80 transition-opacity">{a.title}</p>
            </div>
          </ArticleLink>
        ))}
      </div>
    </div>
  );
}

/* ── 기사 링크: 검색엔진이 따라갈 수 있는 실제 링크. 일반 클릭은 새로고침 없이 앱 안에서 연다 ── */
function ArticleLink({ article, onOpen, className, children }) {
  const handleClick = e => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onOpen(article);
  };
  return <a href={`/article/${article.id}`} onClick={handleClick} className={className}>{children}</a>;
}

/* ── 읽기 진도바 ── */
function ReadingProgress({ dark }) {
  const SC = useContext(SCContext);
  const [pct, setPct] = useState(0);
  useEffect(()=>{
    const onScroll = () => {
      const h = document.documentElement;
      const total = h.scrollHeight - h.clientHeight;
      setPct(total > 0 ? Math.min(100, Math.max(0, (h.scrollTop / total) * 100)) : 0);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return ()=>{ window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); };
  },[]);
  return (
    <div className="fixed top-0 left-0 right-0 z-50 h-1 pointer-events-none">
      <div className="h-full transition-[width] duration-150 ease-out" style={{width:`${pct}%`, backgroundColor:dark?SC_DARK:SC, boxShadow:`0 0 8px ${dark?SC_DARK:SC}80`}}/>
    </div>
  );
}

/* ── 카드 스켈레톤 ── */
function SkeletonCard({ dark, count=4 }) {
  const base = dark ? "bg-gray-900 border-gray-800" : "bg-white border-gray-200";
  const bar  = dark ? "bg-gray-800" : "bg-gray-200";
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-5">
      {Array.from({length:count}).map((_,i)=>(
        <div key={i} className={`rounded-xl border overflow-hidden ${base} animate-pulse`}>
          <div className={`w-full h-36 sm:h-40 md:h-44 lg:h-48 ${bar}`}/>
          <div className="p-3 md:p-4 space-y-2">
            <div className="flex gap-1.5">
              <div className={`h-4 w-12 rounded-full ${bar}`}/>
              <div className={`h-4 w-12 rounded-full ${bar}`}/>
            </div>
            <div className={`h-4 w-full rounded ${bar}`}/>
            <div className={`h-4 w-4/5 rounded ${bar}`}/>
            <div className={`h-3 w-3/5 rounded ${bar}`}/>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── 실시간 금융 패널 ── */
function FinancePanel({ dark }) {
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // force  : 엣지 캐시(s-maxage=120)를 쿼리스트링으로 우회해 즉시 신선값을 받음(수동 새로고침).
  // silent : 기존 값을 지우지 않고 조용히 교체(자동 갱신·데이터 있는 상태의 수동 새로고침).
  const fetchData = async (attempt=0, { force=false, silent=false } = {}) => {
    if (attempt===0){ if (silent) setRefreshing(true); else { setLoading(true); setError(false); } }
    try {
      const bust = attempt>0 || force;
      const url = bust ? `/api/finance?r=${attempt}&t=${Date.now()}` : '/api/finance';
      const res = await fetch(url, { cache: 'no-store' });   // 브라우저 캐시도 우회
      if (!res.ok) throw new Error();
      const json = await res.json();
      if (json.error) throw new Error();
      setData(json); setLoading(false); setRefreshing(false);
      // 주가 지수 중 누락이 있으면(야후 일시 차단) 백그라운드로 한 번 더 시도(최대 2회, 캐시 우회).
      const missing = ['kospi','kosdaq','nasdaq','sp500','dow'].some(k => json[k]==null);
      if (missing && attempt < 2) setTimeout(()=>fetchData(attempt+1, { force:true, silent }), 4000);
    } catch {
      if (attempt===0 && !silent) setError(true);
      setLoading(false); setRefreshing(false);
    }
  };

  // 최초 1회(캐시 허용, 빠른 표시) + 60초마다 조용히 갱신.
  // 자동 갱신은 캐시 가능한 요청이라 서버 s-maxage=120이 야후 호출 폭주를 막아준다.
  useEffect(()=>{
    fetchData();
    const id = setInterval(()=>fetchData(0, { silent:true }), 60000);
    return ()=>clearInterval(id);
  },[]);

  const card = dark ? "bg-gray-800 border-gray-700" : "bg-gray-50 border-gray-100";
  const sub  = dark ? "text-gray-400" : "text-gray-500";

  // 사이드바(좁은 폭)용: 한 줄에 지표명 · 값 · 등락을 나란히 세로로 쌓는다.
  const renderCard = (label, value, change) => {
    if (value == null) return null;
    const up = change?.startsWith("+");
    return (
      <div key={label} className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 ${card}`}>
        <p className="text-xs font-medium text-gray-400 flex-shrink-0">{label}</p>
        <div className="text-right min-w-0">
          <p className={`text-sm font-extrabold leading-tight ${dark?"text-gray-100":"text-gray-800"}`}>{value}</p>
          {change && (
            <p className={`text-[11px] font-semibold leading-tight ${up?"text-red-500":"text-blue-500"}`}>{change}</p>
          )}
        </div>
      </div>
    );
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className={`font-bold text-sm flex items-center gap-1.5 ${dark?"text-gray-100":"text-gray-900"}`}>
          📈 실시간 금융 지표
        </h3>
        <button onClick={()=>fetchData(0,{force:true, silent:!!data})} disabled={refreshing} className={`transition-colors disabled:opacity-60 ${dark?"text-gray-600 hover:text-gray-300":"text-gray-300 hover:text-gray-600"}`} title="새로고침">
          <RefreshCw size={15} className={refreshing?"animate-spin":""}/>
        </button>
      </div>
      {loading && (
        <div className={`flex items-center gap-2 py-2 ${dark?"text-gray-500":"text-gray-400"}`}>
          <RefreshCw size={15} className="animate-spin"/> <span className="text-sm">데이터 불러오는 중...</span>
        </div>
      )}
      {error && <span className="text-sm text-red-400">데이터 로드 실패 — 새로고침을 눌러주세요</span>}
      {!loading&&!error&&data&&(
        <div className="space-y-3">
          <div>
            <p className={`text-[11px] font-bold mb-1.5 ${sub}`}>주가 지수</p>
            <div className="space-y-1.5">
              {renderCard("코스피",   data.kospi,   data.kospi_change)}
              {renderCard("코스닥",   data.kosdaq,  data.kosdaq_change)}
              {renderCard("NASDAQ",  data.nasdaq,  data.nasdaq_change)}
              {renderCard("S&P 500", data.sp500,   data.sp500_change)}
              {renderCard("다우존스", data.dow,     data.dow_change)}
            </div>
          </div>
          <div>
            <p className={`text-[11px] font-bold mb-1.5 ${sub}`}>💱 환율 · 금리 · 원자재</p>
            <div className="space-y-1.5">
              {renderCard("원/달러",  data.usdkrw!=null?data.usdkrw+"원":null, null)}
              {renderCard("기준금리", data.rate,         null)}
              {renderCard("WTI 원유", data.oil!=null?"$"+data.oil:null,      data.oil_change)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
/* ── 날씨 패널 (제주 표선 기준, Open-Meteo 무료 API) ── */
function WeatherPanel({ dark }) {
  const [weather, setWeather] = useState(null);
  const [daily,   setDaily]   = useState(null);
  const [air,     setAir]     = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(false);

  const WMO_LABEL = {0:"맑음",1:"대체로 맑음",2:"구름 조금",3:"흐림",45:"안개",48:"안개",51:"이슬비",53:"이슬비",55:"이슬비",61:"비",63:"비",65:"강한 비",71:"눈",73:"눈",75:"강한 눈",80:"소나기",81:"소나기",82:"강한 소나기",95:"뇌우",96:"뇌우",99:"뇌우"};
  const WMO_ICON  = {0:"☀️",1:"🌤️",2:"⛅",3:"☁️",45:"🌫️",48:"🌫️",51:"🌦️",53:"🌦️",55:"🌧️",61:"🌧️",63:"🌧️",65:"🌧️",71:"❄️",73:"❄️",75:"❄️",80:"🌦️",81:"🌦️",82:"🌧️",95:"⛈️",96:"⛈️",99:"⛈️"};

  const TEMP_LEVELS = [
    { max: 0,        emoji: "🥶", label: "매우 추움", color: "text-blue-600",   bar: "bg-blue-600" },
    { max: 10,       emoji: "🧥", label: "추움",     color: "text-sky-400",    bar: "bg-sky-400" },
    { max: 22,       emoji: "😊", label: "쾌적",     color: "text-green-500",  bar: "bg-green-400" },
    { max: 30,       emoji: "☀️", label: "더움",     color: "text-orange-500", bar: "bg-orange-500" },
    { max: Infinity, emoji: "🥵", label: "폭염",     color: "text-red-600",    bar: "bg-red-600" },
  ];

  const HUMIDITY_LEVELS = [
    { max: 20,       emoji: "💀", label: "매우 건조", color: "text-red-500",    bar: "bg-red-400" },
    { max: 40,       emoji: "🏜️", label: "건조",     color: "text-orange-400", bar: "bg-orange-400" },
    { max: 60,       emoji: "😊", label: "쾌적",     color: "text-green-500",  bar: "bg-green-400" },
    { max: 80,       emoji: "💧", label: "습함",     color: "text-blue-400",   bar: "bg-blue-400" },
    { max: Infinity, emoji: "🌊", label: "매우 습함", color: "text-blue-600",   bar: "bg-blue-600" },
  ];

  const WIND_LEVELS = [
    { max: 10,       emoji: "🍃", label: "고요",   color: "text-green-400",  bar: "bg-green-400" },
    { max: 20,       emoji: "🌬️", label: "약풍",   color: "text-teal-400",   bar: "bg-teal-400" },
    { max: 40,       emoji: "💨", label: "보통",   color: "text-yellow-400", bar: "bg-yellow-400" },
    { max: 60,       emoji: "🌪️", label: "강풍",   color: "text-orange-500", bar: "bg-orange-500" },
    { max: Infinity, emoji: "⛈️", label: "폭풍",   color: "text-red-600",    bar: "bg-red-600" },
  ];

  // 미세먼지(PM10, ㎍/㎥) — 5단계
  const DUST_LEVELS = [
    { max: 15,       emoji: "😍", label: "최고",   color: "text-blue-500",   bar: "bg-blue-500" },
    { max: 30,       emoji: "😊", label: "좋음",   color: "text-green-500",  bar: "bg-green-400" },
    { max: 80,       emoji: "😐", label: "보통",   color: "text-yellow-500", bar: "bg-yellow-400" },
    { max: 150,      emoji: "😷", label: "나쁨",   color: "text-orange-500", bar: "bg-orange-500" },
    { max: Infinity, emoji: "🤢", label: "최악",   color: "text-red-600",    bar: "bg-red-600" },
  ];

  const getLevelIdx = (levels, v) => {
    const i = levels.findIndex(l => v <= l.max);
    return i === -1 ? levels.length - 1 : i;
  };

  const DAY_NAMES = ["일","월","화","수","목","금","토"];

  useEffect(()=>{
    (async()=>{
      setLoading(true); setError(false);
      try {
        const [res, aqRes] = await Promise.all([
          fetch(
            "https://api.open-meteo.com/v1/forecast?latitude=33.32&longitude=126.84" +
            "&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,precipitation" +
            "&daily=weather_code,temperature_2m_max,temperature_2m_min" +
            "&forecast_days=7&timezone=Asia/Seoul"
          ),
          fetch(
            "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=33.32&longitude=126.84" +
            "&current=pm10,pm2_5&timezone=Asia/Seoul"
          ).catch(()=>null),
        ]);
        if (!res.ok) throw new Error();
        const json = await res.json();
        setWeather(json.current);
        setDaily(json.daily);
        if (aqRes && aqRes.ok) { try { const aj = await aqRes.json(); setAir(aj.current); } catch {} }
      } catch { setError(true); }
      setLoading(false);
    })();
  },[]);

  const code     = weather?.weather_code ?? -1;
  const card     = dark ? "bg-gray-800 border-gray-700" : "bg-gray-50 border-gray-100";
  const val      = dark ? "text-gray-100" : "text-gray-800";
  const sub      = dark ? "text-gray-400" : "text-gray-500";
  const emptyBar = dark ? "bg-gray-700" : "bg-gray-200";
  const tIdx     = weather != null ? getLevelIdx(TEMP_LEVELS, weather.temperature_2m) : -1;
  const hIdx     = weather != null ? getLevelIdx(HUMIDITY_LEVELS, weather.relative_humidity_2m) : -1;
  const wIdx     = weather != null ? getLevelIdx(WIND_LEVELS, weather.wind_speed_10m) : -1;
  const tLevel   = tIdx >= 0 ? TEMP_LEVELS[tIdx] : null;
  const hLevel   = hIdx >= 0 ? HUMIDITY_LEVELS[hIdx] : null;
  const wLevel   = wIdx >= 0 ? WIND_LEVELS[wIdx] : null;
  const pm10     = air?.pm10;
  const dIdx     = pm10 != null ? getLevelIdx(DUST_LEVELS, pm10) : -1;
  const dustLevel= dIdx >= 0 ? DUST_LEVELS[dIdx] : null;
  const precip   = weather?.precipitation ?? 0;

  return (
    <div>
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <h3 className={`font-bold text-sm flex items-center gap-1.5 ${dark?"text-gray-100":"text-gray-900"}`}>
          🌤️ 현재 날씨
        </h3>
        <span className={`text-[11px] ${dark?"text-gray-500":"text-gray-400"}`}>제주 표선 기준</span>
      </div>
      {loading && (
        <div className={`flex items-center gap-2 py-2 ${dark?"text-gray-500":"text-gray-400"}`}>
          <RefreshCw size={15} className="animate-spin"/> <span className="text-sm">날씨 불러오는 중...</span>
        </div>
      )}
      {error && <span className="text-sm text-red-400">날씨 데이터 로드 실패</span>}
      {!loading&&!error&&weather&&(
        <>
          <div className="grid grid-cols-2 gap-2 mb-4">
            <div className={`col-span-2 rounded-xl border px-3 py-2.5 flex items-center gap-3 ${card}`}>
              <p className="text-3xl leading-none">{WMO_ICON[code]??"🌡️"}</p>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-gray-400">날씨</p>
                <p className={`text-sm font-semibold ${dark?"text-gray-300":"text-gray-600"}`}>{WMO_LABEL[code]??"알 수 없음"}</p>
              </div>
              {precip > 0 && (
                <div className="flex items-center gap-1 ml-auto text-[11px] font-medium text-blue-400 leading-tight" title="현재 강수량">
                  <span>☔</span><span>{precip}mm</span>
                </div>
              )}
            </div>
            <div className={`rounded-xl border px-2.5 py-2.5 ${card}`}>
              <p className="text-[11px] font-medium mb-0.5 text-gray-400">기온</p>
              <p className={`text-lg font-extrabold leading-tight ${val}`}>{weather.temperature_2m}°C</p>
              {tLevel && (
                <>
                  <div className={`flex items-center gap-1 mt-1 text-xs font-medium ${tLevel.color}`}>
                    <span>{tLevel.emoji}</span><span>{tLevel.label}</span>
                  </div>
                  <div className="flex gap-0.5 mt-1.5">
                    {TEMP_LEVELS.map((l,i)=>(
                      <div key={i} className={`h-1.5 flex-1 rounded-full ${i<=tIdx ? l.bar : emptyBar}`}/>
                    ))}
                  </div>
                </>
              )}
            </div>
            <div className={`rounded-xl border px-2.5 py-2.5 ${card}`}>
              <p className="text-[11px] font-medium mb-0.5 text-gray-400">습도</p>
              <p className={`text-lg font-extrabold leading-tight ${val}`}>{weather.relative_humidity_2m}%</p>
              {hLevel && (
                <>
                  <div className={`flex items-center gap-1 mt-1 text-xs font-medium ${hLevel.color}`}>
                    <span>{hLevel.emoji}</span><span>{hLevel.label}</span>
                  </div>
                  <div className="flex gap-0.5 mt-1.5">
                    {HUMIDITY_LEVELS.map((l,i)=>(
                      <div key={i} className={`h-1.5 flex-1 rounded-full ${i<=hIdx ? l.bar : emptyBar}`}/>
                    ))}
                  </div>
                </>
              )}
            </div>
            <div className={`rounded-xl border px-2.5 py-2.5 ${card}`}>
              <p className="text-[11px] font-medium mb-0.5 text-gray-400">풍속</p>
              <p className={`text-lg font-extrabold leading-tight ${val}`}>{weather.wind_speed_10m}<span className="text-xs font-medium"> km/h</span></p>
              {wLevel && (
                <>
                  <div className={`flex items-center gap-1 mt-1 text-xs font-medium ${wLevel.color}`}>
                    <span>{wLevel.emoji}</span><span>{wLevel.label}</span>
                  </div>
                  <div className="flex gap-0.5 mt-1.5">
                    {WIND_LEVELS.map((l,i)=>(
                      <div key={i} className={`h-1.5 flex-1 rounded-full ${i<=wIdx ? l.bar : emptyBar}`}/>
                    ))}
                  </div>
                </>
              )}
            </div>
            <div className={`rounded-xl border px-2.5 py-2.5 ${card}`}>
              <p className="text-[11px] font-medium mb-0.5 text-gray-400">미세먼지</p>
              <p className={`text-lg font-extrabold leading-tight ${val}`}>{pm10!=null?Math.round(pm10):"–"}<span className="text-xs font-medium"> ㎍</span></p>
              {dustLevel ? (
                <>
                  <div className={`flex items-center gap-1 mt-1 text-xs font-medium ${dustLevel.color}`}>
                    <span>{dustLevel.emoji}</span><span>{dustLevel.label}</span>
                  </div>
                  <div className="flex gap-0.5 mt-1.5">
                    {DUST_LEVELS.map((l,i)=>(
                      <div key={i} className={`h-1.5 flex-1 rounded-full ${i<=dIdx ? l.bar : emptyBar}`}/>
                    ))}
                  </div>
                </>
              ) : (
                <p className={`text-xs mt-1 ${sub}`}>정보 없음</p>
              )}
            </div>
          </div>

          {daily && (
            <div>
              <p className={`text-xs font-bold mb-2 ${sub}`}>📅 일주일 예보</p>
              <div className="space-y-1">
                {daily.time.map((dateStr,i)=>{
                  const d  = new Date(dateStr);
                  const dc = daily.weather_code[i];
                  return (
                    <div key={i} className={`rounded-lg border px-3 py-1.5 flex items-center gap-2 ${card} ${i===0?"ring-2 ring-green-500":""}`}>
                      <p className={`text-xs font-bold w-8 flex-shrink-0 ${i===0?"text-green-500":sub}`}>{i===0?"오늘":DAY_NAMES[d.getDay()]}</p>
                      <p className="text-lg leading-tight">{WMO_ICON[dc]??"🌡️"}</p>
                      <p className="ml-auto text-xs whitespace-nowrap">
                        <span className={`font-bold ${val}`}>{daily.temperature_2m_max[i]}°</span>
                        <span className={`mx-1 ${sub}`}>/</span>
                        <span className="text-blue-400">{daily.temperature_2m_min[i]}°</span>
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
/* ── 사이드바 정보 박스 (금융 지표 + 날씨, 세로로 쌓임) ── */
function SidebarInfo({ dark, card }) {
  return (
    <>
      <div className={`rounded-xl border p-4 lg:p-5 ${card}`}><FinancePanel dark={dark}/></div>
      <div className={`rounded-xl border p-4 lg:p-5 ${card}`}><WeatherPanel dark={dark}/></div>
    </>
  );
}
// 좋아요 상태는 본문 공감 버튼과 모바일 하단 바가 함께 쓰므로 App에서 한 번만 만들어 넘긴다.
function useArticleLike(articleId, user) {
  const [liked, setLiked]   = useState(false);
  const [count, setCount]   = useState(0);
  const [bounce, setBounce] = useState(false);
  const userKey = user ? (user.isMember ? user.id : `staff:${user.id}`) : getAnonId();
  // 회원만 세션 클라이언트(JWT)로 본인 좋아요 행(auth.uid)을 조회/기록한다(RLS al_member_*).
  // 익명·스태프(및 로그아웃 후 localStorage에 만료 JWT가 남은 경우)는 supabasePublic(anon 키)로 →
  // 만료 JWT가 요청에 붙어 401이 나던 문제를 차단. (supabase.js의 supabasePublic 도입 취지와 동일)
  const db = user?.isMember ? supabase : supabasePublic;

  useEffect(()=>{
    if(!articleId) return;
    setLiked(false); setCount(0);
    (async()=>{
      try{
        const { data } = await db.from('articles').select('like_count').eq('id', articleId).single();
        if(data) setCount(data.like_count || 0);
      }catch{}
      try{
        const { data } = await db.from('article_likes')
          .select('article_id').eq('user_id', userKey).eq('article_id', articleId).maybeSingle();
        setLiked(!!data);
      }catch{}
    })();
  },[articleId, userKey]);

  const toggle = async () => {
    const prevLiked = liked, prevCount = count;
    const newLiked = !liked;
    const newCount = newLiked ? count+1 : Math.max(0, count-1);
    setLiked(newLiked); setCount(newCount);
    if(newLiked){ setBounce(true); setTimeout(()=>setBounce(false),400); }
    // 좋아요 본체(article_likes)를 먼저 기록 — 실패하면 화면을 원복하고 알린다(조용히 삼키지 않음).
    let err = null;
    try{
      const r = newLiked
        ? await db.from('article_likes').insert({ user_id:userKey, article_id:articleId })
        : await db.from('article_likes').delete().eq('user_id', userKey).eq('article_id', articleId);
      err = r?.error || null;
    }catch(e){ err = e; }
    if(err){
      setLiked(prevLiked); setCount(prevCount);
      alert('좋아요 저장에 실패했어요. 로그인이 만료됐을 수 있으니 새로고침 후 다시 시도해주세요.');
      return;
    }
    // 표시용 카운터 동기화(부가) — 임의값 변조 차단 위해 +1/-1 증감 RPC 사용.
    // RPC 미적용(마이그레이션 전) 환경에선 직접 갱신으로 폴백.
    try{ const { error } = await db.rpc('bump_article_like', { p_id: articleId, p_delta: newLiked?1:-1 }); if(error) await db.from('articles').update({ like_count: newCount }).eq('id', articleId); }catch{}
  };

  return { liked, count, bounce, toggle };
}

function LikeButton({ like, dark }) {
  const { liked, count, bounce, toggle } = like;
  return (
    <div className="flex justify-center my-6 md:my-8">
      <button onClick={toggle}
        className={`flex flex-col items-center gap-1 md:gap-1.5 px-6 py-3 md:px-8 md:py-4 rounded-2xl border-2 transition-all duration-200 ${liked?"border-red-400 bg-red-50":"border-gray-200 hover:border-red-300 hover:bg-red-50"} ${dark&&!liked?"bg-gray-800 border-gray-700 hover:bg-gray-700":""}`}
        style={{transform: bounce?"scale(1.25)":"scale(1)", transition:"transform 0.2s cubic-bezier(.36,.07,.19,.97)"}}>
        <span style={{lineHeight:1, filter: liked?"drop-shadow(0 0 6px #f87171)":"none"}} className="text-2xl md:text-3xl">
          {liked?"❤️":"🤍"}
        </span>
        <span className={`text-sm font-bold ${liked?"text-red-500":"text-gray-400"}`}>{count}</span>
        <span className={`text-xs ${liked?"text-red-400":"text-gray-400"}`}>{liked?"공감했어요":"공감하기"}</span>
      </button>
    </div>
  );
}

/* ── 댓글 섹션 ── */
function CommentSection({ articleId, user, dark }) {
  const SC = useContext(SCContext);
  const [comments,  setComments]  = useState([]);
  const [name,      setName]      = useState("");
  const [text,      setText]      = useState("");
  const [loading,   setLoading]   = useState(true);
  const [replyTo,   setReplyTo]   = useState(null);
  const [replyText, setReplyText] = useState("");
  const [replyName, setReplyName] = useState("");
  const [likedIds,  setLikedIds]  = useState(()=>{
    try{ return JSON.parse(localStorage.getItem("cv_cmt_likes_"+articleId)||"[]"); }catch{ return []; }
  });
  // 중복 등록 방지: 전송 중 재클릭/엔터를 막는다. ref 는 동기적이라 같은 틱의 더블클릭도
  // 즉시 차단(상태 갱신은 비동기라 두 번째 클릭이 옛 값을 읽어 통과할 수 있음). state 는 버튼 비활성 UI용.
  const submittingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);

  const card = dark ? "bg-gray-800 border-gray-700" : "bg-gray-50 border-gray-200";
  const inp  = dark ? "bg-gray-700 border-gray-600 text-white placeholder-gray-400" : "bg-white border-gray-300 placeholder-gray-400";
  const sub  = dark ? "text-gray-400" : "text-gray-500";
  // 비회원/스태프(및 로그아웃 후 만료 JWT 잔존)는 anon 키로 → 만료 JWT 첨부 401 방지. (LikeButton과 동일 방침)
  const db = user?.isMember ? supabase : supabasePublic;
  const [hp, setHp] = useState("");  // 허니팟(봇 차단) — 사람에겐 안 보임

  // 댓글 작성은 서버(/api/comments) 경유 — 봇/스팸 방어(IP 레이트리밋·허니팟). 직접 INSERT는 RLS로 차단됨.
  // 회원은 세션 JWT를 보내 서버가 실명으로 기록(스태프는 HttpOnly 쿠키 자동 전송, 익명은 헤더 없음).
  const commentAuthHeaders = async () => {
    if(user?.isMember){ try{ const { data } = await supabase.auth.getSession(); const t=data?.session?.access_token; if(t) return { Authorization:`Bearer ${t}` }; }catch{} }
    return {};
  };
  const postComment = async (payload) => {
    const res = await fetch('/api/comments', {
      method:'POST',
      headers:{ 'Content-Type':'application/json', ...(await commentAuthHeaders()) },
      body: JSON.stringify({ ...payload, hp }),
    });
    let json={}; try{ json=await res.json(); }catch{}
    if(!res.ok) throw new Error(json.error || `요청 실패 (HTTP ${res.status})`);
    return json;
  };

  useEffect(()=>{
    (async()=>{
      setLoading(true);
      try{
        const { data } = await db.from("comments").select("*")
          .eq("article_id", articleId).order("created_at",{ascending:true});
        setComments(data||[]);
      }catch{ setComments([]); }
      setLoading(false);
    })();
  },[articleId]);

  const saveLikes = (ids) => {
    setLikedIds(ids);
    try{ localStorage.setItem("cv_cmt_likes_"+articleId, JSON.stringify(ids)); }catch{}
  };

  const toggleLike = async (cmt) => {
    const already = likedIds.includes(cmt.id);
    const newLikes = already ? (cmt.likes||0) - 1 : (cmt.likes||0) + 1;
    const newIds   = already ? likedIds.filter(i=>i!==cmt.id) : [...likedIds, cmt.id];
    setComments(prev => prev.map(c => c.id===cmt.id ? {...c, likes:newLikes} : c));
    saveLikes(newIds);
    try{ const { error } = await db.rpc('bump_comment_like', { p_id: cmt.id, p_delta: already?-1:1 }); if(error) await db.from("comments").update({likes:newLikes}).eq("id",cmt.id); }catch{}
  };

  const submitComment = async () => {
    if(!text.trim()) return;
    if(submittingRef.current) return;   // 전송 중 재클릭 차단(중복 댓글 방지)
    submittingRef.current = true; setSubmitting(true);
    try{
      const { comment } = await postComment({ action:'create', article_id:articleId, text:text.trim() });
      if(comment) setComments(prev=>[...prev, comment]);
      setName(""); setText("");
    }catch(e){ alert(e.message || '댓글 작성에 실패했습니다.'); }
    finally{ submittingRef.current = false; setSubmitting(false); }
  };

  const submitReply = async () => {
    if(!replyText.trim()||!replyTo) return;
    if(submittingRef.current) return;   // 전송 중 재클릭 차단(중복 답글 방지)
    submittingRef.current = true; setSubmitting(true);
    try{
      const { comment } = await postComment({ action:'reply', article_id:articleId, parent_id:replyTo.id, text:replyText.trim() });
      if(comment) setComments(prev=>[...prev, comment]);
      setReplyTo(null); setReplyText(""); setReplyName("");
    }catch(e){ alert(e.message || '답글 작성에 실패했습니다.'); }
    finally{ submittingRef.current = false; setSubmitting(false); }
  };

  const del = async (id) => {
    // 댓글 삭제는 RLS로 직접 차단됨 → 관리자(admin) 서버 API 경유.
    try{
      const res = await fetch('/api/comments', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ action:'delete', id }) });
      if(!res.ok) throw new Error();
    }catch{ alert('댓글 삭제에 실패했습니다.'); return; }
    setComments(prev => prev.filter(c => c.id!==id && c.parent_id!==id));
  };

  const roots      = comments.filter(c=>!c.parent_id);
  const getReplies = (pid) => comments.filter(c=>c.parent_id===pid);

  const CommentCard = ({ c, isReply=false }) => {
    const liked = likedIds.includes(c.id);
    const replyCls = isReply
      ? (dark ? "bg-gray-900 border-gray-700 ml-6" : "bg-white border-gray-200 ml-6")
      : card;
    return (
      <div className={"rounded-xl border p-3 " + replyCls}>
        <div className="flex items-center justify-between mb-1 flex-wrap gap-1">
          <div className="flex items-center gap-2">
            {isReply && <span className={"text-xs " + sub}>↳</span>}
            <span className="text-xs font-semibold">{c.name}</span>
            <span className={"text-xs " + sub} title={c.date}>{relTime(c.created_at) || c.date}</span>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={()=>toggleLike(c)}
              className={"flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border transition-colors " + (liked?(dark?"border-green-500 text-green-400 bg-green-900/30":"border-green-500 text-green-600 bg-green-50"):(dark?"border-gray-600 text-gray-400 hover:border-green-500 hover:text-green-400":"border-gray-300 text-gray-400 hover:border-green-400 hover:text-green-500"))}>
              👍 {c.likes||0}
            </button>
            {!isReply && (
              <button onClick={()=>{ setReplyTo(c); setReplyText(""); setReplyName(""); }}
                className={"flex items-center gap-0.5 text-xs transition-colors " + (dark?"text-gray-500 hover:text-blue-400":"text-gray-400 hover:text-blue-500")}>
                <MessageSquarePlus size={12}/> 답글
              </button>
            )}
            {canDelComment(user?.role) && (
              <AsyncButton onClick={()=>del(c.id)} busyLabel={<><RefreshCw size={11} className="animate-spin"/> 삭제 중</>} className="flex items-center gap-0.5 text-xs text-red-400 hover:text-red-600 transition-colors">
                <Trash2 size={11}/> 삭제
              </AsyncButton>
            )}
          </div>
        </div>
        <p className="text-sm leading-relaxed">{c.text}</p>
      </div>
    );
  };

  return (
    <div className="mt-8">
      <h3 className="font-bold text-base mb-4 flex items-center gap-2">
        <MessageCircle size={17} style={{color:dark?SC_DARK:SC}}/> 댓글
        <span className="text-sm font-normal text-gray-400">({comments.length})</span>
      </h3>
      <div className={"rounded-xl border p-4 mb-4 space-y-2 " + (dark?"bg-gray-900 border-gray-800":"bg-white border-gray-200")}>
        {/* 허니팟: 봇만 채우는 숨김 필드(사람에겐 안 보임) */}
        <input type="text" name="website" value={hp} onChange={e=>setHp(e.target.value)}
          tabIndex={-1} autoComplete="off" aria-hidden="true"
          style={{position:'absolute',left:'-9999px',width:1,height:1,opacity:0}}/>
        {user
          ? <p className={"text-xs font-medium " + (dark?"text-green-400":"text-green-600")}>{user.name} 으로 댓글 작성</p>
          : <input value={name} onChange={e=>setName(e.target.value)} placeholder="익명으로 작성됩니다"
              className={"w-full border rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-green-600 " + inp}/>
        }
        <textarea value={text} onChange={e=>setText(e.target.value)} rows={3} placeholder="댓글을 입력하세요..."
          className={"w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 resize-none " + inp}/>
        <button onClick={submitComment} disabled={submitting} style={{backgroundColor:SC}}
          className="flex items-center gap-1.5 px-4 py-2 text-white rounded-lg text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed">
          <Send size={13}/> {submitting ? "등록 중..." : "댓글 달기"}
        </button>
      </div>
      {loading && <p className="text-xs text-gray-400 text-center py-4">불러오는 중...</p>}
      {!loading && comments.length===0 && <p className="text-xs text-gray-400 text-center py-6">첫 번째 댓글을 남겨보세요!</p>}
      <div className="space-y-3">
        {roots.map(c=>(
          <div key={c.id}>
            <CommentCard c={c}/>
            {getReplies(c.id).length > 0 && (
              <div className="mt-2 space-y-2">
                {getReplies(c.id).map(r=><CommentCard key={r.id} c={r} isReply/>)}
              </div>
            )}
            {replyTo?.id===c.id && (
              <div className={"ml-6 mt-2 rounded-xl border p-3 space-y-2 " + (dark?"bg-gray-900 border-gray-700":"bg-white border-gray-200")}>
                <p className={"text-xs font-medium " + (dark?"text-blue-400":"text-blue-500")}>
                  ↳ <span className="font-semibold">{replyTo.name}</span> 님에게 답글
                </p>
                {!user && <input value={replyName} onChange={e=>setReplyName(e.target.value)} placeholder="이름 (선택, 미입력 시 익명)"
                  className={"w-full border rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 " + inp}/>}
                <textarea value={replyText} onChange={e=>setReplyText(e.target.value)} rows={2} placeholder="답글을 입력하세요..."
                  className={"w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none " + inp}/>
                <div className="flex gap-2">
                  <button onClick={submitReply} disabled={submitting}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-500 hover:bg-blue-600 text-white rounded-lg text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
                    <Send size={12}/> {submitting ? "등록 중..." : "답글 달기"}
                  </button>
                  <button onClick={()=>setReplyTo(null)}
                    className={"px-3 py-1.5 rounded-lg text-xs border transition-colors " + (dark?"border-gray-600 text-gray-400":"border-gray-300 text-gray-500")}>
                    취소
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── 건의함 ── */
// raised: 모바일 기사 화면에선 하단 액션 바가 있으므로 그 위로 올려 겹치지 않게 한다.
function SuggestionBox({ user, dark, onRequireLogin, onSessionExpired, raised=false }) {
  const SC = useContext(SCContext);
  const [open, setOpen]         = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [form, setForm]         = useState({ content:"" });
  const [sent, setSent]         = useState(false);
  const [hp, setHp]             = useState("");   // 허니팟(봇 차단)
  const sendingRef = useRef(false);               // 전송 중 재클릭 차단(중복 건의 방지)
  const [sending, setSending]   = useState(false);
  const card = dark?"bg-gray-900 border-gray-800 text-gray-100":"bg-white border-gray-200 text-gray-900";
  const inp  = dark?"bg-gray-800 border-gray-700 text-white placeholder-gray-500":"bg-white border-gray-300 placeholder-gray-400";

  // 건의 내용은 PII라 anon 직접 조회를 RLS로 차단 → 편집부 열람은 service_role 서버 API 경유.
  const loadSuggestions = async () => {
    try{
      const res = await fetch('/api/admin/suggestions');  // 스태프 인증은 HttpOnly 쿠키 자동 전송
      // 스태프 토큰(12시간) 만료 → 401. 빈 목록으로 오인하지 않도록 만료 처리(재로그인 유도).
      if(res.status === 401){ setSuggestions([]); setViewOpen(false); onSessionExpired?.(); return; }
      if(!res.ok){ setSuggestions([]); return; }
      const { suggestions:list } = await res.json();
      setSuggestions(list || []);
    }catch{ setSuggestions([]); }
  };

  useEffect(()=>{ if(viewOpen) loadSuggestions(); },[viewOpen]);

  // 건의 삭제는 관리자(admin)만. 서버가 권한을 재검증하므로 UI 숨김은 보조 수단.
  const deleteSuggestion = async (id) => {
    if(!window.confirm('이 건의를 삭제하시겠습니까?')) return;
    try{
      const res = await fetch(`/api/admin/suggestions?id=${encodeURIComponent(id)}`, { method:'DELETE' });
      if(res.status===401){ onSessionExpired?.(); return; }
      if(!res.ok) throw new Error();
      setSuggestions(prev=>prev.filter(s=>s.id!==id));
    }catch{ alert('건의 삭제에 실패했습니다.'); }
  };

  const submit = async () => {
    if(!user){ onRequireLogin?.(); return; }   // 로그인 후에만 건의 가능
    if(!form.content.trim()) return;
    if(sendingRef.current) return;             // 전송 중 재클릭 차단(중복 건의 방지)
    sendingRef.current = true; setSending(true);
    // 건의 작성은 서버(/api/comments) 경유 — 봇/스팸 방어(IP 레이트리밋·허니팟) + 신원 서버 강제(사칭 차단).
    // 직접 INSERT는 RLS로 차단됨. 회원은 세션 JWT 전송, 스태프는 HttpOnly 쿠키 자동 전송.
    let headers = { 'Content-Type':'application/json' };
    if(user.isMember){ try{ const { data } = await supabase.auth.getSession(); const t=data?.session?.access_token; if(t) headers.Authorization=`Bearer ${t}`; }catch{} }
    try{
      const res = await fetch('/api/comments', { method:'POST', headers, body: JSON.stringify({ action:'suggest', content:form.content.trim(), hp }) });
      if(res.status===401){ onSessionExpired?.(); return; }
      if(!res.ok) throw new Error();
    }catch{ alert('건의 전송에 실패했습니다. 다시 시도해주세요.'); return; }
    finally{ sendingRef.current = false; setSending(false); }
    setForm({content:""});
    setSent(true); setTimeout(()=>{ setSent(false); setOpen(false); },2000);
  };

  return (
    <>
      <div className={`fixed right-4 md:bottom-6 md:right-6 z-40 flex flex-col gap-2 items-end ${raised?"bottom-[calc(4.5rem+env(safe-area-inset-bottom))]":"bottom-4"}`}>
        {canReadBox(user?.role)&&(
          <button onClick={()=>setViewOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-full text-white text-xs font-medium shadow-lg hover:scale-105 transition-transform"
            style={{backgroundColor:HEADER_GREEN}}>
            <Inbox size={14}/> <span className="hidden sm:inline">건의함 열람</span><span className="sm:hidden">열람</span>
          </button>
        )}
        <button onClick={()=>{ if(!user){ alert('기사 건의는 로그인 후 이용할 수 있습니다.'); onRequireLogin?.(); return; } setOpen(true); }}
          aria-label="기사 건의하기"
          className="flex items-center gap-2 px-3.5 py-2.5 md:px-4 rounded-full text-white text-sm font-medium shadow-lg hover:scale-105 transition-transform bg-amber-500 hover:bg-amber-600">
          <MessageSquarePlus size={16}/> <span className="hidden sm:inline">기사 건의하기</span><span className="sm:hidden">건의</span>
        </button>
      </div>

      {open&&(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" onClick={()=>setOpen(false)}>
          <div className={`rounded-2xl shadow-2xl p-6 w-full max-w-sm ${card}`} onClick={e=>e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-bold text-base flex items-center gap-2"><MessageSquarePlus size={18} className="text-amber-500"/> 기사 건의하기</h3>
              <button onClick={()=>setOpen(false)}><X size={18}/></button>
            </div>
            {sent?(
              <div className="text-center py-6">
                <CheckCircle size={40} className="text-green-500 mx-auto mb-2"/>
                <p className="font-medium text-green-600">건의가 접수됐습니다!</p>
              </div>
            ):(
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-medium mb-1 block text-gray-500">건의자</label>
                  <div className={`w-full border rounded-lg px-3 py-2 text-sm flex items-center gap-1.5 ${inp}`}>
                    <PenLine size={13} className="text-amber-500 flex-shrink-0"/>
                    <span className="font-medium truncate">{user?.name}</span>
                    <span className="text-xs text-gray-400 ml-auto flex-shrink-0">실명으로 등록</span>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium mb-1 block text-gray-500">건의 내용 *</label>
                  {/* 허니팟: 봇만 채우는 숨김 필드 */}
                  <input type="text" name="website" value={hp} onChange={e=>setHp(e.target.value)}
                    tabIndex={-1} autoComplete="off" aria-hidden="true"
                    style={{position:'absolute',left:'-9999px',width:1,height:1,opacity:0}}/>
                  <textarea value={form.content} onChange={e=>setForm({...form,content:e.target.value})}
                    rows={4} placeholder="어떤 기사를 원하시나요?"
                    className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 resize-none ${inp}`}/>
                </div>
                <p className="text-xs text-gray-400 flex items-center gap-1"><Eye size={11}/> 건의 내용은 편집부만 열람할 수 있습니다.</p>
                <button onClick={submit} disabled={sending} className="w-full py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
                  <Send size={14}/> {sending?"전송 중...":"건의 보내기"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {viewOpen&&canReadBox(user?.role)&&(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" onClick={()=>setViewOpen(false)}>
          <div className={`rounded-2xl shadow-2xl p-6 w-full max-w-lg max-h-[80vh] flex flex-col ${card}`} onClick={e=>e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4 flex-shrink-0">
              <h3 className="font-bold text-base flex items-center gap-2"><Inbox size={18} style={{color:dark?SC_DARK:SC}}/> 기사 건의함</h3>
              <button onClick={()=>setViewOpen(false)}><X size={18}/></button>
            </div>
            {suggestions.length===0
              ?<div className="text-center py-10 text-gray-400 text-sm">아직 건의된 내용이 없습니다.</div>
              :<div className="space-y-3 overflow-y-auto pr-1">
                {suggestions.map(s=>(
                  <div key={s.id} className={`rounded-xl border p-4 ${dark?"bg-gray-800 border-gray-700":"bg-gray-50 border-gray-200"}`}>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-medium text-amber-600">✍️ {s.name}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-gray-400">{s.date}</span>
                        {user?.role==="admin" && (
                          <AsyncButton onClick={()=>deleteSuggestion(s.id)} aria-label="건의 삭제" busyLabel={<><RefreshCw size={12} className="animate-spin"/> 삭제 중</>}
                            className="flex items-center gap-0.5 text-xs text-red-400 hover:text-red-600 transition-colors">
                            <Trash2 size={12}/> 삭제
                          </AsyncButton>
                        )}
                      </div>
                    </div>
                    <p className="text-sm leading-relaxed">{s.content}</p>
                  </div>
                ))}
              </div>
            }
          </div>
        </div>
      )}
    </>
  );
}

/* ── 메인 앱 ── */
/* ── 공유 모달 ── */
/* ── 검색 드롭다운 ── */
/* ── 약관 전문 모달 ── */
const TERMS_TEXT = {
  service: {
    title: "서비스 이용약관",
    content: `제1조 (목적)
이 약관은 표선고등학교 학생 언론사 '오리너구리'(이하 "서비스")가 제공하는 웹사이트 이용에 관한 조건 및 절차, 이용자와 서비스의 권리·의무 및 책임 사항을 규정함을 목적으로 합니다.

제2조 (이용 대상)
본 서비스는 표선고등학교 학생, 교직원 및 서비스에 관심 있는 일반 이용자를 대상으로 합니다. 회원 가입은 만 14세 이상이어야 하며, 14세 미만의 경우 법정 대리인의 동의가 필요합니다.

제3조 (회원 의무)
① 회원은 가입 시 정확한 정보를 입력해야 합니다.
② 회원은 자신의 계정 정보를 타인에게 공유하거나 양도할 수 없습니다.
③ 회원은 타인의 명예를 훼손하거나 불쾌감을 주는 내용을 게시하지 않아야 합니다.

제4조 (금지 행위)
다음 각 호의 행위는 금지됩니다.
① 타인의 개인정보 무단 수집·이용
② 허위 사실 유포 및 명예훼손
③ 저작권 등 지식재산권 침해
④ 서비스 운영 방해 행위
⑤ 욕설·비방·혐오 표현 등 부적절한 콘텐츠 게시

제5조 (게시물 관리)
① 회원이 작성한 기사·칼럼은 관리자 검토 후 게재됩니다.
② 서비스는 법령 위반 또는 약관 위반 게시물을 사전 통보 없이 삭제할 수 있습니다.
③ 게시물의 저작권은 작성자에게 귀속되며, 작성자는 서비스 내 게재를 허락한 것으로 간주합니다.

제6조 (서비스 변경 및 중단)
서비스는 운영상 필요에 따라 서비스 내용을 변경하거나 중단할 수 있으며, 이에 대해 별도의 보상을 하지 않습니다.

제7조 (약관 변경)
서비스는 약관을 변경할 경우 최소 7일 전에 공지하며, 변경 후 계속 이용 시 변경된 약관에 동의한 것으로 간주합니다.

시행일: 2026년 5월 1일`,
  },
  privacy: {
    title: "개인정보 처리방침",
    content: `표선고등학교 학생 언론사 '오리너구리'(이하 "서비스")는 이용자의 개인정보를 소중히 여기며, 「개인정보 보호법」을 준수합니다.

제1조 (수집하는 개인정보 항목)
서비스는 회원가입 및 서비스 제공을 위해 다음 정보를 수집합니다.
· 필수: 이름, 이메일 주소
· 자동 수집: 서비스 이용 기록, 접속 로그

제2조 (개인정보 수집·이용 목적)
① 회원 식별 및 본인 확인
② 서비스 제공 (기사 작성, 댓글, 공감 기능 이용)
③ 부정 이용 방지 및 서비스 개선
④ 공지사항 전달

제3조 (개인정보 보유 및 이용 기간)
회원 탈퇴 시 또는 수집·이용 목적 달성 시 즉시 파기합니다. 단, 관련 법령에 따라 보존이 필요한 경우 해당 기간 동안 보관합니다.

제4조 (개인정보 제3자 제공)
서비스는 이용자의 개인정보를 원칙적으로 외부에 제공하지 않습니다. 다만 법령에 의거하거나 이용자의 동의가 있는 경우에는 예외로 합니다.

제5조 (개인정보 처리 위탁)
서비스는 원활한 운영을 위해 다음과 같이 개인정보 처리를 위탁합니다.
· 수탁업체: Supabase Inc. (데이터베이스 및 인증 서비스)
· 위탁 업무: 회원 인증, 데이터 저장

제6조 (이용자의 권리)
이용자는 언제든지 자신의 개인정보 조회·수정·삭제를 요청할 수 있으며, 관리자에게 문의하시기 바랍니다.

제7조 (개인정보 보호책임자)
· 소속: 표선고등학교 학생 언론사 '오리너구리'
· 문의: 서비스 내 건의함을 통해 접수

시행일: 2026년 5월 1일`,
  },
};

function TermsViewModal({ type, onClose, dark }) {
  const SC = useContext(SCContext);
  const t = TERMS_TEXT[type];
  if (!t) return null;
  const bg = dark ? "bg-gray-900 border-gray-700 text-gray-100" : "bg-white border-gray-200 text-gray-900";
  const sub = dark ? "text-gray-400" : "text-gray-500";
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70" onClick={onClose}>
      <div className={"rounded-2xl border shadow-2xl w-full max-w-lg flex flex-col " + bg} style={{maxHeight:"80vh"}} onClick={e=>e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b" style={{borderColor:dark?"#374151":"#e5e7eb"}}>
          <h3 className="font-bold text-base">{t.title}</h3>
          <button onClick={onClose} className={"p-1 rounded-full " + (dark?"hover:bg-gray-800":"hover:bg-gray-100")}><X size={18}/></button>
        </div>
        <div className="overflow-y-auto px-5 py-4 flex-1">
          <pre className={"text-xs leading-relaxed whitespace-pre-wrap font-sans " + sub}>{t.content}</pre>
        </div>
        <div className="px-5 py-3 border-t" style={{borderColor:dark?"#374151":"#e5e7eb"}}>
          <button onClick={onClose} style={{backgroundColor:SC}} className="w-full py-2 text-white rounded-lg text-sm font-medium hover:opacity-90">확인</button>
        </div>
      </div>
    </div>
  );
}

function SearchDropdown({ results, query, onSelect, onViewAll, dark }) {
  if (!query.trim() || results.length === 0) return null;

  const hl = (text, q) => {
    if (!text || !q) return text;
    const i = text.toLowerCase().indexOf(q.toLowerCase());
    if (i === -1) return text;
    return (
      <span>
        {text.slice(0, i)}
        <mark className="bg-yellow-200 text-yellow-900 rounded-sm px-0.5 not-italic">{text.slice(i, i + q.length)}</mark>
        {text.slice(i + q.length)}
      </span>
    );
  };

  const exerpt = (text, q) => {
    if (!text) return "";
    const i = text.toLowerCase().indexOf(q.toLowerCase());
    if (i === -1) return text.slice(0, 60) + (text.length > 60 ? "…" : "");
    const s = Math.max(0, i - 20);
    const e = Math.min(text.length, i + q.length + 40);
    return (s > 0 ? "…" : "") + text.slice(s, e) + (e < text.length ? "…" : "");
  };

  const bg  = dark ? "bg-gray-900 border-gray-700" : "bg-white border-gray-200";
  const itm = dark ? "hover:bg-gray-800" : "hover:bg-gray-50";
  const sub = dark ? "text-gray-400" : "text-gray-500";

  const catColor = { 긴급:"bg-red-600", 학교:"bg-sky-600", 정치:"bg-indigo-600", 사회:"bg-orange-600", 경제:"bg-blue-600", 문화:"bg-pink-500", 기술:"bg-emerald-600" };

  return (
    <div className={"absolute top-full left-0 right-0 z-50 border-b shadow-xl " + bg}>
      <div className="max-w-6xl mx-auto px-4 py-2">
        <p className={"text-xs mb-2 " + sub}><span className="font-semibold text-green-600">{results.length}건</span> 검색됨</p>
        <div className="divide-y" style={{borderColor: dark?"#374151":"#f3f4f6"}}>
          {results.slice(0, 5).map(a => (
            <button key={a.id} onClick={()=>onSelect(a)}
              className={"w-full text-left px-2 py-2.5 flex items-start gap-3 rounded-lg transition-colors " + itm}>
              <span className={"text-xs text-white px-1.5 py-0.5 rounded-full flex-shrink-0 mt-0.5 " + (catColor[a.category]||"bg-gray-500")}>{a.category}</span>
              <div className="flex-1 min-w-0">
                <p className={"text-sm font-medium leading-snug line-clamp-1 " + (dark?"text-gray-100":"text-gray-800")}>{hl(a.title, query)}</p>
                <p className={"text-xs mt-0.5 line-clamp-1 " + sub}>{hl(exerpt(a.body||a.summary||"", query), query)}</p>
              </div>
              <span className={"text-xs flex-shrink-0 " + sub}>{a.date}</span>
            </button>
          ))}
        </div>
        {results.length > 5 && (
          <button onClick={onViewAll}
            className={"w-full text-center text-xs py-2 mt-1 font-medium " + (dark?"text-green-400 hover:text-green-300":"text-green-600 hover:text-green-700")}>
            전체 결과 {results.length}건 보기 →
          </button>
        )}
      </div>
    </div>
  );
}

function ShareModal({ article, onClose, dark }) {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/article/${article.id}`;

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(url); } catch { }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const shareKakao = () => {
    if (navigator.share) {
      navigator.share({ title: article.title, text: article.summary || article.body?.slice(0,80) || '', url });
    } else {
      copyLink();
      alert('링크가 복사됐습니다. 카카오톡에서 붙여넣기 해주세요.');
    }
  };

  const shareGmail = () => {
    const su = encodeURIComponent(`[오리너구리] ${article.title}`);
    const body = encodeURIComponent(`${article.title}\n\n${article.summary||article.body?.slice(0,100)||''}\n\n기사 읽기: ${url}`);
    window.open(`https://mail.google.com/mail/?view=cm&su=${su}&body=${body}`, '_blank');
  };

  const shareEmail = () => {
    const su = encodeURIComponent(`[오리너구리] ${article.title}`);
    const body = encodeURIComponent(`${article.title}\n\n${article.summary||article.body?.slice(0,100)||''}\n\n기사 읽기: ${url}`);
    window.location.href = `mailto:?subject=${su}&body=${body}`;
  };

  const shareTwitter = () => {
    const text = encodeURIComponent(`[오리너구리] ${article.title}`);
    window.open(`https://twitter.com/intent/tweet?text=${text}&url=${encodeURIComponent(url)}`, '_blank');
  };

  const shareFacebook = () => {
    window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`, '_blank');
  };

  const overlay = dark ? "bg-gray-900 border-gray-700" : "bg-white border-gray-200";
  const btnHover = dark ? "hover:bg-gray-800" : "hover:bg-gray-50";
  const labelCls = dark ? "text-gray-300" : "text-gray-600";
  const urlBarCls = dark ? "bg-gray-800 text-gray-400" : "bg-gray-100 text-gray-500";

  const Btn = ({ onClick, bg, icon, label }) => (
    <button onClick={onClick} className={`flex flex-col items-center gap-2 p-3 rounded-xl transition-colors ${btnHover}`}>
      <div className={`w-12 h-12 rounded-full flex items-center justify-center ${bg}`}>{icon}</div>
      <span className={`text-xs font-medium ${labelCls}`}>{label}</span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{backgroundColor:'rgba(0,0,0,0.55)'}} onClick={onClose}>
      <div className={`rounded-2xl border p-6 w-full max-w-sm shadow-2xl ${overlay}`}
        onClick={e=>e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h3 className={`font-bold text-base ${dark?"text-gray-100":"text-gray-800"}`}>기사 공유하기</h3>
          <button onClick={onClose} className={`p-1 rounded-full ${btnHover}`}><X size={18}/></button>
        </div>
        <p className={`text-xs mb-4 line-clamp-2 ${dark?"text-gray-400":"text-gray-500"}`}>{article.title}</p>
        <div className="grid grid-cols-3 gap-2 mb-4">
          <Btn onClick={copyLink}
            bg={copied ? "bg-green-500" : "bg-gray-200"}
            icon={copied ? <CheckCircle size={22} className="text-white"/> : <Link size={22} className="text-gray-600"/>}
            label={copied ? "복사됨!" : "링크 복사"}/>
          <Btn onClick={shareKakao}
            bg="bg-yellow-400"
            icon={<span className="text-xl font-black text-yellow-900">K</span>}
            label="카카오톡"/>
          <Btn onClick={shareGmail}
            bg="bg-red-500"
            icon={<Mail size={22} className="text-white"/>}
            label="Gmail"/>
          <Btn onClick={shareEmail}
            bg="bg-blue-500"
            icon={<Send size={22} className="text-white"/>}
            label="이메일"/>
          <Btn onClick={shareTwitter}
            bg="bg-black"
            icon={<span className="text-white font-black text-lg">𝕏</span>}
            label="X(트위터)"/>
          <Btn onClick={shareFacebook}
            bg="bg-blue-600"
            icon={<Facebook size={22} className="text-white"/>}
            label="페이스북"/>
        </div>
        <div className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${urlBarCls}`}>
          <span className="flex-1 truncate">{url}</span>
          <button onClick={copyLink} className="flex-shrink-0 hover:opacity-70"><Copy size={13}/></button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [dark,setDark]               = useState(()=>{ try{ const d=localStorage.getItem(DARK_KEY); return d?JSON.parse(d):false; }catch{ return false; } });
  const SC = "#1a6b3c";                    // 강조색: 헤더와 동일한 짙은 녹색으로 통일 (흰 글자 올라가는 채워진 버튼·탭·아바타)
  const accentText = dark ? SC_DARK : SC;  // 텍스트·아이콘·테두리·인디케이터용: 다크 배경 가독성 위해 밝은 녹색 유지
  const [activeCategory,setActiveCat]= useState("전체");
  const [activeType,setActiveType]   = useState("전체");
  const [selected,setSelected]       = useState(null);
  const listScrollRef                = useRef(0);    // 목록에서의 스크롤 위치 보관
  const prevSelectedRef              = useRef(null); // 직전 selected (열기/복귀 판별)
  const [page,setPage]               = useState("home");
  const [search,setSearch]           = useState("");
  const [searchOpen,setSearchOpen]   = useState(false);
  const [recentSearches,setRecentSearches] = useState(()=>{ try{ return JSON.parse(localStorage.getItem("cv_recent_q")||"[]"); }catch{ return []; } });
  const [showDrop,setShowDrop]             = useState(false);
  const searchRef                          = useRef(null);
  const [email,setEmail]             = useState("");
  const [subscribed,setSubscribed]   = useState(false);
  const [subscribeErr,setSubscribeErr] = useState("");
  const [articles,setArticles]       = useState([]);
  const [articlesLoading,setArticlesLoading] = useState(true);
  const [visibleCount,setVisibleCount] = useState(20);
  const [bookmarks,setBookmarks]     = useState([]);
  const [bookmarkedArticles,setBookmarkedArticles] = useState([]);
  const [form,setForm]               = useState({title:"",category:"경제",type:"기사",summary:"",body:"",image:"",imageSource:"",email:""});
  const bodyRef                      = useRef(null);
  const [bodyTab,setBodyTab]         = useState("write");   // 본문 작성 | 미리보기
  const applyFormat = (type) => {
    const ta = bodyRef.current;
    if(!ta) return;
    const start = ta.selectionStart, end = ta.selectionEnd;
    const body = form.body;
    const before = body.slice(0,start), sel = body.slice(start,end), after = body.slice(end);
    let newBody, newStart, newEnd;
    if(type==="bold"){
      const inner = sel || "굵게";
      newBody = before + "**" + inner + "**" + after;
      newStart = start + 2; newEnd = newStart + inner.length;
    } else if(type==="italic"){
      const inner = sel || "기울임";
      newBody = before + "_" + inner + "_" + after;
      newStart = start + 1; newEnd = newStart + inner.length;
    } else if(type.startsWith("size:")){
      const size = type.slice(5);
      // 이미 크기 태그로 감싼 선택 영역이면 태그를 벗겨 새 크기로 교체(중첩 방지)
      const inner = (sel || "텍스트").replace(/^\{(작게|크게|아주크게)\}([\s\S]*)\{\/\1\}$/, "$2");
      const open = `{${size}}`;
      newBody = before + open + inner + `{/${size}}` + after;
      newStart = start + open.length; newEnd = newStart + inner.length;
    } else {
      const baseSel = sel || "항목";
      const listed = baseSel.split("\n").map(l => /^- /.test(l) ? l : "- " + l).join("\n");
      const needsNL = start > 0 && body[start-1] !== "\n";
      const prefix = needsNL ? "\n" : "";
      newBody = before + prefix + listed + after;
      newStart = start + prefix.length; newEnd = newStart + listed.length;
    }
    setForm(f=>({...f, body:newBody}));
    setTimeout(()=>{ ta.focus(); ta.setSelectionRange(newStart, newEnd); }, 0);
  };
  const [editId,setEditId]           = useState(null);
  const [confirmDel,setConfirmDel]   = useState(null);
  const [delPw,setDelPw]             = useState('');     // 삭제 재인증(비밀번호)
  const [delBusy,setDelBusy]         = useState(false);
  const [user,setUser]               = useState(null);
  const like                         = useArticleLike(selected?.id, user);
  const [menuOpen,setMenuOpen]       = useState(false);   // 모바일 ≡ 메뉴
  const [showLogin,setShowLogin]     = useState(false);
  const [loginForm,setLoginForm]     = useState({id:"",pw:"",code:""});
  const [mfaStep,setMfaStep]         = useState(false);   // 직원 2단계 인증(이메일 OTP) 코드 입력 단계
  const [loginError,setLoginError]   = useState("");
  const [adminTab,setAdminTab]       = useState("pending");
  const [loginTab,setLoginTab]       = useState("member");
  const [memberForm,setMemberForm]   = useState({email:"",pw:""});
  const [showSignup,setShowSignup]   = useState(false);
  const [signupForm,setSignupForm]   = useState({name:"",email:"",pw:"",pwConfirm:""});
  const [signupErr,setSignupErr]     = useState("");
  const [signupDone,setSignupDone]   = useState(false);
  const [termsView,setTermsView]         = useState("");         // "service"|"privacy"|""
  const [showTermsAgree,setShowTermsAgree] = useState(false);   // Google 신규 가입 약관 동의
  const [showWithdraw,setShowWithdraw]     = useState(false);   // 탈퇴 확인 모달
  const [pendingAuthUser,setPendingAuthUser] = useState(null);  // Google 인증 대기 유저
  const [termsCheck,setTermsCheck]       = useState({service:false,privacy:false});
  const [submitting,setSubmitting] = useState(false);
  // 인증 버튼(로그인/회원가입) 중복 클릭 방지. ref 는 동기적이라 응답 전 연타도 즉시 차단하고,
  // authBusy 상태로 버튼을 비활성화해 "반응이 없어 다시 누르는" 현상을 없앤다.
  const authBusyRef = useRef(false);
  const [authBusy,setAuthBusy] = useState(false);
  const [submitErr,setSubmitErr]   = useState("");
  const [uploading,setUploading]   = useState(false);
  const [showShare,setShowShare]   = useState(false);
  const [members,setMembers]         = useState([]);
  const [subscribers,setSubscribers] = useState([]);
  const [myArticles,setMyArticles]   = useState([]);
  const [mypageTab,setMypageTab]     = useState("written");

  useEffect(()=>{
    (async()=>{
      try{
        // 공개 클라이언트로 조회 → 로그인 여부/만료 토큰과 무관하게 항상 기사가 로드됨
        const { data, error } = await supabasePublic.from('articles').select('*').order('created_at',{ascending:false});
        if(error) throw error;
        setArticles(data || []);
      }catch{ setArticles([]); }
      setArticlesLoading(false);
      try{
        const saved=localStorage.getItem("cv_user");
        if(saved){
          const u=JSON.parse(saved);
          // 스태프 쿠키(12시간)는 만료되면 API가 401을 주지만, 만료를 미리 알아 UI를 깨끗이 정리.
          if(u.exp && Date.now() > u.exp){
            localStorage.removeItem("cv_user");
          } else {
            setUser(u);
            loadStaffArticles(u);
            loadBookmarks(u.id, false);
          }
        }
      }catch{}
    })();
    // Supabase v2 권장 패턴: INITIAL_SESSION으로 초기 세션 처리 (getSession 중복 호출 race condition 방지)
    const { data:{ subscription } } = supabase.auth.onAuthStateChange(async(event,session)=>{
      if((event==="INITIAL_SESSION"||event==="SIGNED_IN")&&session?.user){
        if(!localStorage.getItem("cv_user")) await loadMemberProfile(session.user);
      } else if(event==="SIGNED_OUT"){
        setUser(null);
      }
    });
    return ()=> subscription.unsubscribe();
  },[]);


  // path/hash → article 매핑 (초기 진입 + 뒤로가기/앞으로가기)
  useEffect(()=>{
    if(!articles.length) return;
    const openFromUrl = () => {
      const path=window.location.pathname;
      const m=path.match(/^\/article\/(\d+)/);
      let id=null;
      if(m){ id=parseInt(m[1]); }
      else{
        const hash=window.location.hash;
        if(hash.startsWith('#article-')) id=parseInt(hash.replace('#article-',''));
      }
      if(id){
        const article=articles.find(a=>a.id===id&&a.status==='published');
        setSelected(article || null);
      } else {
        setSelected(null);
      }
    };
    openFromUrl();
    window.addEventListener('popstate', openFromUrl);
    return ()=> window.removeEventListener('popstate', openFromUrl);
  },[articles]);

  // 기사 열 때는 상단부터, 목록으로 돌아오면 이전 스크롤 위치 복원
  useEffect(()=>{
    const prev = prevSelectedRef.current;
    if(selected && (!prev || prev.id!==selected.id)){
      window.scrollTo(0,0);
    } else if(!selected && prev){
      const y = listScrollRef.current;
      requestAnimationFrame(()=>window.scrollTo(0,y));
    }
    prevSelectedRef.current = selected;
  },[selected]);

  const toggleDark=()=>setDark(d=>{ const n=!d; try{ localStorage.setItem(DARK_KEY,JSON.stringify(n)); }catch{} return n; });

  const loadMemberProfile = async (authUser, termsAccepted=false) => {
    const { data:profile } = await supabase.from('profiles').select('*').eq('id',authUser.id).single();
    const isEmailProvider = authUser.app_metadata?.provider === 'email';
    const name = authUser.user_metadata?.full_name||authUser.user_metadata?.name||authUser.email?.split('@')[0]||'회원';
    const now  = new Date().toISOString();
    if(!profile){
      if(!termsAccepted && !isEmailProvider){
        // 약관 동의 전에 프로필 먼저 생성 → 관리자 탭에서 즉시 노출됨
        await supabase.from('profiles').upsert({id:authUser.id,display_name:name,role:'pending',email:authUser.email,terms_agreed:false,privacy_agreed:false},{onConflict:'id',ignoreDuplicates:true});
        setPendingAuthUser(authUser);
        setShowTermsAgree(true);
        setShowLogin(false);
        return;
      }
      await supabase.from('profiles').upsert({id:authUser.id,display_name:name,role:'pending',email:authUser.email,terms_agreed:true,privacy_agreed:true,terms_agreed_at:now},{onConflict:'id',ignoreDuplicates:true});
      setUser({id:authUser.id,name,role:'pending',email:authUser.email,isMember:true});
    } else {
      if(!profile.terms_agreed && !isEmailProvider){
        if(!termsAccepted){
          // 이전에 약관 미동의 상태로 프로필만 생성된 경우 → 재로그인 시 약관 재표시
          setPendingAuthUser(authUser);
          setShowTermsAgree(true);
          setShowLogin(false);
          return;
        }
        await supabase.from('profiles').update({terms_agreed:true,privacy_agreed:true,terms_agreed_at:now}).eq('id',authUser.id);
      }
      setUser({id:authUser.id,name:profile.display_name,role:profile.role,email:profile.email||authUser.email,isMember:true});
    }
    loadBookmarks(authUser.id, true);
  };

  const handleLogin=async()=>{
    if(authBusyRef.current) return;       // 전송 중 재클릭/엔터 차단(중복 로그인·중복 OTP 메일 방지)
    authBusyRef.current=true; setAuthBusy(true);
    setLoginError("");
    try{
      const res=await fetch("/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:loginForm.id,password:loginForm.pw,code:loginForm.code||undefined})});
      const data=await res.json().catch(()=>({}));
      // 2단계 인증 필요: 비밀번호는 맞고 이메일로 받은 코드가 더 필요한 단계 → 코드 입력칸 표시.
      if(res.status===401&&data.mfaRequired){
        setMfaStep(true);
        // 코드 불일치/만료면 그 메시지, 첫 요구(메일 발송)면 안내 문구.
        setLoginError(data.error||(data.mfaSent?"등록된 이메일로 인증 코드를 보냈습니다. 메일함을 확인하세요.":""));
        return;
      }
      if(!res.ok){ setLoginError("아이디 또는 비밀번호가 올바르지 않습니다."); return; }
      setUser(data);
      localStorage.setItem("cv_user",JSON.stringify(data));
      loadStaffArticles(data);
      loadBookmarks(data.id, false);
      setShowLogin(false); setLoginForm({id:"",pw:"",code:""}); setMfaStep(false);
    }catch{ setLoginError("로그인 중 오류가 발생했습니다."); }
    finally{ authBusyRef.current=false; setAuthBusy(false); }
  };

  const handleMemberLogin=async()=>{
    if(authBusyRef.current) return;       // 전송 중 재클릭/엔터 차단
    authBusyRef.current=true; setAuthBusy(true);
    setLoginError("");
    try{
      const {data,error}=await supabase.auth.signInWithPassword({email:memberForm.email,password:memberForm.pw});
      if(error){
        if(error.message?.toLowerCase().includes('not confirmed')){
          setLoginError("이메일 인증이 필요합니다. 가입 시 받은 이메일의 인증 링크를 클릭해주세요.");
        } else {
          setLoginError("이메일 또는 비밀번호가 올바르지 않습니다.");
        }
        return;
      }
      await loadMemberProfile(data.user);
      setShowLogin(false); setMemberForm({email:"",pw:""});
    }finally{ authBusyRef.current=false; setAuthBusy(false); }
  };

  const handleGoogleLogin=async()=>{
    if(authBusyRef.current) return;       // 리다이렉트 직전 연타로 중복 OAuth 트리거 방지
    authBusyRef.current=true; setAuthBusy(true);
    try{
      await supabase.auth.signInWithOAuth({provider:'google',options:{redirectTo:window.location.origin}});
    }catch{ authBusyRef.current=false; setAuthBusy(false); }
    // 성공 시 페이지가 OAuth로 리다이렉트되므로 busy 를 풀지 않는다(중복 클릭 완전 차단).
  };

  const handleSignup=async()=>{
    setSignupErr("");
    if(!signupForm.name.trim()){ setSignupErr("이름을 입력해주세요."); return; }
    if(!signupForm.email||!signupForm.pw){ setSignupErr("이메일과 비밀번호를 입력해주세요."); return; }
    if(signupForm.pw!==signupForm.pwConfirm){ setSignupErr("비밀번호가 일치하지 않습니다."); return; }
    if(!termsCheck.service){ setSignupErr("서비스 이용약관에 동의해주세요."); return; }
    if(!termsCheck.privacy){ setSignupErr("개인정보 처리방침에 동의해주세요."); return; }
    if(authBusyRef.current) return;       // 검증 통과 후 전송 단계에서만 잠금(검증 실패는 즉시 안내)
    authBusyRef.current=true; setAuthBusy(true);
    try{
      // 이름을 auth user_metadata로 전달 → 이메일 인증 후 첫 로그인 시 프로필이 이 이름으로 생성됨.
      const {data,error}=await supabase.auth.signUp({email:signupForm.email,password:signupForm.pw,options:{data:{full_name:signupForm.name}}});
      if(error){ setSignupErr(error.message); return; }
      const now = new Date().toISOString();
      if(data.user){
        // 이메일 인증 대기 중엔 세션이 없어 RLS로 INSERT가 막힘(정상). 세션이 있으면 즉시 생성, 없으면 첫 로그인 시 생성 → best-effort.
        await supabase.from('profiles').upsert({id:data.user.id,display_name:signupForm.name,role:'pending',email:signupForm.email,terms_agreed:true,privacy_agreed:true,terms_agreed_at:now},{onConflict:'id',ignoreDuplicates:true});
      }
      setSignupDone(true);
    }finally{ authBusyRef.current=false; setAuthBusy(false); }
  };


  // 스태프 서버 API 인증은 HttpOnly 쿠키(cv_staff)로 자동 전송 → 추가 헤더 불필요.
  // (헬퍼는 기존 호출부 호환을 위해 빈 객체를 반환)
  const staffAuthHeaders=()=> ({});

  // 기사 변경 API 인증 헤더: 스태프는 HttpOnly 쿠키(자동 전송), 회원은 Supabase 세션 JWT 헤더.
  // articles 직접 쓰기는 RLS로 차단되므로 생성/수정/승인/삭제/헤드라인은 /api/articles 경유.
  const articleAuthHeaders=async()=>{
    if(user && !user.isMember) return {};   // 스태프: 쿠키 자동 전송
    try{ const { data } = await supabase.auth.getSession(); const t=data?.session?.access_token; if(t) return { Authorization:`Bearer ${t}` }; }catch{}
    return {};
  };
  const articleApi=async(payload)=>{
    const res=await fetch('/api/articles',{ method:'POST', headers:{ 'Content-Type':'application/json', ...(await articleAuthHeaders()) }, body:JSON.stringify(payload) });
    let json={}; try{ json=await res.json(); }catch{}
    if(!res.ok) throw new Error(json.error || `요청 실패 (HTTP ${res.status})`);
    return json;
  };

  // 회원 실명·이메일은 PII라 anon 직접 조회를 RLS로 차단 → 관리자 열람·승인은 service_role 서버 API 경유.
  const loadMembers=async()=>{
    try{
      const res=await fetch('/api/admin/members',{ headers: staffAuthHeaders() });
      if(res.status===401){ handleStaffSessionExpired(); return; }  // 빈 목록 오인 방지 → 재로그인 유도
      if(!res.ok){ setMembers([]); return; }
      const { members:list }=await res.json();
      setMembers(list||[]);
    }catch{ setMembers([]); }
  };

  const updateMemberRole=async(id,role)=>{
    try{
      const res=await fetch('/api/admin/members',{
        method:'POST',
        headers:{ 'Content-Type':'application/json', ...staffAuthHeaders() },
        body: JSON.stringify({ id, role }),
      });
      if(res.ok){ setMembers(prev=>prev.map(m=>m.id===id?{...m,role}:m)); return true; }
      alert('회원 상태 변경에 실패했습니다. 로그아웃 후 다시 로그인해 주세요.');
    }catch{ alert('회원 상태 변경 중 오류가 발생했습니다.'); }
    return false;
  };

  const approveMember=(id,role)=>updateMemberRole(id,role);
  const rejectMember=(id)=>updateMemberRole(id,'rejected');
  const loadSubscribers=async()=>{
    try{
      const res=await fetch('/api/admin/subscribers',{ headers: staffAuthHeaders() });
      if(res.status===401){ handleStaffSessionExpired(); return; }  // 빈 목록 오인 방지 → 재로그인 유도
      if(!res.ok){ setSubscribers([]); return; }
      const { subscribers:list }=await res.json();
      setSubscribers(list||[]);
    }catch{ setSubscribers([]); }
  };
  const deleteSubscriber=async(id)=>{
    try{
      const res=await fetch(`/api/admin/subscribers?id=${encodeURIComponent(id)}`,{ method:'DELETE', headers: staffAuthHeaders() });
      if(res.ok){ setSubscribers(prev=>prev.filter(s=>s.id!==id)); }
      else { alert('삭제에 실패했습니다. 로그아웃 후 다시 로그인해 주세요.'); }
    }catch{ alert('삭제 중 오류가 발생했습니다.'); }
  };
  const copySubscriberEmails=async()=>{
    const ok=subscribers.filter(s=>s.confirmed);const text=ok.map(s=>s.email).join(', ');
    try{ await navigator.clipboard.writeText(text); alert(`구독자 이메일 ${ok.length}개를 클립보드에 복사했습니다.`); }
    catch{ alert('복사에 실패했습니다.'); }
  };
  const exportSubscribersCsv=()=>{
    const rows=[['email','subscribed_at'], ...subscribers.filter(s=>s.confirmed).map(s=>[s.email, s.created_at||''])];
    const csv=rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
    const blob=new Blob(['﻿'+csv],{type:'text/csv;charset=utf-8;'});  // BOM: 엑셀 한글 깨짐 방지
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url; a.download=`subscribers_${today()}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  // 스태프(세션 없는 anon)는 RLS상 게재글만 보이므로, 대기/반려 포함 전체 목록을
  // 서버(service_role)에서 받아 articles 상태에 반영한다. (관리자 검토 화면용)
  const loadStaffArticles=async(u)=>{
    if(!u || u.isMember) return;  // 스태프 전용. 인증은 HttpOnly 쿠키 자동 전송.
    try{
      const res=await fetch('/api/admin/articles');
      // 쿠키 만료/무효 → 401. 대기·반려 기사를 조용히 숨기지 말고 재로그인 유도.
      if(res.status===401){ handleStaffSessionExpired(); return; }
      if(res.ok){ const j=await res.json(); if(Array.isArray(j.articles)&&j.articles.length) setArticles(j.articles); }
    }catch{}
  };

  // 이름(author) 대신 안정적인 author_id로 조회. 구(舊) 기사는 이름으로 폴백.
  const loadMyArticles=async(uid, name)=>{
    const id = uid != null ? String(uid) : null;
    // 스태프(anon)는 본인 초안이 RLS상 직접 조회 안 되므로, 서버에서 받아둔 전체 목록에서 필터.
    if(user && !user.isMember){
      setMyArticles(articles.filter(a=> (id&&String(a.author_id)===id) || (name&&a.author===name)));
      return;
    }
    // 필터 인젝션 방지: .or() 원시 문자열 보간 대신 .eq()(파라미터 바인딩) 쿼리를 합친다.
    const fetchBy=async(col,val)=>{
      const {data}=await supabase.from('articles').select('*').eq(col,val).order('created_at',{ascending:false});
      return data||[];
    };
    let rows=[];
    if(id)   rows=rows.concat(await fetchBy('author_id',id));
    if(name) rows=rows.concat(await fetchBy('author',name));
    const seen=new Set();
    const merged=rows.filter(a=>seen.has(a.id)?false:(seen.add(a.id),true))
      .sort((x,y)=>new Date(y.created_at||0)-new Date(x.created_at||0));
    setMyArticles(merged);
  };

  // user_id 포맷: 회원은 auth.uid, 직원은 'staff:' + login id
  const bookmarkKey = (uid, isMember) => isMember ? uid : `staff:${uid}`;

  const loadBookmarks=async(uid, isMember)=>{
    const key = bookmarkKey(uid, isMember);
    try{
      const {data}=await supabase.from('bookmarks').select('article_id, created_at, articles(*)').eq('user_id',key).order('created_at',{ascending:false});
      const ids=(data||[]).map(b=>b.article_id);
      const arts=(data||[]).map(b=>b.articles).filter(Boolean);
      setBookmarks(ids);
      setBookmarkedArticles(arts);
    }catch{}
  };

  const toggleBookmark=async(articleId, willActivate)=>{
    if(!user) return;
    const key = bookmarkKey(user.id, !!user.isMember);
    if(willActivate){
      setBookmarks(prev=>prev.includes(articleId)?prev:[...prev,articleId]);
      const a=articles.find(x=>x.id===articleId);
      if(a) setBookmarkedArticles(prev=>prev.some(x=>x.id===articleId)?prev:[a,...prev]);
      try{ await supabase.from('bookmarks').insert({user_id:key, article_id:articleId}); }catch{}
    } else {
      setBookmarks(prev=>prev.filter(id=>id!==articleId));
      setBookmarkedArticles(prev=>prev.filter(a=>a.id!==articleId));
      try{ await supabase.from('bookmarks').delete().eq('user_id',key).eq('article_id',articleId); }catch{}
    }
  };

  const handleWithdraw=async()=>{
    try{
      await supabase.rpc('delete_own_account');
    }catch{
      // 함수 실패 시 프로필만 삭제
      await supabase.from('profiles').delete().eq('id',user.id);
    }
    await supabase.auth.signOut();
    setUser(null); setPage("home"); setShowWithdraw(false);
  };

  const requestReApproval=async()=>{
    // role 자가 변경은 차단됨(권한 상승 방지) → 거절→대기 전환만 허용하는 SECURITY DEFINER RPC 경유.
    const { error }=await supabase.rpc('request_reapproval');
    if(error){ alert('재승인 요청에 실패했습니다. 잠시 후 다시 시도해주세요.'); return; }
    setUser(prev=>({...prev,role:'pending'}));
  };

  const handleLogout=async()=>{
    try{
      if(user?.isMember){
        try{ await supabase.from('profiles').update({last_logout_at:new Date().toISOString()}).eq('id',user.id); }catch{}
        await supabase.auth.signOut();
      } else {
        // 스태프: HttpOnly 쿠키는 JS로 못 지우므로 서버에 만료를 요청.
        try{ await fetch('/api/login',{ method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ action:'logout' }) }); }catch{}
        localStorage.removeItem("cv_user");
      }
    }catch{}
    setUser(null); setPage("home");
    setBookmarks([]); setBookmarkedArticles([]);
  };

  // 스태프 세션 만료 공통 처리: 만료된 쿠키로 관리자 API가 401을 주면, 빈 목록을 조용히
  // 보여주지 않고 세션을 정리한 뒤 재로그인을 유도한다. (구 세션이 대기 기사를 숨기던 문제 방지)
  // 관리자 ↔ 기자 메시지: 관리자(스태프)와 승인된 기자·칼럼니스트 회원만 사용.
  const msgKind = user?.role==="admin" ? "admin" : (user?.isMember && (user.role==="reporter"||user.role==="columnist")) ? "reporter" : null;
  const memberAuthHeaders=useCallback(async()=>{
    try{ const { data } = await supabase.auth.getSession(); const t=data?.session?.access_token; if(t) return { Authorization:`Bearer ${t}` }; }catch{}
    return {};
  },[]);
  const [unreadMsgs, refreshUnreadMsgs] = useUnreadMessages(msgKind, memberAuthHeaders);
  const openMypage=()=>{
    setPage("mypage"); loadMyArticles(user.id, user.name); loadBookmarks(user.id, !!user.isMember);
    if(msgKind==="reporter"&&unreadMsgs>0) setMypageTab("messages");
    else if(msgKind!=="reporter"&&mypageTab==="messages") setMypageTab("written");
  };

  const handleStaffSessionExpired=()=>{
    try{ fetch('/api/login',{ method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ action:'logout' }) }); }catch{}
    try{ localStorage.removeItem("cv_user"); }catch{}
    setUser(null);
    alert('로그인 세션이 만료되었습니다. 다시 로그인해주세요.');
    setShowLogin(true);
  };

  const MAX_BODY_CHARS = 50000;
  const submitArticle=async()=>{
    if(!form.title.trim()||!form.body.trim()||!user?.name) return;
    if(form.body.length > MAX_BODY_CHARS){ setSubmitErr(`본문은 ${MAX_BODY_CHARS.toLocaleString()}자 이내여야 합니다. (현재 ${form.body.length.toLocaleString()}자)`); return; }
    if(submitting) return;
    setSubmitting(true);
    setSubmitErr("");
    const eid=editId;
    const fields={
      title:form.title.trim(), category:form.category, type:form.type,
      body:form.body, image:form.image||"",
      // 사진 출처: 사진이 있을 때만 저장(사진 없으면 출처도 비움)
      image_source: form.image ? (form.imageSource?.trim()||"") : "",
      // 요약: 작성자가 직접 기재. 비우면 본문에서 자동 생성해 카드/미리보기 일관성 유지.
      summary: form.summary?.trim() || makeSummary(form.body),
      author_email: form.email?.trim()||"",
      status:"pending",
      author: user?.name,
      author_id: user?.id != null ? String(user.id) : null,
    };
    // 어디서 멈추든(토큰 갱신 포함) 20초 후 반드시 스피너 해제 + 원인 표시
    const timeoutGuard = new Promise((_, reject) => setTimeout(() => reject(new Error('TIMEOUT')), 20000));
    try {
      if(eid!==null){
        // 내용 수정 — 서버가 status/hero/author는 변경하지 않음(권한 상승 차단). 반환 행으로 동기화.
        const { article } = await Promise.race([ articleApi({ action:'update', id:eid, ...fields }), timeoutGuard ]);
        if(article){
          setArticles(prev=>prev.map(a=>a.id===eid?{...a,...article}:a));
          setSelected(prev=>prev?.id===eid?{...prev,...article}:prev);
        }
      } else {
        // 생성 — 서버가 status='pending'으로 강제.
        const { article } = await Promise.race([ articleApi({ action:'create', ...fields, date:today() }), timeoutGuard ]);
        if(article) setArticles(prev=>[article,...prev]);
      }
      setEditId(null);
      setForm({title:"",category:"경제",type:allowedTypes(user?.role)[0]||"기사",summary:"",body:"",image:"",imageSource:"",email:""});
      setPage(user?.role==="admin"?"admin":"home");
    } catch(e) {
      if(e?.message==='TIMEOUT'){
        setSubmitErr("요청 시간이 초과됐습니다(서버 응답 없음). 로그아웃 후 다시 로그인하거나 네트워크를 확인해 주세요.");
      } else {
        // 실제 오류 코드/메시지를 노출해 원인 파악을 돕는다.
        const detail = e?.message || e?.code || e?.error_description || (typeof e==='string'?e:'') || '알 수 없는 오류';
        setSubmitErr(`전송 실패: ${detail}`);
      }
    } finally {
      setSubmitting(false);
    }
  };
  const MAX_IMAGE_MB = 15;          // 원본 허용치 (업로드 전 자동 압축됨)
  const IMAGE_MAX_DIM = 1600;       // 압축 후 최대 가로/세로 px
  const IMAGE_QUALITY = 0.82;       // WebP 인코딩 품질
  // 업로드 전 리사이즈+재인코딩으로 용량을 크게 줄인다. (5MB 사진/스크린샷 → 보통 수백 KB)
  const encodeCanvasToWebp = (canvas) => new Promise((resolve, reject) =>
    canvas.toBlob((b)=> b ? resolve(b) : reject(new Error('encode failed')), 'image/webp', IMAGE_QUALITY)
  );
  const drawToScaledCanvas = (source, w, h) => {
    let width = w, height = h;
    if (width > IMAGE_MAX_DIM || height > IMAGE_MAX_DIM) {
      const scale = Math.min(IMAGE_MAX_DIM / width, IMAGE_MAX_DIM / height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, width, height);
    return canvas;
  };
  // 폴백: 구형 브라우저용 <img> 디코드 경로
  const compressViaImg = (file) => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      URL.revokeObjectURL(url);
      try { resolve(await encodeCanvasToWebp(drawToScaledCanvas(img, img.width, img.height))); }
      catch(e){ reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('load failed')); };
    img.src = url;
  });
  // 기본: createImageBitmap으로 네이티브 고속 디코드 — 대용량 PNG(붙여넣은 스크린샷)에서
  // <img>+canvas보다 훨씬 빠르고 메인 스레드를 멈추지 않는다.
  const compressImage = async (file) => {
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file);
        const canvas = drawToScaledCanvas(bitmap, bitmap.width, bitmap.height);
        bitmap.close?.();
        return await encodeCanvasToWebp(canvas);
      } catch { /* createImageBitmap 미지원/실패 시 폴백 */ }
    }
    return compressViaImg(file);
  };
  // 압축 → 서명 URL 발급 → 업로드. 성공 시 공개 URL, 실패 시 null(사용자에게 알림은 여기서 처리).
  const uploadImageFile = async (file) => {
    if (uploading) return null;
    if (!file.type.startsWith('image/')) { alert('이미지 파일만 업로드할 수 있습니다.'); return null; }
    if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
      alert(`이미지 크기는 ${MAX_IMAGE_MB}MB 이하만 업로드할 수 있습니다. (현재 ${(file.size/1024/1024).toFixed(1)}MB)`);
      return null;
    }
    setUploading(true);
    try {
      let blob = file;
      let ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
      try {
        const compressed = await compressImage(file);
        if (compressed && compressed.size < file.size) { blob = compressed; ext = 'webp'; }
      } catch { /* 압축 실패(미지원 형식 등) 시 원본 그대로 업로드 */ }
      // 버킷 직접 쓰기는 RLS로 차단됨 → 서버에서 서명 업로드 URL 발급(권한검증·작성자별 경로).
      let su;
      try {
        const res = await fetch('/api/upload-url', { method:'POST', headers:{ 'Content-Type':'application/json', ...(await articleAuthHeaders()) }, body: JSON.stringify({ ext }) });
        su = await res.json();
        if (!res.ok) throw new Error(su?.error || 'no-permit');
      } catch { alert('이미지 업로드 권한이 없거나 서버 오류가 발생했습니다.'); return null; }
      // 네트워크/세션 문제로 업로드가 멈추는 경우를 대비한 타임아웃(무한 로딩 방지)
      const { error } = await Promise.race([
        supabase.storage.from('article-images').uploadToSignedUrl(su.path, su.token, blob, { contentType: blob.type || file.type }),
        new Promise((resolve) => setTimeout(() => resolve({ error: { message: 'timeout' } }), 30000)),
      ]);
      if (error) { alert(error.message==='timeout' ? '이미지 업로드 시간이 초과됐습니다. 다시 시도해주세요.' : '이미지 업로드에 실패했습니다.'); return null; }
      return su.publicUrl;
    } finally {
      setUploading(false);
    }
  };
  // 대표(표지) 이미지
  const uploadImage = async (file) => {
    const url = await uploadImageFile(file);
    if (url) setForm(fm => ({ ...fm, image: url }));
  };
  // 본문 중간 사진: 업로드 후 커서 위치에 {사진:주소||} 한 줄을 넣고 커서를 '설명' 칸에 둔다.
  const insertBodyImage = async (file) => {
    const url = await uploadImageFile(file);
    if (!url) return;
    const ta = bodyRef.current;
    const tag = makeInlineImageTag(url);
    // 업로드 중에도 입력이 계속될 수 있으므로 화면의 최신 본문(ta.value)을 기준으로 삽입
    const body = ta ? ta.value : form.body;
    const pos = ta ? Math.min(ta.selectionEnd, body.length) : body.length;
    const before = body.slice(0, pos), after = body.slice(pos);
    const pre = before && !before.endsWith("\n") ? "\n" : "";
    const post = after.startsWith("\n") ? "" : "\n";
    const caret = before.length + pre.length + tag.length - 2;   // 첫 '|' 바로 뒤(설명 입력 위치)
    setForm(f => ({ ...f, body: before + pre + tag + post + after }));
    setBodyTab("write");
    setTimeout(() => { if (ta) { ta.focus(); ta.setSelectionRange(caret, caret); } }, 0);
  };
  const handleBodyImagePaste = (e) => {
    const file = [...(e.clipboardData?.items || [])].find(it => it.type?.startsWith('image/'))?.getAsFile();
    if (!file) return;                       // 텍스트 붙여넣기는 기본 동작
    e.preventDefault(); e.stopPropagation(); // 폼 전체의 대표 이미지 붙여넣기로 번지지 않게
    insertBodyImage(file);
  };
  const handleBodyImageDrop = (e) => {
    const file = [...(e.dataTransfer?.files || [])].find(f => f.type.startsWith('image/'));
    if (!file) return;
    e.preventDefault();
    insertBodyImage(file);
  };
  // 클립보드 붙여넣기(Ctrl+V)로 이미지 추가. 이미지가 없으면 기본 동작(텍스트 붙여넣기) 유지.
  const handleImagePaste = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const it of items) {
      if (it.type && it.type.startsWith('image/')) {
        const file = it.getAsFile();
        if (file) { e.preventDefault(); uploadImage(file); return; }
      }
    }
  };
  const startEdit=a=>{ setForm({title:a.title,category:a.category,type:a.type||"기사",summary:a.summary||"",body:a.body,image:a.image||"",imageSource:a.image_source||"",email:a.author_email||""}); setBodyTab("write"); setEditId(a.id); setSelected(null); setPage("write"); };
  const closeArticle=()=>{ setSelected(null); document.title="오리너구리 — 표선고등학교 학생 언론사"; if(window.location.pathname.startsWith('/article/')){ window.history.pushState({}, '', '/'); } window.location.hash=""; if(user?.role==="admin"&&selected.status!=="published") setPage("admin"); };
  const shareArticle=a=>{
    // 휴대폰 기본 공유창이 있으면 바로 띄우고, 없으면(대부분의 PC) 기존 공유 모달을 연다.
    if(navigator.share){ navigator.share({ title:a.title, text:a.summary||a.body?.slice(0,80)||'', url:`${window.location.origin}/article/${a.id}` }).catch(()=>{}); }
    else setShowShare(true);
  };
  const openArticle=async(article)=>{
    if(!article) return;
    if(!selected) listScrollRef.current = window.scrollY;   // 목록에서 열 때만 위치 저장
    const sessionKey=`cv_view_${article.id}`;
    const alreadyCounted=sessionStorage.getItem(sessionKey);
    const newViews=alreadyCounted?(article.views||0):(article.views||0)+1;
    const updated={...article,views:newViews};
    setSelected(updated);
    document.title = `${article.title} — 오리너구리`;
    // URL 갱신은 setArticles/await 보다 '먼저' 동기적으로 해야 한다. 그러지 않으면 아래
    // 조회수 setArticles 가 articles 를 바꿔 [articles] 라우팅 효과가 재실행되는데, 그때
    // window.location.pathname 이 아직 '이전' 기사 경로라 openFromUrl 이 이전 기사를 다시
    // selected 로 덮어써, 첫 클릭에 이전 기사가 보이고 다시 눌러야 해당 기사가 열리는 버그가 났다.
    const targetPath=`/article/${article.id}`;
    if(window.location.pathname!==targetPath){
      window.history.pushState({articleId:article.id}, '', targetPath);
    }
    if(!alreadyCounted){
      setArticles(prev=>prev.map(a=>a.id===article.id?{...a,views:newViews}:a));
      try{ sessionStorage.setItem(sessionKey,'1'); }catch{}
      try{ const { error } = await supabase.rpc('bump_article_views', { p_id: article.id }); if(error) await supabase.from('articles').update({views:newViews}).eq('id',article.id); }catch{}
    }
  };
  const doDelete=async()=>{
    if(!delPw){ alert('삭제하려면 비밀번호를 입력하세요.'); return; }
    setDelBusy(true);
    try{ await articleApi({ action:'delete', id:confirmDel, confirmPassword:delPw }); }
    catch(e){ setDelBusy(false); alert(`삭제 실패: ${e.message}`); return; }
    setArticles(prev=>prev.filter(a=>a.id!==confirmDel));
    setDelBusy(false); setDelPw(''); setConfirmDel(null); setSelected(null); setPage("home");
  };
  const updateStatus=async(id,status)=>{
    try{ await articleApi({ action:'setStatus', id, status }); }
    catch(e){ alert(`상태 변경 실패: ${e.message}`); return; }
    setArticles(prev=>prev.map(a=>a.id===id?{...a,status}:a));
  };
  const toggleHero=async(id,value)=>{
    try{ await articleApi({ action:'setHero', id, value }); }
    catch(e){ alert(`헤드라인 설정 실패: ${e.message}`); return; }
    setArticles(prev=>prev.map(a=>({...a,hero:value?a.id===id:(a.id===id?false:a.hero)})));
  };

  useEffect(()=>{ setVisibleCount(20); },[activeCategory,activeType,search]);

  // 관리자 메뉴 진입 시 구독자 목록 로드 (탭 배지 카운트 즉시 표시)
  useEffect(()=>{ if(page==="admin"&&user?.role==="admin") loadSubscribers(); },[page,user?.role]);  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(()=>{
    if(!showDrop) return;
    const handler = (e) => {
      if(e.target.closest && e.target.closest('[data-search-region]')) return;
      setShowDrop(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  },[showDrop]);

  const published=articles.filter(a=>a.status==="published");
  const hero=published.find(a=>a.hero);
  const urgent=published.filter(a=>a.category==="긴급");
  const filtered=published.filter(a=>{
    const mc=activeCategory==="전체"||a.category===activeCategory;
    const mt=activeType==="전체"||a.type===activeType;
    const q=search.toLowerCase();
    const ms=!search||[a.title,a.summary,a.body,a.author,a.category].some(f=>f?.toLowerCase().includes(q));
    return mc&&mt&&ms&&(!a.hero||!!search);
  });
  const searchResults=search.trim()?published.filter(a=>{ const q=search.toLowerCase(); return a.title.toLowerCase().includes(q)||a.body?.toLowerCase().includes(q)||a.summary?.toLowerCase().includes(q)||a.author?.toLowerCase().includes(q)||a.category?.toLowerCase().includes(q); }):[];
  const topViewed=[...published].sort((a,b)=>b.views-a.views).slice(0,5);
  const pendingCount=articles.filter(a=>a.status==="pending").length;
  const pendingMemberCount=members.filter(m=>m.role==="pending").length;

  const bg  =dark?"bg-gray-950 text-gray-100":"bg-gray-50 text-gray-900";
  const card=dark?"bg-gray-900 border-gray-800":"bg-white border-gray-200";
  const inp =dark?"bg-gray-800 border-gray-700 text-white placeholder-gray-500":"bg-white border-gray-300 placeholder-gray-400";

  const SNS=[
    {icon:<Instagram size={14}/>,label:"인스타그램",color:"text-pink-500",href:"https://www.instagram.com/pyoseon_ducky_/"},
  ];

  return (
    <SCContext.Provider value={SC}>
    <div className={`min-h-screen ${bg} transition-colors duration-300`}>

      {/* TOP BAR — 모바일에선 숨기고 헤더의 ≡ 메뉴로 대체 */}
      <div className={`w-full hidden md:flex justify-end items-center px-3 md:px-4 py-1.5 text-xs gap-2 md:gap-3 ${dark?"bg-gray-900 border-b border-gray-800 text-gray-400":"bg-gray-100 border-b border-gray-200 text-gray-900"}`}>
        <span className="hidden sm:inline">{dark?"🌙 다크 모드":"☀️ 라이트 모드"}</span>
        <button onClick={toggleDark} aria-label="다크 모드 전환" style={{position:"relative",width:40,height:20,borderRadius:999,background:dark?"#2563eb":"#d1d5db",transition:"background 0.3s",flexShrink:0,border:"none",cursor:"pointer",padding:0}}>
          <span style={{position:"absolute",top:2,left:2,width:16,height:16,borderRadius:"50%",background:"white",boxShadow:"0 1px 3px rgba(0,0,0,.3)",transition:"transform 0.3s",transform:dark?"translateX(20px)":"translateX(0)",display:"block"}}/>
        </button>
        {user?(
          <div className="flex items-center gap-1.5 md:gap-2 min-w-0">
            <span style={{color:accentText}} className="font-medium truncate max-w-[110px] sm:max-w-none">{roleLabel[user.role]} {user.name}</span>
            {user&&(
              <button onClick={()=>{openMypage();}} className="flex items-center gap-1 px-2 md:px-3 py-1 md:py-1.5 rounded-lg border border-green-700 text-green-700 hover:bg-green-700 hover:text-white transition-colors text-xs md:text-sm font-medium whitespace-nowrap">
                <span className="hidden sm:inline">마이페이지</span><span className="sm:hidden">MY</span>
                {msgKind==="reporter"&&unreadMsgs>0&&<span className="bg-red-500 text-white rounded-full px-1.5 py-0.5 text-[10px] md:text-xs" aria-label={`안 읽은 메시지 ${unreadMsgs}개`}>{unreadMsgs}</span>}
              </button>
            )}
            {user.role==="admin"&&(
              <button onClick={()=>{setPage("admin");loadMembers();}} className="flex items-center gap-1 px-2 md:px-3 py-1 md:py-1.5 rounded-lg border border-green-700 text-green-700 hover:bg-green-700 hover:text-white transition-colors text-xs md:text-sm font-medium whitespace-nowrap">
                <ShieldCheck size={13}/> <span className="hidden sm:inline">관리자 메뉴</span><span className="sm:hidden">관리</span>
                {(pendingCount+pendingMemberCount+unreadMsgs)>0&&<span className="bg-red-500 text-white rounded-full px-1.5 py-0.5 text-[10px] md:text-xs">{pendingCount+pendingMemberCount+unreadMsgs}</span>}
              </button>
            )}
            <AsyncButton onClick={handleLogout} aria-label="로그아웃" busyLabel={<><RefreshCw size={13} className="animate-spin"/><span className="hidden sm:inline">로그아웃 중...</span></>} className="flex items-center gap-1 px-2 md:px-3 py-1 md:py-1.5 rounded-lg border border-red-400 text-red-400 hover:bg-red-400 hover:text-white transition-colors text-xs md:text-sm font-medium whitespace-nowrap">
              <LogOut size={13}/> <span className="hidden sm:inline">로그아웃</span>
            </AsyncButton>
          </div>
        ):(
          <button onClick={()=>setShowLogin(true)} className="flex items-center gap-1 md:gap-1.5 px-2 md:px-3 py-1 md:py-1.5 rounded-lg border border-green-700 text-green-700 hover:bg-green-700 hover:text-white transition-colors text-xs md:text-sm font-medium whitespace-nowrap"><LogIn size={13}/> 로그인</button>
        )}
      </div>

      {/* HEADER */}
      <header style={{backgroundColor:HEADER_GREEN}} className="sticky top-0 z-40 shadow-md backdrop-blur supports-[backdrop-filter]:bg-opacity-95">
        <div className="relative max-w-6xl mx-auto px-3 md:px-6 py-2 md:py-3.5 flex items-center justify-between gap-2 md:gap-6">
          <div className="flex items-center gap-2 md:gap-3 min-w-0 flex-shrink-0">
            <button onClick={()=>{setPage("home");setSelected(null);setActiveCat("전체");setActiveType("전체");setSearch("");setSearchOpen(false);setMenuOpen(false);document.title="오리너구리 — 표선고등학교 학생 언론사";}} className="text-white font-bold text-lg md:text-[22px] tracking-tight truncate hover:opacity-90 transition-opacity">📰 오리너구리</button>
          </div>
          <nav className="hidden md:flex items-center gap-0.5 lg:gap-1 flex-1 justify-center flex-wrap">
            {CATEGORIES.map(c=>{
              const active = activeCategory===c&&page==="home"&&!selected;
              return (
                <button key={c} onClick={()=>{setActiveCat(c);setPage("home");setSelected(null);}}
                  className={`relative px-3 lg:px-4 py-2 rounded-md text-sm font-medium transition-all ${active?"text-white":"text-green-100 hover:bg-white/10 hover:text-white"}`}>
                  {c}
                  {active&&<span className="absolute left-2 right-2 lg:left-3 lg:right-3 -bottom-0.5 h-0.5 bg-white rounded-full"/>}
                </button>
              );
            })}
            {user&&canWrite(user.role)&&(
              <button onClick={()=>{setEditId(null);setForm({title:"",category:"경제",type:allowedTypes(user.role)[0],summary:"",body:"",image:"",imageSource:"",email:""});setPage("write");}}
                className="ml-2 px-3 lg:px-4 py-1.5 bg-white/15 hover:bg-white/25 text-white rounded-lg text-sm font-medium border border-white/30 transition-colors">✏️ 글 작성</button>
            )}
          </nav>
          <div className="flex items-center gap-1 md:gap-2 md:relative flex-shrink-0" data-search-region>
            {searchOpen && (
              // 모바일: 헤더 한 줄 전체를 덮는 검색창 / 데스크톱: 기존처럼 검색 아이콘 옆에 펼침
              <div className="max-md:absolute max-md:inset-0 max-md:z-10 max-md:px-3 flex items-center gap-2" style={{backgroundColor:HEADER_GREEN}}>
              <div className="flex items-center gap-1 bg-white rounded-lg overflow-hidden shadow-sm max-md:flex-1">
                <input ref={searchRef} autoFocus value={search}
                  onChange={e=>{ setSearch(e.target.value); setShowDrop(true); }}
                  onKeyDown={e=>{ if(e.key==="Escape"){ setSearch(""); setSearchOpen(false); setShowDrop(false); } if(e.key==="Enter"&&search.trim()){ setShowDrop(false); const q=search.trim(); setRecentSearches(prev=>{ const n=[q,...prev.filter(x=>x!==q)].slice(0,5); try{localStorage.setItem("cv_recent_q",JSON.stringify(n));}catch{}; return n; }); } }}
                  onFocus={()=>setShowDrop(true)}
                  placeholder="제목, 내용, 작성자 검색..."
                  className="px-3 py-2 md:py-1.5 text-sm text-gray-900 w-full md:w-64 lg:w-72 focus:outline-none bg-transparent"/>
                {search && <button onClick={()=>{ setSearch(""); setShowDrop(false); searchRef.current?.focus(); }} aria-label="검색어 지우기" className="px-2 py-2 text-gray-400 hover:text-gray-600"><X size={16}/></button>}
              </div>
              <button onClick={()=>{ setSearch(""); setShowDrop(false); setSearchOpen(false); }} className="md:hidden text-white text-sm font-medium px-1 min-h-[44px] flex-shrink-0">취소</button>
              </div>
            )}
            <button aria-label="검색" onClick={()=>{ if(searchOpen){ setSearch(""); setShowDrop(false); } setSearchOpen(s=>!s); setMenuOpen(false); }} className="text-white hover:text-green-200 flex-shrink-0 p-2.5 md:p-1 rounded-md hover:bg-white/10 transition-colors"><Search size={20}/></button>
            <button aria-label="메뉴" aria-expanded={menuOpen} onClick={()=>{ setMenuOpen(o=>!o); setSearchOpen(false); setShowDrop(false); }} className="md:hidden relative text-white flex-shrink-0 p-2.5 rounded-md hover:bg-white/10 transition-colors">
              {menuOpen?<X size={20}/>:<Menu size={20}/>}
              {!menuOpen&&user?.role==="admin"&&(pendingCount+pendingMemberCount)>0&&<span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-500"/>}
            </button>
          </div>
        </div>
        {/* 모바일 카테고리 탭(가로 스크롤) + 기사/칼럼 필터 */}
        <div className="md:hidden flex items-stretch border-t border-white/10">
          <div className="flex-1 min-w-0 flex overflow-x-auto no-scrollbar px-1">
            {CATEGORIES.map(c=>{
              const active = activeCategory===c&&page==="home"&&!selected;
              return (
                <button key={c} onClick={()=>{setActiveCat(c);setPage("home");setSelected(null);setMenuOpen(false);}}
                  className={`relative flex-shrink-0 px-3 min-h-[44px] text-sm font-medium ${active?"text-white":"text-green-100"}`}>
                  {c}
                  {active&&<span className="absolute left-2 right-2 bottom-1 h-0.5 bg-white rounded-full"/>}
                </button>
              );
            })}
          </div>
          <div className="flex-shrink-0 flex items-center gap-1 pl-2 pr-3 border-l border-white/15">
            {["기사","칼럼"].map(t=>{
              const active = activeType===t;
              return (
                <button key={t} onClick={()=>{setActiveType(active?"전체":t);setPage("home");setSelected(null);setMenuOpen(false);}} aria-pressed={active}
                  className={`px-2.5 min-h-[32px] rounded-full text-xs font-medium border transition-colors ${active?"bg-white border-white":"border-white/30 text-green-100"}`}
                  style={active?{color:HEADER_GREEN}:{}}>
                  {t}
                </button>
              );
            })}
          </div>
        </div>
        {/* 모바일 ≡ 메뉴 */}
        {menuOpen&&(
          <div className={`md:hidden absolute top-full left-0 right-0 z-50 border-b shadow-xl ${dark?"bg-gray-900 border-gray-700 text-gray-100":"bg-white border-gray-200 text-gray-900"}`}>
            <div className="px-3 py-2">
              {user&&<p className="px-3 pt-2 pb-1 text-xs font-medium truncate" style={{color:accentText}}>{roleLabel[user.role]} {user.name}</p>}
              {user&&canWrite(user.role)&&(
                <button onClick={()=>{setMenuOpen(false);setEditId(null);setForm({title:"",category:"경제",type:allowedTypes(user.role)[0],summary:"",body:"",image:"",imageSource:"",email:""});setPage("write");}}
                  className={`w-full flex items-center gap-3 px-3 min-h-[48px] rounded-lg text-sm font-medium ${dark?"active:bg-gray-800":"active:bg-gray-100"}`}><PenLine size={18}/> 글 작성</button>
              )}
              {user?(<>
                <button onClick={()=>{setMenuOpen(false);openMypage();}}
                  className={`w-full flex items-center gap-3 px-3 min-h-[48px] rounded-lg text-sm font-medium ${dark?"active:bg-gray-800":"active:bg-gray-100"}`}><Bookmark size={18}/> 마이페이지
                  {msgKind==="reporter"&&unreadMsgs>0&&<span className="ml-auto bg-red-500 text-white rounded-full px-2 py-0.5 text-xs">{unreadMsgs}</span>}</button>
                {user.role==="admin"&&(
                  <button onClick={()=>{setMenuOpen(false);setPage("admin");loadMembers();}}
                    className={`w-full flex items-center gap-3 px-3 min-h-[48px] rounded-lg text-sm font-medium ${dark?"active:bg-gray-800":"active:bg-gray-100"}`}>
                    <ShieldCheck size={18}/> 관리자 메뉴
                    {(pendingCount+pendingMemberCount+unreadMsgs)>0&&<span className="ml-auto bg-red-500 text-white rounded-full px-2 py-0.5 text-xs">{pendingCount+pendingMemberCount+unreadMsgs}</span>}
                  </button>
                )}
                <AsyncButton onClick={async()=>{ setMenuOpen(false); await handleLogout(); }} busyLabel={<><RefreshCw size={18} className="animate-spin"/> 로그아웃 중...</>}
                  className={`w-full flex items-center gap-3 px-3 min-h-[48px] rounded-lg text-sm font-medium text-red-500 ${dark?"active:bg-gray-800":"active:bg-gray-100"}`}><LogOut size={18}/> 로그아웃</AsyncButton>
              </>):(
                <button onClick={()=>{setMenuOpen(false);setShowLogin(true);}}
                  className={`w-full flex items-center gap-3 px-3 min-h-[48px] rounded-lg text-sm font-medium ${dark?"active:bg-gray-800":"active:bg-gray-100"}`}><LogIn size={18}/> 로그인 / 회원가입</button>
              )}
              <div className={`my-1 border-t ${dark?"border-gray-800":"border-gray-100"}`}/>
              <button onClick={toggleDark} role="switch" aria-checked={dark}
                className={`w-full flex items-center gap-3 px-3 min-h-[48px] rounded-lg text-sm font-medium ${dark?"active:bg-gray-800":"active:bg-gray-100"}`}>
                <span className="w-[18px] text-center">{dark?"🌙":"☀️"}</span> 다크 모드
                <span className="ml-auto relative inline-block w-11 h-6 rounded-full transition-colors" style={{background:dark?"#2563eb":"#d1d5db"}}>
                  <span className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform" style={{transform:dark?"translateX(20px)":"translateX(0)"}}/>
                </span>
              </button>
            </div>
          </div>
        )}
        {/* 검색 드롭다운 */}
        {searchOpen&&showDrop&&search.trim()&&(
          <div data-search-region>
            <SearchDropdown
              results={searchResults} query={search} dark={dark}
              onSelect={a=>{ openArticle(a); setShowDrop(false); setSearchOpen(false); setSearch(""); }}
              onViewAll={()=>{ setShowDrop(false); }}/>
          </div>
        )}
        {/* 최근 검색어 */}
        {searchOpen&&showDrop&&!search.trim()&&recentSearches.length>0&&(
          <div data-search-region className={"absolute top-full left-0 right-0 z-50 border-b shadow-lg " + (dark?"bg-gray-900 border-gray-700":"bg-white border-gray-200")}>
            <div className="max-w-6xl mx-auto px-4 py-3">
              <div className="flex items-center justify-between mb-2">
                <span className={"text-xs font-medium " + (dark?"text-gray-400":"text-gray-500")}>최근 검색어</span>
                <button onClick={()=>{ setRecentSearches([]); try{localStorage.removeItem("cv_recent_q");}catch{} }} className={"text-xs " + (dark?"text-gray-500 hover:text-gray-300":"text-gray-400 hover:text-gray-600")}>전체 삭제</button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recentSearches.map((q,i)=>(
                  <button key={i} onClick={()=>{ setSearch(q); setShowDrop(true); }}
                    className={"flex items-center gap-1 px-3 py-2 md:py-1 rounded-full text-sm md:text-xs border transition-colors " + (dark?"border-gray-700 text-gray-300 hover:border-green-500 hover:text-green-400":"border-gray-300 text-gray-600 hover:border-green-500 hover:text-green-600")}>
                    <Search size={10}/> {q}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </header>
      {menuOpen&&<div className="md:hidden fixed inset-0 z-30 bg-black/40" onClick={()=>setMenuOpen(false)}/>}

      {/* LOGIN MODAL */}
      {showLogin&&(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={()=>{setShowLogin(false);setShowSignup(false);setSignupDone(false);setSignupErr("");setLoginError("");setMfaStep(false);setLoginForm(f=>({...f,code:""}));}}>
          <div className={`rounded-2xl shadow-2xl p-6 w-84 max-w-sm w-full ${dark?"bg-gray-900 text-gray-100":"bg-white text-gray-900"}`} onClick={e=>e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4">
              <h2 className="font-bold text-lg">{showSignup?"회원가입":"로그인"}</h2>
              <button onClick={()=>{setShowLogin(false);setShowSignup(false);setSignupDone(false);setSignupErr("");setLoginError("");setMfaStep(false);setLoginForm(f=>({...f,code:""}));}}><X size={18}/></button>
            </div>

            {/* 탭 */}
            {!showSignup&&(
              <div className={`flex gap-1 mb-4 p-1 rounded-lg ${dark?"bg-gray-800":"bg-gray-100"}`}>
                {[{key:"member",label:"회원"},{key:"staff",label:"직원"}].map(t=>(
                  <button key={t.key} onClick={()=>{setLoginTab(t.key);setLoginError("");setMfaStep(false);setLoginForm(f=>({...f,code:""}));}}
                    className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-colors ${loginTab===t.key?(dark?"bg-gray-700 text-white":"bg-white shadow text-gray-900"):(dark?"text-gray-400":"text-gray-500")}`}>
                    {t.label}
                  </button>
                ))}
              </div>
            )}

            {/* 직원 로그인 */}
            {!showSignup&&loginTab==="staff"&&(
              <div className="space-y-3">
                <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${dark?"bg-amber-950/30 border-amber-800 text-amber-300":"bg-amber-50 border-amber-200 text-amber-700"}`}>
                  <ShieldCheck size={14} className="flex-shrink-0 mt-0.5"/>
                  <span>관리자 전용입니다. 계정은 담당 관리자에게 문의하세요. 일반 회원은 위 <strong>회원</strong> 탭을 이용해 주세요.</span>
                </div>
                <input value={loginForm.id} onChange={e=>setLoginForm({...loginForm,id:e.target.value})} disabled={mfaStep} placeholder="아이디" className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 disabled:opacity-50 ${inp}`}/>
                <input type="password" value={loginForm.pw} onChange={e=>setLoginForm({...loginForm,pw:e.target.value})} disabled={mfaStep} onKeyDown={e=>e.key==="Enter"&&handleLogin()} placeholder="비밀번호" className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 disabled:opacity-50 ${inp}`}/>
                {mfaStep&&(
                  <input value={loginForm.code} onChange={e=>setLoginForm({...loginForm,code:e.target.value.replace(/\D/g,"").slice(0,6)})} onKeyDown={e=>e.key==="Enter"&&handleLogin()} inputMode="numeric" autoFocus placeholder="인증 코드 6자리 (이메일로 전송됨)" className={`w-full border rounded-lg px-3 py-2 text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-green-600 ${inp}`}/>
                )}
                {loginError&&<p className="text-red-500 text-xs">{loginError}</p>}
                <button onClick={handleLogin} disabled={authBusy} style={{backgroundColor:SC}} className="w-full py-2 text-white rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed">{authBusy?"처리 중...":(mfaStep?"인증 코드 확인":"로그인")}</button>
                {mfaStep&&<button onClick={()=>{setMfaStep(false);setLoginForm({...loginForm,code:""});setLoginError("");}} className={`w-full py-1.5 rounded-lg text-xs ${dark?"text-gray-400 hover:text-gray-200":"text-gray-500 hover:text-gray-700"}`}>← 처음부터 다시</button>}
              </div>
            )}

            {/* 회원 로그인 */}
            {!showSignup&&loginTab==="member"&&(
              <div className="space-y-3">
                <input type="email" value={memberForm.email} onChange={e=>setMemberForm({...memberForm,email:e.target.value})} placeholder="이메일" className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 ${inp}`}/>
                <input type="password" value={memberForm.pw} onChange={e=>setMemberForm({...memberForm,pw:e.target.value})} onKeyDown={e=>e.key==="Enter"&&handleMemberLogin()} placeholder="비밀번호" className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 ${inp}`}/>
                {loginError&&<p className="text-red-500 text-xs">{loginError}</p>}
                <button onClick={handleMemberLogin} disabled={authBusy} style={{backgroundColor:SC}} className="w-full py-2 text-white rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed">{authBusy?"처리 중...":"로그인"}</button>
                <div className="relative flex items-center gap-2 my-1">
                  <div className={`flex-1 h-px ${dark?"bg-gray-700":"bg-gray-200"}`}/>
                  <span className={`text-xs ${dark?"text-gray-500":"text-gray-400"}`}>또는</span>
                  <div className={`flex-1 h-px ${dark?"bg-gray-700":"bg-gray-200"}`}/>
                </div>
                <button onClick={handleGoogleLogin} disabled={authBusy} className={`w-full py-2 rounded-lg text-sm font-medium border flex items-center justify-center gap-2 hover:opacity-80 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed ${dark?"border-gray-600 text-gray-200":"border-gray-300 text-gray-700"}`}>
                  <svg width="16" height="16" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
                  Google로 로그인 / 회원가입
                </button>
                <button onClick={()=>{setShowSignup(true);setLoginError("");}} className={`w-full py-2 rounded-lg text-sm border transition-colors ${dark?"border-gray-600 text-gray-300 hover:bg-gray-800":"border-gray-300 text-gray-600 hover:bg-gray-50"}`}>
                  이메일로 회원가입
                </button>
              </div>
            )}

            {/* 회원가입 폼 */}
            {showSignup&&!signupDone&&(
              <div className="space-y-3">
                <input value={signupForm.name} onChange={e=>setSignupForm({...signupForm,name:e.target.value})} placeholder="이름 *" className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 ${inp}`}/>
                <input type="email" value={signupForm.email} onChange={e=>setSignupForm({...signupForm,email:e.target.value})} placeholder="이메일 *" className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 ${inp}`}/>
                <input type="password" value={signupForm.pw} onChange={e=>setSignupForm({...signupForm,pw:e.target.value})} placeholder="비밀번호 * (6자 이상)" className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 ${inp}`}/>
                <input type="password" value={signupForm.pwConfirm} onChange={e=>setSignupForm({...signupForm,pwConfirm:e.target.value})} placeholder="비밀번호 확인 *" className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 ${inp}`}/>
                {/* 약관 동의 */}
                <div className={`rounded-xl border p-3 space-y-2 ${dark?"bg-gray-800 border-gray-700":"bg-gray-50 border-gray-200"}`}>
                  <p className={`text-xs font-semibold ${dark?"text-gray-300":"text-gray-600"}`}>약관 동의 (필수)</p>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input type="checkbox" checked={termsCheck.service} onChange={e=>setTermsCheck(p=>({...p,service:e.target.checked}))} className="mt-0.5 accent-green-600 flex-shrink-0"/>
                    <span className={`text-xs leading-relaxed ${dark?"text-gray-300":"text-gray-600"}`}>
                      <button type="button" onClick={()=>setTermsView("service")} className="font-semibold underline text-green-600 hover:text-green-700">서비스 이용약관</button>에 동의합니다 (필수)
                    </span>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input type="checkbox" checked={termsCheck.privacy} onChange={e=>setTermsCheck(p=>({...p,privacy:e.target.checked}))} className="mt-0.5 accent-green-600 flex-shrink-0"/>
                    <span className={`text-xs leading-relaxed ${dark?"text-gray-300":"text-gray-600"}`}>
                      <button type="button" onClick={()=>setTermsView("privacy")} className="font-semibold underline text-green-600 hover:text-green-700">개인정보 처리방침</button>에 동의합니다 (필수)
                    </span>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input type="checkbox" checked={termsCheck.service&&termsCheck.privacy} onChange={e=>setTermsCheck({service:e.target.checked,privacy:e.target.checked})} className="mt-0.5 accent-green-600 flex-shrink-0"/>
                    <span className={`text-xs font-medium ${dark?"text-gray-300":"text-gray-600"}`}>모두 동의합니다</span>
                  </label>
                </div>
                {signupErr&&<p className="text-red-500 text-xs">{signupErr}</p>}
                <button onClick={handleSignup} disabled={authBusy} style={{backgroundColor:SC}} className="w-full py-2 text-white rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed">{authBusy?"처리 중...":"가입 신청"}</button>
                <button onClick={()=>{setShowSignup(false);setSignupErr("");}} className={`w-full py-1.5 text-xs ${dark?"text-gray-400":"text-gray-500"} hover:underline`}>← 로그인으로</button>
              </div>
            )}

            {/* 가입 완료 */}
            {showSignup&&signupDone&&(
              <div className="text-center py-4 space-y-3">
                <CheckCircle size={40} className="text-green-500 mx-auto"/>
                <p className="font-medium text-green-600">가입 신청이 완료됐습니다!</p>
                <p className="text-xs text-gray-400">관리자 승인 후 칼럼을 작성할 수 있습니다.</p>
                <button onClick={()=>{setShowLogin(false);setShowSignup(false);setSignupDone(false);setSignupForm({name:"",email:"",pw:"",pwConfirm:""});}} style={{backgroundColor:SC}} className="w-full py-2 text-white rounded-lg text-sm font-medium hover:opacity-90">확인</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* DELETE CONFIRM */}
      {confirmDel!==null&&(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <div className={`rounded-2xl shadow-2xl p-7 w-80 text-center ${dark?"bg-gray-900 text-gray-100":"bg-white text-gray-900"}`}>
            <AlertTriangle size={36} className="text-red-500 mx-auto mb-3"/>
            <h3 className="font-bold mb-1">기사를 삭제할까요?</h3>
            <p className="text-xs text-gray-400 mb-4">삭제한 기사는 휴지통으로 이동합니다. 보안을 위해 비밀번호를 다시 입력하세요.</p>
            <input
              type="password" value={delPw} onChange={e=>setDelPw(e.target.value)}
              onKeyDown={e=>{ if(e.key==='Enter'&&!delBusy) doDelete(); }}
              placeholder="비밀번호 재입력" autoFocus autoComplete="current-password"
              className={`w-full mb-4 px-3 py-2 rounded-lg text-sm border outline-none ${dark?"bg-gray-800 border-gray-700 text-gray-100":"bg-white border-gray-300 text-gray-900"}`}
            />
            <div className="flex gap-3">
              <button onClick={()=>{ setConfirmDel(null); setDelPw(''); }} disabled={delBusy} className={`flex-1 py-2 rounded-lg text-sm border disabled:opacity-50 ${dark?"border-gray-700 text-gray-300":"border-gray-300 text-gray-600"}`}>취소</button>
              <button onClick={doDelete} disabled={delBusy||!delPw} className="flex-1 py-2 rounded-lg text-sm bg-red-500 hover:bg-red-600 text-white font-medium disabled:opacity-50">{delBusy?"삭제 중…":"삭제"}</button>
            </div>
          </div>
        </div>
      )}

      {showShare&&selected&&<ShareModal article={selected} onClose={()=>setShowShare(false)} dark={dark}/>}

      {/* 약관 전문 보기 모달 */}
      {termsView&&<TermsViewModal type={termsView} onClose={()=>setTermsView("")} dark={dark}/>}

      {/* 탈퇴 확인 모달 */}
      {showWithdraw&&(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className={`rounded-2xl shadow-2xl p-7 w-full max-w-sm text-center ${dark?"bg-gray-900 text-gray-100":"bg-white text-gray-900"}`} onClick={e=>e.stopPropagation()}>
            <AlertTriangle size={38} className="text-red-500 mx-auto mb-3"/>
            <h3 className="font-bold text-lg mb-1">정말 탈퇴하시겠어요?</h3>
            <p className={`text-xs mb-1 ${dark?"text-gray-400":"text-gray-500"}`}>
              계정(<span className="font-medium">{user?.email}</span>)이 즉시 삭제되며
            </p>
            <p className={`text-xs mb-5 ${dark?"text-gray-400":"text-gray-500"}`}>이 작업은 <span className="text-red-500 font-semibold">되돌릴 수 없습니다.</span></p>
            <div className="flex gap-3">
              <button onClick={()=>setShowWithdraw(false)}
                className={`flex-1 py-2.5 rounded-xl text-sm border font-medium transition-colors ${dark?"border-gray-700 text-gray-300 hover:bg-gray-800":"border-gray-300 text-gray-600 hover:bg-gray-50"}`}>
                취소
              </button>
              <AsyncButton onClick={handleWithdraw} busyLabel="탈퇴 처리 중..."
                className="flex-1 py-2.5 rounded-xl text-sm bg-red-500 hover:bg-red-600 text-white font-medium transition-colors flex items-center justify-center">
                탈퇴하기
              </AsyncButton>
            </div>
          </div>
        </div>
      )}

      {/* Google 신규 가입 약관 동의 모달 */}
      {showTermsAgree&&pendingAuthUser&&(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className={`rounded-2xl shadow-2xl p-6 w-full max-w-sm ${dark?"bg-gray-900 text-gray-100":"bg-white text-gray-900"}`} onClick={e=>e.stopPropagation()}>
            <h2 className="font-bold text-lg mb-1">서비스 이용 동의</h2>
            <p className={`text-xs mb-4 ${dark?"text-gray-400":"text-gray-500"}`}>Google 계정으로 처음 가입하십니다.<br/>아래 약관에 동의하시면 가입이 완료됩니다.</p>
            <div className={`rounded-xl border p-3 space-y-2 mb-4 ${dark?"bg-gray-800 border-gray-700":"bg-gray-50 border-gray-200"}`}>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" checked={termsCheck.service} onChange={e=>setTermsCheck(p=>({...p,service:e.target.checked}))} className="mt-0.5 accent-green-600 flex-shrink-0"/>
                <span className={`text-xs leading-relaxed ${dark?"text-gray-300":"text-gray-600"}`}>
                  <button type="button" onClick={()=>setTermsView("service")} className="font-semibold underline text-green-600 hover:text-green-700">서비스 이용약관</button> 동의 (필수)
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" checked={termsCheck.privacy} onChange={e=>setTermsCheck(p=>({...p,privacy:e.target.checked}))} className="mt-0.5 accent-green-600 flex-shrink-0"/>
                <span className={`text-xs leading-relaxed ${dark?"text-gray-300":"text-gray-600"}`}>
                  <button type="button" onClick={()=>setTermsView("privacy")} className="font-semibold underline text-green-600 hover:text-green-700">개인정보 처리방침</button> 동의 (필수)
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" checked={termsCheck.service&&termsCheck.privacy} onChange={e=>setTermsCheck({service:e.target.checked,privacy:e.target.checked})} className="mt-0.5 accent-green-600 flex-shrink-0"/>
                <span className={`text-xs font-medium ${dark?"text-gray-300":"text-gray-600"}`}>모두 동의합니다</span>
              </label>
            </div>
            <button
              disabled={!termsCheck.service||!termsCheck.privacy||authBusy}
              onClick={async()=>{
                if(authBusyRef.current) return;
                authBusyRef.current=true; setAuthBusy(true);
                try{
                  await loadMemberProfile(pendingAuthUser, true);
                  setShowTermsAgree(false);
                  setPendingAuthUser(null);
                  setTermsCheck({service:false,privacy:false});
                }finally{ authBusyRef.current=false; setAuthBusy(false); }
              }}
              style={{backgroundColor:(termsCheck.service&&termsCheck.privacy)?SC:"#9ca3af"}}
              className="w-full py-2 text-white rounded-lg text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50">
              {authBusy?"처리 중...":"동의하고 가입 완료"}
            </button>
            <AsyncButton onClick={async()=>{ await supabase.auth.signOut(); setShowTermsAgree(false); setPendingAuthUser(null); setTermsCheck({service:false,privacy:false}); }}
              busyLabel="처리 중..."
              className={`w-full py-1.5 text-xs mt-2 ${dark?"text-gray-500":"text-gray-400"} hover:underline`}>
              취소 (로그아웃)
            </AsyncButton>
          </div>
        </div>
      )}

      <main className="max-w-6xl mx-auto px-3 md:px-4 py-5 md:py-6">

        {/* ADMIN */}
        {page==="admin"&&user?.role==="admin"&&(
          <div>
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-bold flex items-center gap-2"><ShieldCheck size={20} style={{color:accentText}}/> 관리자 메뉴</h2>
              <button onClick={()=>setPage("home")} className="text-sm hover:underline flex items-center gap-1" style={{color:accentText}}><ArrowLeft size={14}/> 홈으로</button>
            </div>
            <div className="flex gap-2 mb-5 flex-wrap">
              {[{key:"pending",label:"승인 대기",icon:<Clock size={13}/>,cnt:articles.filter(a=>a.status==="pending").length,urgent:true},
                {key:"published",label:"게재된 글",icon:<CheckCircle size={13}/>,cnt:articles.filter(a=>a.status==="published").length,urgent:false},
                {key:"rejected",label:"반려된 글",icon:<XCircle size={13}/>,cnt:articles.filter(a=>a.status==="rejected").length,urgent:false},
                {key:"members",label:"회원 관리",icon:<ShieldCheck size={13}/>,cnt:pendingMemberCount,urgent:true},
                {key:"subscribers",label:"구독자",icon:<Mail size={13}/>,cnt:subscribers.length,urgent:false},
                {key:"messages",label:"기자 메시지",icon:<MessageCircle size={13}/>,cnt:unreadMsgs,urgent:true},
              ].map(t=>(
                <button key={t.key} onClick={()=>setAdminTab(t.key)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium border transition-colors"
                  style={adminTab===t.key?{backgroundColor:SC,color:"white",borderColor:SC}:{}}>
                  {t.icon}<span className={adminTab!==t.key?(dark?"text-gray-300":"text-gray-600"):""}>{t.label}</span>
                  {t.cnt>0&&<span className={`rounded-full px-1.5 text-xs py-0.5 font-semibold ${
                    adminTab===t.key
                      ? "bg-white/25 text-white"
                      : t.urgent
                        ? "bg-red-500 text-white"
                        : (dark?"bg-gray-700 text-gray-300":"bg-gray-200 text-gray-600")
                  }`}>{t.cnt}</span>}
                </button>
              ))}
            </div>

            {/* 회원 관리 탭 */}
            {adminTab==="members"&&(
              <div className="space-y-3">
                {members.length===0
                  ?<div className={`rounded-xl border p-10 text-center text-gray-400 text-sm ${card}`}>가입 신청한 회원이 없습니다.</div>
                  :members.map(m=>(
                    <div key={m.id} className={`rounded-xl border p-4 ${card}`}>
                      <div className="flex items-center justify-between gap-4 flex-wrap">
                        <div>
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <span className="font-semibold text-sm">{m.display_name}</span>
                            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${memberRoleStyle[m.role]||"bg-gray-100 text-gray-600"}`}>{memberRoleLabel[m.role]||m.role}</span>
                          </div>
                          {m.email&&<p className="text-xs text-gray-400">{m.email}</p>}
                        </div>
                        {m.role==="pending"&&(
                          <div className="flex gap-2 flex-wrap">
                            <AsyncButton onClick={()=>approveMember(m.id,'reporter')} busyLabel={<><RefreshCw size={12} className="animate-spin"/> 처리 중</>} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white"><CheckCircle size={12}/> 기자 승인</AsyncButton>
                            <AsyncButton onClick={()=>approveMember(m.id,'columnist')} busyLabel={<><RefreshCw size={12} className="animate-spin"/> 처리 중</>} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white"><CheckCircle size={12}/> 칼럼니스트 승인</AsyncButton>
                            <AsyncButton onClick={()=>rejectMember(m.id)} busyLabel={<><RefreshCw size={12} className="animate-spin"/> 처리 중</>} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-red-500 hover:bg-red-600 text-white"><XCircle size={12}/> 거절</AsyncButton>
                          </div>
                        )}
                        {(m.role==="columnist"||m.role==="reporter")&&(
                          <AsyncButton onClick={()=>rejectMember(m.id)} busyLabel={<><RefreshCw size={12} className="animate-spin"/> 처리 중</>} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-red-400 text-red-400 hover:bg-red-50"><XCircle size={12}/> 승인 취소</AsyncButton>
                        )}
                        {m.role==="rejected"&&(
                          <div className="flex gap-2 flex-wrap items-center">
                            <span className="text-xs text-red-400 font-medium flex items-center gap-1"><XCircle size={12}/> 거절됨</span>
                            <AsyncButton onClick={()=>approveMember(m.id,'reporter')} busyLabel={<><RefreshCw size={12} className="animate-spin"/> 처리 중</>} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white"><CheckCircle size={12}/> 기자로 재승인</AsyncButton>
                            <AsyncButton onClick={()=>approveMember(m.id,'columnist')} busyLabel={<><RefreshCw size={12} className="animate-spin"/> 처리 중</>} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white"><CheckCircle size={12}/> 칼럼니스트로 재승인</AsyncButton>
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                }
              </div>
            )}

            {/* 구독자 관리 탭 */}
            {adminTab==="subscribers"&&(
              <div className="space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <p className="text-sm text-gray-500">뉴스레터 구독자 <span className="font-semibold" style={{color:accentText}}>{subscribers.filter(s=>s.confirmed).length}</span>명{subscribers.some(s=>!s.confirmed)&&<span className="text-xs text-gray-400"> (확인 대기 {subscribers.filter(s=>!s.confirmed).length}명 별도)</span>}</p>
                  {subscribers.length>0&&(
                    <div className="flex gap-2">
                      <button onClick={copySubscriberEmails} className={`flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border ${dark?"border-gray-700 text-gray-300 hover:bg-gray-800":"border-gray-300 text-gray-600 hover:bg-gray-50"}`}><Copy size={12}/> 이메일 전체 복사</button>
                      <button onClick={exportSubscribersCsv} className={`flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border ${dark?"border-gray-700 text-gray-300 hover:bg-gray-800":"border-gray-300 text-gray-600 hover:bg-gray-50"}`}><Download size={12}/> CSV 내보내기</button>
                    </div>
                  )}
                </div>
                {subscribers.length===0
                  ?<div className={`rounded-xl border p-10 text-center text-gray-400 text-sm ${card}`}>아직 구독자가 없습니다.</div>
                  :<div className={`rounded-xl border overflow-hidden divide-y ${card} ${dark?"divide-gray-800":"divide-gray-100"}`}>
                    {subscribers.map(s=>(
                      <div key={s.id} className="flex items-center justify-between gap-3 p-3 md:p-4">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate flex items-center gap-1.5"><Mail size={13} className="text-gray-400 flex-shrink-0"/> {s.email}</p>
                          {s.created_at&&<p className="text-xs text-gray-400 mt-0.5">{new Date(s.created_at).toLocaleDateString('ko-KR')} {s.confirmed?"구독":"· 확인 대기 중(뉴스레터 미발송)"}</p>}
                        </div>
                        <AsyncButton onClick={()=>deleteSubscriber(s.id)} busyLabel={<><RefreshCw size={12} className="animate-spin"/> 삭제 중</>} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-red-500 hover:bg-red-600 text-white flex-shrink-0"><Trash2 size={12}/> 삭제</AsyncButton>
                      </div>
                    ))}
                  </div>
                }
              </div>
            )}

            {/* 기자 메시지 탭 */}
            {adminTab==="messages"&&(
              <AdminMessages dark={dark} card={card} onSessionExpired={handleStaffSessionExpired} onRead={refreshUnreadMsgs}/>
            )}

            {adminTab!=="members"&&adminTab!=="subscribers"&&adminTab!=="messages"&&(articles.filter(a=>a.status===adminTab).length===0
              ?<div className={`rounded-xl border p-10 text-center text-gray-400 text-sm ${card}`}>해당 글이 없습니다.</div>
              :<div className="space-y-3">
                {articles.filter(a=>a.status===adminTab).map(a=>(
                  <div key={a.id} className={`rounded-xl border p-4 ${card}`}>
                    <div className="flex items-start gap-4">
                      <ArticleImage image={a.image} category={a.category} title={a.title} className="rounded-lg flex-shrink-0" style={{width:80,height:64,minWidth:80}}/>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <span className={`text-xs text-white px-2 py-0.5 rounded-full ${typeColor[a.type]||"bg-gray-500"}`}>{a.type||"기사"}</span>
                          <span className={`text-xs text-white px-2 py-0.5 rounded-full ${catColor[a.category]||"bg-gray-500"}`}>{a.category}</span>
                          <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${statusStyle[a.status]}`}>{statusLabel[a.status]}</span>
                          <span className="text-xs text-gray-400">{a.date}</span>
                          {a.author&&<span className="text-xs text-amber-600">✒️ {a.author}</span>}
                        </div>
                        <h3 className="font-semibold text-sm line-clamp-1">{a.title}</h3>
                        <p className="text-xs text-gray-500 line-clamp-1 mt-0.5">{a.summary||makeSummary(a.body)}</p>
                      </div>
                    </div>
                    <div className="flex gap-2 mt-3 flex-wrap">
                      <button onClick={()=>{setSelected(a);setPage("home");}} className={`flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border ${dark?"border-gray-700 text-gray-300":"border-gray-300 text-gray-600"}`}><Eye size={12}/> 미리보기</button>
                      {a.status!=="published"&&<AsyncButton onClick={()=>updateStatus(a.id,"published")} busyLabel={<><RefreshCw size={12} className="animate-spin"/> 처리 중</>} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white"><CheckCircle size={12}/> 승인 게재</AsyncButton>}
                      {a.status!=="rejected"&&<AsyncButton onClick={()=>updateStatus(a.id,"rejected")} busyLabel={<><RefreshCw size={12} className="animate-spin"/> 처리 중</>} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-yellow-500 hover:bg-yellow-600 text-white"><XCircle size={12}/> 반려</AsyncButton>}
                      {a.status==="published"&&<AsyncButton onClick={()=>toggleHero(a.id,!a.hero)} busyLabel={<><RefreshCw size={12} className="animate-spin"/> 처리 중</>} className={`flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border transition-colors ${a.hero?(dark?"border-yellow-500 text-yellow-400 bg-yellow-500/10":"border-yellow-500 text-yellow-600 bg-yellow-50"):(dark?"border-gray-700 text-gray-300":"border-gray-300 text-gray-600")}`}>{a.hero?"⭐ 헤드라인":"☆ 헤드라인 설정"}</AsyncButton>}
                      <button onClick={()=>startEdit(a)} style={{backgroundColor:SC}} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg text-white hover:opacity-90"><Edit2 size={12}/> 수정</button>
                      <button onClick={()=>setConfirmDel(a.id)} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-red-500 hover:bg-red-600 text-white"><Trash2 size={12}/> 삭제</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* MYPAGE */}
        {page==="mypage"&&user&&(
          <div className="max-w-2xl mx-auto">
            <button onClick={()=>setPage("home")} className="flex items-center gap-1 text-sm hover:underline mb-4" style={{color:accentText}}>
              <ArrowLeft size={15}/> 홈으로
            </button>
            <h2 className="text-2xl font-bold mb-5">마이페이지</h2>

            {/* 프로필 카드 */}
            <div className={`rounded-xl border p-6 mb-6 ${card}`}>
              <div className="flex items-center gap-4 mb-4">
                <div className="w-14 h-14 rounded-full flex items-center justify-center text-white font-bold text-xl flex-shrink-0" style={{backgroundColor:SC}}>
                  {user.name?.[0]||"?"}
                </div>
                <div>
                  <p className="font-bold text-lg">{user.name}</p>
                  {user.email&&<p className={`text-sm ${dark?"text-gray-400":"text-gray-500"}`}>{user.email}</p>}
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium mt-1 inline-block ${memberRoleStyle[user.role]||"bg-gray-100 text-gray-600"}`}>
                    {memberRoleLabel[user.role]||user.role}
                  </span>
                </div>
              </div>
              {user.role==="rejected"&&(
                <div className={`border-t pt-4 mt-2 ${dark?"border-gray-700":"border-gray-200"}`}>
                  <p className="text-sm text-red-500 mb-3">가입 신청이 거절되었습니다. 재승인을 요청할 수 있습니다.</p>
                  <AsyncButton onClick={requestReApproval} busyLabel={<><RefreshCw size={13} className="animate-spin"/> 요청 중...</>} style={{backgroundColor:SC}} className="flex items-center gap-1.5 px-4 py-2 text-white rounded-lg text-sm font-medium hover:opacity-90">
                    <RefreshCw size={13}/> 재승인 요청
                  </AsyncButton>
                </div>
              )}
              {user.role==="pending"&&(
                <div className={`border-t pt-4 mt-2 ${dark?"border-gray-700":"border-gray-200"}`}>
                  <p className="text-sm text-yellow-600 flex items-center gap-1.5"><Clock size={13}/> 관리자 승인을 기다리고 있습니다.</p>
                </div>
              )}
            </div>

            {/* 탭 */}
            <div className={`flex gap-1 mb-4 p-1 rounded-lg ${dark?"bg-gray-800":"bg-gray-100"}`}>
              <button onClick={()=>setMypageTab("written")}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md text-sm font-medium transition-colors ${mypageTab==="written"?(dark?"bg-gray-700 text-white shadow":"bg-white shadow text-gray-900"):(dark?"text-gray-400":"text-gray-500")}`}>
                <FileText size={14}/> 내가 쓴 글 <span className={`text-xs px-1.5 rounded-full ${mypageTab==="written"?(dark?"bg-gray-600":"bg-gray-100 text-gray-600"):"opacity-60"}`}>{myArticles.length}</span>
              </button>
              <button onClick={()=>setMypageTab("bookmarks")}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md text-sm font-medium transition-colors ${mypageTab==="bookmarks"?(dark?"bg-gray-700 text-white shadow":"bg-white shadow text-gray-900"):(dark?"text-gray-400":"text-gray-500")}`}>
                <BookmarkCheck size={14}/> 저장한 글 <span className={`text-xs px-1.5 rounded-full ${mypageTab==="bookmarks"?(dark?"bg-gray-600":"bg-gray-100 text-gray-600"):"opacity-60"}`}>{bookmarkedArticles.length}</span>
              </button>
              {msgKind==="reporter"&&(
                <button onClick={()=>setMypageTab("messages")}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md text-sm font-medium transition-colors ${mypageTab==="messages"?(dark?"bg-gray-700 text-white shadow":"bg-white shadow text-gray-900"):(dark?"text-gray-400":"text-gray-500")}`}>
                  <MessageCircle size={14}/> 메시지 {unreadMsgs>0&&<span className="text-xs px-1.5 rounded-full bg-red-500 text-white">{unreadMsgs}</span>}
                </button>
              )}
            </div>

            {/* 관리자와의 메시지 (기자·칼럼니스트) */}
            {mypageTab==="messages"&&msgKind==="reporter"&&(
              <ReporterMessages dark={dark} card={card} getAuthHeaders={memberAuthHeaders} onRead={refreshUnreadMsgs}/>
            )}

            {/* 내가 쓴 글 */}
            {mypageTab==="written"&&(
              myArticles.length===0
                ?<div className={`rounded-xl border p-10 text-center ${card}`}>
                  <div className="text-5xl mb-2 opacity-60">📝</div>
                  <p className={`text-sm ${dark?"text-gray-300":"text-gray-600"} mb-1`}>아직 작성한 글이 없습니다</p>
                  {canWrite(user.role)&&<button onClick={()=>{setEditId(null);setForm({title:"",category:"경제",type:allowedTypes(user.role)[0],summary:"",body:"",image:"",imageSource:"",email:""});setPage("write");}} style={{backgroundColor:SC}} className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-sm font-medium hover:opacity-90">✏️ 글 작성하기</button>}
                </div>
                :<div className="space-y-3">
                  {myArticles.map(a=>(
                    <div key={a.id} onClick={()=>{setSelected(a);setPage("home");}}
                      className={`cursor-pointer rounded-xl border p-4 hover:shadow-md transition-shadow ${card}`}>
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className={`text-xs text-white px-2 py-0.5 rounded-full ${typeColor[a.type]||"bg-gray-500"}`}>{a.type||"기사"}</span>
                        <span className={`text-xs text-white px-2 py-0.5 rounded-full ${catColor[a.category]||"bg-gray-500"}`}>{a.category}</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${statusStyle[a.status]}`}>{statusLabel[a.status]}</span>
                        <span className={`text-xs ${dark?"text-gray-400":"text-gray-400"}`}>{a.date}</span>
                      </div>
                      <p className="font-semibold text-sm leading-snug">{a.title}</p>
                    </div>
                  ))}
                </div>
            )}

            {/* 저장한 글 (북마크) */}
            {mypageTab==="bookmarks"&&(
              bookmarkedArticles.length===0
                ?<div className={`rounded-xl border p-10 text-center ${card}`}>
                  <div className="text-5xl mb-2 opacity-60">🔖</div>
                  <p className={`text-sm ${dark?"text-gray-300":"text-gray-600"} mb-1`}>아직 저장한 글이 없습니다</p>
                  <p className={`text-xs ${dark?"text-gray-500":"text-gray-400"}`}>기사 상단의 <span className="font-medium">저장</span> 버튼을 눌러 보관하세요</p>
                </div>
                :<div className="space-y-3">
                  {bookmarkedArticles.map(a=>(
                    <div key={a.id} className={`rounded-xl border p-4 hover:shadow-md transition-shadow ${card} ${a.type==="칼럼"?"border-l-4 border-l-amber-400":""}`}>
                      <div onClick={()=>{setSelected(a);setPage("home");}} className="cursor-pointer">
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <span className={`text-xs text-white px-2 py-0.5 rounded-full ${typeColor[a.type]||"bg-gray-500"}`}>{a.type||"기사"}</span>
                          <span className={`text-xs text-white px-2 py-0.5 rounded-full ${catColor[a.category]||"bg-gray-500"}`}>{a.category}</span>
                          <span className={`text-xs ${dark?"text-gray-400":"text-gray-400"}`}>{a.date}</span>
                        </div>
                        <p className="font-semibold text-sm leading-snug mb-1">{a.title}</p>
                        {(a.summary||a.body)&&<p className="text-xs text-gray-500 line-clamp-2">{a.summary||makeSummary(a.body)}</p>}
                      </div>
                      <div className="mt-2 pt-2 border-t border-dashed border-gray-200 flex justify-end">
                        <button onClick={(e)=>{e.stopPropagation();toggleBookmark(a.id,false);}} className="text-xs text-amber-600 hover:text-amber-700 flex items-center gap-1"><Trash2 size={11}/> 저장 해제</button>
                      </div>
                    </div>
                  ))}
                </div>
            )}

            {/* 회원 탈퇴 (회원만) */}
            {user.isMember&&(
              <div className={`rounded-xl border mt-8 p-5 ${dark?"border-red-900 bg-red-950/30":"border-red-100 bg-red-50"}`}>
                <h3 className={`font-bold text-sm mb-1 ${dark?"text-red-400":"text-red-600"}`}>회원 탈퇴</h3>
                <p className={`text-xs mb-3 ${dark?"text-gray-400":"text-gray-500"}`}>
                  탈퇴 시 계정 및 프로필 정보가 즉시 삭제되며 복구할 수 없습니다.<br/>
                  작성한 기사·칼럼은 삭제되지 않으며, 댓글 작성자명은 '탈퇴한 사용자'로 변경됩니다.
                </p>
                <button onClick={()=>setShowWithdraw(true)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium border border-red-400 text-red-500 hover:bg-red-500 hover:text-white transition-colors">
                  <LogOut size={13}/> 회원 탈퇴
                </button>
              </div>
            )}
          </div>
        )}

        {/* WRITE */}
        {page==="write"&&user&&canWrite(user.role)&&(
          <div className="max-w-2xl mx-auto">
            <button onClick={()=>{setPage(user.role==="admin"?"admin":"home");setEditId(null);}} className="flex items-center gap-1 text-sm hover:underline mb-4" style={{color:accentText}}>
              <ArrowLeft size={15}/> {user.role==="admin"?"관리자 메뉴로":"홈으로"}
            </button>
            <h2 className="text-2xl font-bold mb-1">{editId!==null?"✏️ 글 수정":"✏️ 새 글 작성"}</h2>
            {editId!==null&&articles.find(a=>a.id===editId)?.status==="published"&&(
              <div className={`text-xs rounded-lg px-3 py-2.5 mb-3 flex items-start gap-1.5 ${dark?"bg-red-950/40 border border-red-900 text-red-300":"bg-red-50 border border-red-200 text-red-600"}`}>
                <AlertTriangle size={13} className="flex-shrink-0 mt-0.5"/>
                <span><strong>이미 게재된 글입니다.</strong> 수정하면 게재가 취소되고 다시 <strong>승인 대기</strong> 상태가 됩니다. 관리자 재승인 전까지는 독자에게 노출되지 않습니다.</span>
              </div>
            )}
            <p className="text-xs text-yellow-600 bg-yellow-50 border border-yellow-200 rounded-lg px-3 py-2 mb-4 flex items-center gap-1"><Clock size={12}/> 작성한 글은 관리자 승인 후 게재됩니다.</p>
            <div className={`rounded-xl border p-6 space-y-4 ${card}`} onPaste={handleImagePaste}>
              <div>
                <label className="text-sm font-medium mb-2 block">글 종류 *</label>
                <div className="flex gap-2">
                  {allowedTypes(user.role).map(t=>(
                    <button key={t} onClick={()=>setForm(f=>({...f,type:t}))}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium border transition-colors"
                      style={form.type===t?{backgroundColor:t==="칼럼"?"#d97706":SC,color:"white",borderColor:"transparent"}:{}}>
                      <span className={form.type!==t?(dark?"text-gray-300":"text-gray-600"):""}>
                        {t==="기사"?<span className="flex items-center gap-1"><FileText size={13}/>기사</span>:<span className="flex items-center gap-1"><PenLine size={13}/>칼럼</span>}
                      </span>
                    </button>
                  ))}
                </div>
                 </div>
                <div>
                  <label className="text-sm font-medium mb-1 block">작성자 <span className="text-red-500">*</span></label>
                  <input value={user.name} readOnly className={`w-full border rounded-lg px-3 py-2 text-sm cursor-not-allowed opacity-70 ${inp}`}/>
                  <p className="text-xs text-gray-500 mt-1">로그인된 계정 <strong>{user.id}</strong> 으로 자동 설정됩니다.</p>
                </div>
                <div>
                  <label className="text-sm font-medium mb-1 block">기자 이메일 <span className={`text-xs font-normal ${dark?"text-gray-500":"text-gray-400"}`}>(선택 · 게재 시 기사 하단에 공개)</span></label>
                  <input type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})} placeholder="reporter@example.com" maxLength={320} className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 ${inp}`}/>
                  <p className="text-xs text-gray-500 mt-1">독자가 기자에게 문의할 수 있도록 기사 하단에 표시됩니다.</p>
                </div>
                <div>
                  <label className="text-sm font-medium mb-1 block">제목 *</label>
                  <input value={form.title} onChange={e=>setForm({...form,title:e.target.value})} placeholder="제목을 입력하세요" maxLength={100} className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 ${inp}`}/>
                </div>
              <div>
                <label className="text-sm font-medium mb-1 block">카테고리</label>
                <select value={form.category} onChange={e=>setForm({...form,category:e.target.value})} className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none ${inp}`}>
                  {CATEGORIES.slice(1).map(c=><option key={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">이미지 (선택, 최대 {MAX_IMAGE_MB}MB · 클릭 업로드 또는 Ctrl+V 붙여넣기 · 자동 최적화)</label>
                <label tabIndex={0} onPaste={handleImagePaste} className={`flex items-center gap-2 border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 ${inp} ${uploading?"opacity-60 cursor-not-allowed":"cursor-pointer"}`} style={{borderStyle:"dashed"}}>
                  {uploading
                    ? <RefreshCw size={16} className="animate-spin text-gray-400"/>
                    : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>}
                  <span className="text-gray-400">{uploading?"업로드 중...":(form.image?"✅ 이미지 추가됨 — 다시 선택/붙여넣기로 교체":"클릭해서 파일 선택하거나 이미지를 붙여넣기(Ctrl+V)")}</span>
                  <input type="file" accept="image/*" disabled={uploading} className="hidden" onChange={e=>{
                    const f=e.target.files?.[0]; if(!f) return;
                    uploadImage(f);
                    e.target.value="";
                  }}/>
                </label>
                {form.image&&<div className="mt-2 relative"><img src={form.image} alt="" className="w-full h-36 object-cover rounded-lg"/><button onClick={()=>setForm(f=>({...f,image:""}))} className="absolute top-1 right-1 bg-black/60 text-white rounded-full p-0.5"><X size={14}/></button></div>}
                {form.image&&<div className="mt-2">
                  <label className="text-sm font-medium mb-1 block">사진 출처 <span className={`text-xs font-normal ${dark?"text-gray-500":"text-gray-400"}`}>(사진 하단에 표시)</span></label>
                  <input value={form.imageSource} onChange={e=>setForm({...form,imageSource:e.target.value})} placeholder="예: 본교 홍보팀 제공 / 게티이미지 / 직접 촬영" maxLength={200} className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 ${inp}`}/>
                </div>}
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">기사 요약 <span className={`text-xs font-normal ${dark?"text-gray-500":"text-gray-400"}`}>(선택 · 기사 상단에 굵게 표시)</span></label>
                <textarea value={form.summary} onChange={e=>setForm({...form,summary:e.target.value})} rows={2} maxLength={300} placeholder="기사의 핵심을 한두 문장으로 요약하세요. (비우면 본문에서 자동 생성)" className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 resize-none ${inp}`}/>
                <p className={`text-xs text-right mt-0.5 ${dark?"text-gray-500":"text-gray-400"}`}>{form.summary.length} / 300자</p>
              </div>
              <div>
                <div className="flex items-end justify-between mb-1">
                  <label className="text-sm font-medium block">본문 *</label>
                  <div className={`flex rounded-lg border overflow-hidden text-xs ${dark?"border-gray-700":"border-gray-200"}`}>
                    {[["write","작성"],["preview","미리보기"]].map(([k,l])=>(
                      <button key={k} type="button" onClick={()=>setBodyTab(k)}
                        className={`px-3 py-1 font-medium transition-colors ${bodyTab===k?"text-white":(dark?"text-gray-400 hover:bg-gray-800":"text-gray-500 hover:bg-gray-100")}`}
                        style={bodyTab===k?{backgroundColor:SC}:{}}>{l}</button>
                    ))}
                  </div>
                </div>
                <div className={`${bodyTab==="write"?"flex":"hidden"} flex-wrap items-center gap-1 mb-1 p-1 rounded border ${dark?"bg-gray-800 border-gray-700":"bg-gray-50 border-gray-200"}`}>
                  <button type="button" onClick={()=>applyFormat("bold")} title="굵게 (선택 영역을 **로 감쌈)" className={`p-1.5 rounded transition-colors ${dark?"text-gray-300 hover:bg-gray-700":"text-gray-600 hover:bg-gray-200"}`}><Bold size={14}/></button>
                  <button type="button" onClick={()=>applyFormat("italic")} title="기울임 (선택 영역을 _로 감쌈)" className={`p-1.5 rounded transition-colors ${dark?"text-gray-300 hover:bg-gray-700":"text-gray-600 hover:bg-gray-200"}`}><Italic size={14}/></button>
                  <button type="button" onClick={()=>applyFormat("list")} title="목록 (각 줄 앞에 - 추가)" className={`p-1.5 rounded transition-colors ${dark?"text-gray-300 hover:bg-gray-700":"text-gray-600 hover:bg-gray-200"}`}><List size={14}/></button>
                  <select value="" onChange={e=>{ if(e.target.value) applyFormat("size:"+e.target.value); }} title="글자 크기 (선택 영역을 {크게}…{/크게}로 감쌈)"
                    className={`text-xs rounded px-1.5 py-1 border cursor-pointer focus:outline-none ${dark?"bg-gray-800 border-gray-700 text-gray-300":"bg-white border-gray-200 text-gray-600"}`}>
                    <option value="">글자 크기</option>
                    <option value="작게">작게</option>
                    <option value="크게">크게</option>
                    <option value="아주크게">아주 크게</option>
                  </select>
                  <label title="본문에 사진 넣기 (본문 칸에 붙여넣기·끌어다 놓기도 가능)" className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors ${uploading?"opacity-60 cursor-not-allowed":"cursor-pointer"} ${dark?"text-gray-300 hover:bg-gray-700":"text-gray-600 hover:bg-gray-200"}`}>
                    {uploading?<RefreshCw size={14} className="animate-spin"/>:<ImagePlus size={14}/>} 사진
                    <input type="file" accept="image/*" disabled={uploading} className="hidden" onChange={e=>{
                      const f=e.target.files?.[0]; if(f) insertBodyImage(f);
                      e.target.value="";
                    }}/>
                  </label>
                  <span className={`ml-auto self-center text-[10px] pr-1 hidden sm:inline ${dark?"text-gray-500":"text-gray-400"}`}>마크다운: **굵게** _기울임_ - 목록 {"{크게}"}…{"{/크게}"}</span>
                </div>
                <textarea ref={bodyRef} value={form.body} onChange={e=>setForm({...form,body:e.target.value})} onPaste={handleBodyImagePaste} onDrop={handleBodyImageDrop} onDragOver={e=>{ if([...(e.dataTransfer?.types||[])].includes("Files")) e.preventDefault(); }} rows={8} maxLength={MAX_BODY_CHARS} placeholder="본문을 입력하세요... (사진은 붙여넣기·끌어다 놓기로 원하는 위치에 넣을 수 있어요)" className={`${bodyTab==="write"?"block":"hidden"} w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 resize-y ${inp}`}/>
                {bodyTab==="write"&&<p className={`text-[11px] mt-1 ${dark?"text-gray-500":"text-gray-400"}`}>📷 사진 줄 형식: {"{사진:주소|설명|출처}"} — 사진을 넣으면 커서가 '설명' 자리에 놓여요. 두 번째 | 뒤에 출처를 적어주세요.</p>}
                {bodyTab==="preview"&&(
                  <div className={`border rounded-lg px-4 py-3 min-h-[12rem] text-[15px] md:text-[17px] leading-relaxed md:leading-[1.85] ${dark?"border-gray-700 bg-gray-900":"border-gray-200 bg-white"}`}>
                    {form.body.trim() ? renderArticleBody(form.body, { preview:true }) : <p className={`text-sm ${dark?"text-gray-500":"text-gray-400"}`}>본문을 입력하면 기사 화면과 같은 모양으로 미리 볼 수 있어요.</p>}
                  </div>
                )}
                <p className={`text-xs text-right mt-0.5 ${form.body.length>MAX_BODY_CHARS*0.9?(dark?"text-red-400":"text-red-500"):dark?"text-gray-500":"text-gray-400"}`}>{form.body.length.toLocaleString()} / {MAX_BODY_CHARS.toLocaleString()}자</p>
              </div>
              {submitErr&&<p className="text-sm text-red-500 text-center">{submitErr}</p>}
              <button onClick={submitArticle} disabled={submitting||uploading} style={{backgroundColor:form.type==="칼럼"?"#d97706":SC}}
                className="w-full py-2.5 text-white rounded-lg font-medium text-sm hover:opacity-90 flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed">
                {submitting?<><RefreshCw size={15} className="animate-spin"/>전송 중...</>:uploading?<><RefreshCw size={15} className="animate-spin"/>이미지 업로드 중...</>:<><Save size={15}/>{editId!==null?"수정 후 승인 요청":"승인 요청하기"}</>}
              </button>
            </div>
          </div>
        )}

        {/* DETAIL */}
        {page==="home"&&selected&&(
          <div className="flex flex-col md:flex-row gap-6 lg:gap-10">
            <ReadingProgress dark={dark}/>
            <article className="flex-1 min-w-0 md:max-w-3xl pb-16 md:pb-0">
              <button onClick={closeArticle}
                className="flex items-center gap-1 text-sm hover:underline mb-4" style={{color:accentText}}>
                <ArrowLeft size={15}/> {user?.role==="admin"&&selected.status!=="published"?"관리자 메뉴로":"목록으로"}
              </button>
              {selected.status!=="published"&&<div className={`text-xs px-3 py-2 rounded-lg mb-3 flex items-center gap-1 ${statusStyle[selected.status]}`}>{selected.status==="pending"?<Clock size={12}/>:<XCircle size={12}/>} 미리보기 — {statusLabel[selected.status]} 상태입니다.</div>}
              <div className="flex items-center gap-2 mb-3">
                <span className={`text-xs text-white px-2 py-0.5 rounded-full ${typeColor[selected.type]||"bg-gray-500"}`}>{selected.type||"기사"}</span>
                <span className={`text-xs text-white px-2 py-0.5 rounded-full ${catColor[selected.category]||"bg-gray-500"}`}>{selected.category}</span>
              </div>
              <div className="mb-3 md:mb-4">
                <h1 className="text-xl sm:text-2xl md:text-3xl lg:text-[34px] font-bold leading-tight md:leading-[1.25] mb-3 tracking-tight">{selected.title}</h1>
                <div className="flex gap-2 flex-wrap">
                  <BookmarkButton articleId={selected.id} user={user} bookmarks={bookmarks} onToggle={toggleBookmark} dark={dark}/>
                  {user&&<>
                    <button onClick={()=>startEdit(selected)} style={{backgroundColor:SC}} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg text-white hover:opacity-90 transition-opacity"><Edit2 size={12}/> 수정</button>
                    {user.role==="admin"&&<button onClick={()=>setConfirmDel(selected.id)} className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-red-500 text-white hover:bg-red-600 transition-colors"><Trash2 size={12}/> 삭제</button>}
                  </>}
                </div>
              </div>
              <div className={`flex items-center justify-between gap-3 text-xs md:text-sm mb-5 pb-4 border-b flex-wrap ${dark?"text-gray-400 border-gray-800":"text-gray-500 border-gray-200"}`}>
                <div className="flex items-center gap-3 flex-wrap">
                  <span>{selected.date}</span>
                  {selected.author&&<span className="text-amber-600 font-medium flex items-center gap-1"><PenLine size={12}/> {selected.author}</span>}
                  <span className="flex items-center gap-1"><Eye size={12}/> {(selected.views||0).toLocaleString()}</span>
                  <span className="flex items-center gap-1"><BookOpen size={12}/> 읽는시간:{readingTime(selected.body)}분</span>
                </div>
                <button onClick={()=>setShowShare(true)} className="hidden md:flex items-center gap-1 px-2.5 py-1 rounded-lg border transition-colors hover:opacity-80" style={{borderColor:accentText,color:accentText}}><Share2 size={12}/> 공유</button>
              </div>
              <figure className="mb-6 md:mb-7">
                <ArticleImage image={selected.image} category={selected.category} title={selected.title} priority className="w-full rounded-xl h-48 sm:h-64 md:h-80 lg:h-[420px]"/>
                {selected.image&&selected.image_source&&<figcaption className={`text-xs mt-1.5 text-right ${dark?"text-gray-500":"text-gray-400"}`}>▲ 사진 출처: {selected.image_source}</figcaption>}
              </figure>
              {selected.author&&<div className="border-l-4 border-amber-400 pl-4 mb-5 py-1.5"><p className="text-xs md:text-sm text-amber-600 font-medium">{selected.type==="칼럼" ? `✒️ 칼럼 — ${selected.author} 기고` : `✍️ 기사 — ${selected.author} 작성`}</p></div>}
              {selected.summary&&<p className={`font-bold text-[15px] md:text-lg leading-relaxed mb-5 ${dark?"text-gray-100":"text-gray-900"}`}>{selected.summary}</p>}
              <div className="text-[15px] md:text-[17px] leading-relaxed md:leading-[1.85]">{renderArticleBody(selected.body)}</div>
              {selected.author_email&&<div className={`mt-6 pt-4 border-t text-sm ${dark?"border-gray-800 text-gray-400":"border-gray-200 text-gray-600"}`}><span className="inline-flex items-center gap-1.5 flex-wrap"><Mail size={14}/> 기자에게 연락: <a href={`mailto:${selected.author_email}`} className="font-medium hover:underline break-all" style={{color:accentText}}>{selected.author_email}</a></span></div>}

              <LikeButton like={like} dark={dark}/>

              {/* 모바일은 하단 액션 바의 공유 버튼을 쓴다 */}
              <div className="hidden md:flex justify-center -mt-2 mb-6">
                <button onClick={()=>setShowShare(true)} style={{borderColor:accentText,color:accentText}}
                  className="flex items-center gap-2 px-5 py-2 rounded-full border-2 text-sm font-medium hover:opacity-80 transition-opacity">
                  <Share2 size={14}/> 이 기사 공유하기
                </button>
              </div>

              <div className={`border-t mt-8 pt-2 ${dark?"border-gray-800":"border-gray-200"}`}>
                <CommentSection articleId={selected.id} user={user} dark={dark}/>
              </div>

              <RelatedArticles current={selected} articles={articles} onOpen={openArticle} dark={dark}/>

              {/* 모바일: 사이드바 대신 '가장 많이 본 뉴스'만 가로 스크롤로 */}
              {topViewed.some(a=>a.id!==selected.id)&&(
                <div className="md:hidden mt-6">
                  <h3 className="font-bold text-sm mb-2.5 flex items-center gap-1.5"><TrendingUp size={15} className="text-red-500"/> 가장 많이 본 뉴스</h3>
                  <div className="-mx-3 px-3 flex gap-2.5 overflow-x-auto no-scrollbar snap-x snap-mandatory">
                    {topViewed.filter(a=>a.id!==selected.id).map(a=>(
                      <ArticleLink key={a.id} article={a} onOpen={openArticle}
                        className={`snap-start flex-shrink-0 w-40 text-left rounded-xl border overflow-hidden active:scale-[0.98] transition-transform ${card}`}>
                        <ArticleImage image={a.image} category={a.category} title={a.title} className="w-full h-24"/>
                        <span className="block p-2.5 text-xs font-medium leading-snug line-clamp-2">{a.title}</span>
                      </ArticleLink>
                    ))}
                  </div>
                </div>
              )}

            </article>
            <aside className="hidden md:block md:w-64 lg:w-72 space-y-4 flex-shrink-0">
              <div className={`rounded-xl border p-4 lg:p-5 ${card}`}>
                <h3 className="font-bold text-sm mb-3 flex items-center gap-1.5"><TrendingUp size={15} className="text-red-500"/> 가장 많이 본 뉴스</h3>
                <ol className="space-y-2.5">
                  {topViewed.map((a,i)=>(
                    <li key={a.id}><ArticleLink article={a} onOpen={openArticle} className="cursor-pointer flex gap-2 items-start group">
                      <span className={`font-bold text-sm w-5 flex-shrink-0 ${i===0?"text-red-500":i===1?"text-orange-400":i===2?"text-yellow-500":"text-gray-400"}`}>{i+1}</span>
                      <div className="min-w-0"><span className="text-xs leading-snug group-hover:underline line-clamp-2">{a.title}</span>
                      {a.type==="칼럼"&&<span className="text-xs text-amber-500 block">✒️ 칼럼</span>}</div>
                    </ArticleLink></li>
                  ))}
                </ol>
              </div>
              <SidebarInfo dark={dark} card={card}/>
              <div className={`rounded-xl border p-4 lg:p-5 ${card}`}>
                <h3 className="font-bold text-sm mb-3">오리너구리 SNS</h3>
                <div className="space-y-2">
                  {SNS.map(s=>(
                    s.href ? (
                      <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer"
                        className={`flex items-center gap-2 text-xs hover:underline transition-opacity hover:opacity-80 ${s.color}`}>{s.icon}{s.label} 팔로우</a>
                    ) : (
                      <span key={s.label} className={`flex items-center gap-2 text-xs cursor-not-allowed ${dark?"text-gray-500":"text-gray-400"}`}>
                        {s.icon}{s.label} <span className="text-[10px] italic opacity-70">(준비 중)</span>
                      </span>
                    )
                  ))}
                </div>
              </div>
            </aside>
          </div>
        )}

        {/* HOME */}
        {page==="home"&&!selected&&(
          <div>
            {/* 카테고리·유형 필터 — 모바일에선 헤더 아래 탭으로 대체 */}
            <div className="hidden md:flex flex-wrap gap-2 mb-3">
              {CATEGORIES.map(c=>(
                <button key={c} onClick={()=>setActiveCat(c)}
                  className={`px-4 py-1.5 rounded-full text-sm font-medium border transition-all hover:-translate-y-0.5 ${activeCategory===c?"shadow-md":"hover:shadow-sm"}`}
                  style={activeCategory===c?{backgroundColor:HEADER_GREEN,color:"white",borderColor:HEADER_GREEN}:{}}>
                  <span className={activeCategory!==c?(dark?"text-gray-300":"text-gray-600"):""}>{c}</span>
                </button>
              ))}
            </div>
            <div className="hidden md:flex gap-2 mb-6">
              {["전체","기사","칼럼"].map(t=>(
                <button key={t} onClick={()=>setActiveType(t)}
                  className={`px-3 py-1 rounded-full text-xs font-medium border transition-all hover:-translate-y-0.5 ${activeType===t?"shadow":""}`}
                  style={activeType===t?{backgroundColor:t==="칼럼"?"#d97706":t==="기사"?"#475569":SC,color:"white",borderColor:"transparent"}:{}}>
                  <span className={activeType!==t?(dark?"text-gray-400":"text-gray-500"):""}>{t==="기사"?"📄 기사":t==="칼럼"?"✒️ 칼럼":"전체"}</span>
                </button>
              ))}
            </div>

            {urgent.length>0&&(activeCategory==="전체"||activeCategory==="긴급")&&!search&&(
              <div className="mb-6">
                <div className="flex items-center gap-2 mb-2">
                  <span className="animate-pulse inline-block w-2 h-2 rounded-full bg-red-500"></span>
                  <span className="text-xs font-bold text-red-500 uppercase tracking-widest">긴급 뉴스</span>
                </div>
                <div className="space-y-2">
                  {urgent.slice(0,3).map(a=>(
                    <ArticleLink key={a.id} article={a} onOpen={openArticle}
                      className={`cursor-pointer flex items-center gap-3 border border-red-200 rounded-xl px-3 md:px-4 py-2.5 md:py-3 transition-colors ${dark?"bg-red-950 hover:bg-red-900":"bg-red-50 hover:bg-red-100"}`}>
                      <span className="text-xs font-bold text-white bg-red-600 px-2 py-0.5 rounded-full flex-shrink-0">긴급</span>
                      <span className="text-sm font-semibold text-red-900 line-clamp-1 min-w-0">{a.title}</span>
                      <span className="text-xs text-red-400 flex-shrink-0 ml-auto whitespace-nowrap">{a.date}</span>
                    </ArticleLink>
                  ))}
                </div>
              </div>
            )}
            {hero&&activeCategory==="전체"&&activeType==="전체"&&!search&&(
              <ArticleLink article={hero} onOpen={openArticle} className="block cursor-pointer rounded-2xl overflow-hidden mb-6 md:mb-10 relative group shadow-md hover:shadow-2xl active:scale-[0.99] transition-[box-shadow,transform] duration-300">
                <ArticleImage image={hero.image} category={hero.category} title={hero.title} priority fit
                  className={`w-full group-hover:scale-[1.04] transition-transform duration-700 ease-out ${hero.image?"min-h-56 sm:min-h-64":"h-56 sm:h-72 md:h-[360px] lg:h-[420px]"}`}/>
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent"/>
                <div className="absolute top-3 left-3 md:top-5 md:left-5">
                  <span className="bg-red-500 text-white text-[11px] md:text-xs font-bold px-2.5 py-1 rounded-full shadow-lg tracking-wide uppercase animate-pulse">⚡ Top</span>
                </div>
                <div className="absolute bottom-0 left-0 right-0 p-4 md:p-7 lg:p-9">
                  <div className="flex gap-1.5 md:gap-2 mb-2 md:mb-3">
                    <span className={`text-xs text-white px-2.5 py-0.5 rounded-full ${typeColor[hero.type]||"bg-slate-600"}`}>{hero.type||"기사"}</span>
                    <span className={`text-xs text-white px-2.5 py-0.5 rounded-full ${catColor[hero.category]}`}>{hero.category}</span>
                  </div>
                  <h2 className="text-white text-lg md:text-3xl lg:text-4xl font-bold mb-2 md:mb-3 leading-tight line-clamp-2 max-w-3xl tracking-tight">{hero.title}</h2>
                  <p className="text-gray-200 text-sm md:text-base line-clamp-2 hidden md:block max-w-2xl">{hero.summary||makeSummary(hero.body)}</p>
                  <div className="flex items-center gap-3 mt-2 md:mt-3 text-gray-300 text-xs md:text-sm">
                    <span>{hero.date}</span>
                    <span className="opacity-50">·</span>
                    <span className="flex items-center gap-1"><Eye size={12}/> {hero.views?.toLocaleString()||0}</span>
                  </div>
                </div>
              </ArticleLink>
            )}

            <div className="flex flex-col md:flex-row gap-6 lg:gap-8">
              <div className="flex-1 min-w-0">
                {(activeCategory!=="전체"||activeType!=="전체"||search)&&(
                  <div className="flex items-center gap-2 mb-4 flex-wrap">
                    <span className={`text-xs font-medium ${dark?"text-gray-400":"text-gray-500"}`}>활성 필터:</span>
                    {activeCategory!=="전체"&&(
                      <button onClick={()=>setActiveCat("전체")} className={`flex items-center gap-1 text-xs px-2.5 py-1 rounded-full text-white ${catColor[activeCategory]||"bg-gray-500"} hover:opacity-80 transition-opacity`}>
                        {activeCategory} <X size={11}/>
                      </button>
                    )}
                    {activeType!=="전체"&&(
                      <button onClick={()=>setActiveType("전체")} className={`flex items-center gap-1 text-xs px-2.5 py-1 rounded-full text-white hover:opacity-80 transition-opacity`} style={{backgroundColor:activeType==="칼럼"?"#d97706":"#475569"}}>
                        {activeType==="기사"?"📄 기사":"✒️ 칼럼"} <X size={11}/>
                      </button>
                    )}
                    {search&&(
                      <button onClick={()=>{setSearch("");}} className={`flex items-center gap-1 text-xs px-2.5 py-1 rounded-full border transition-colors ${dark?"border-gray-700 text-gray-300 hover:bg-gray-800":"border-gray-300 text-gray-600 hover:bg-gray-100"}`}>
                        <Search size={11}/> "{search}" <X size={11}/>
                      </button>
                    )}
                    <button onClick={()=>{setActiveCat("전체");setActiveType("전체");setSearch("");}} className={`text-xs underline ml-1 ${dark?"text-gray-500 hover:text-gray-300":"text-gray-400 hover:text-gray-600"}`}>
                      모두 지우기
                    </button>
                  </div>
                )}
                {search&&<div className="mb-4"><p className={"text-sm font-medium " + (dark?"text-gray-300":"text-gray-700")}><span className="text-green-600 font-bold">{filtered.length}건</span> — <span className="text-green-600 font-semibold">{search}</span> 검색 결과</p><p className={"text-xs mt-0.5 " + (dark?"text-gray-500":"text-gray-400")}>제목 · 본문 · 작성자 · 카테고리에서 검색됨</p></div>}
                {articlesLoading&&filtered.length===0&&<SkeletonCard dark={dark} count={4}/>}
                {!articlesLoading&&filtered.length===0&&(
                  <div className={`rounded-xl border py-12 px-6 text-center ${card}`}>
                    <div className="text-5xl md:text-6xl mb-3 opacity-60">{search ? "🔍" : "📭"}</div>
                    <p className={`text-base font-medium mb-1 ${dark?"text-gray-200":"text-gray-700"}`}>{search ? "검색 결과가 없습니다" : "게재된 글이 없습니다"}</p>
                    <p className={`text-xs md:text-sm mb-4 ${dark?"text-gray-500":"text-gray-400"}`}>
                      {search ? "다른 키워드로 검색해 보세요" : "조건을 바꿔서 다시 시도해 보세요"}
                    </p>
                    {(activeCategory!=="전체"||activeType!=="전체"||search)&&(
                      <button onClick={()=>{setActiveCat("전체");setActiveType("전체");setSearch("");}} style={{backgroundColor:SC}} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-sm font-medium hover:opacity-90 transition-opacity">
                        <RefreshCw size={13}/> 전체 보기
                      </button>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-5">
                  {filtered.slice(0,visibleCount).map(a=>(
                    <ArticleLink key={a.id} article={a} onOpen={openArticle}
                      className={`block cursor-pointer rounded-xl border overflow-hidden hover:shadow-xl hover:-translate-y-1 active:scale-[0.98] transition-all duration-200 group ${card} ${a.type==="칼럼"?"border-l-4 border-l-amber-400":""}`}>
                      <div className="relative overflow-hidden">
                        <ArticleImage image={a.image} category={a.category} title={a.title} className="w-full group-hover:scale-105 transition-transform duration-500 h-36 sm:h-40 md:h-44 lg:h-48"/>
                      </div>
                      <div className="p-3 md:p-4">
                        <div className="flex items-center justify-between mb-2 flex-wrap gap-1">
                          <div className="flex gap-1">
                            <span className={`text-xs text-white px-2 py-0.5 rounded-full ${typeColor[a.type]||"bg-gray-500"}`}>{a.type||"기사"}</span>
                            <span className={`text-xs text-white px-2 py-0.5 rounded-full ${catColor[a.category]||"bg-gray-500"}`}>{a.category}</span>
                          </div>
                          <span className="text-xs text-gray-400 flex items-center gap-1">{a.date} · <Eye size={10}/> {(a.views||0).toLocaleString()} · <BookOpen size={10}/> 읽는시간:{readingTime(a.body)}분</span>
                        </div>
                        <h3 className="font-semibold text-[15px] md:text-base leading-snug mb-1 line-clamp-2 group-hover:opacity-80 transition-opacity">{a.title}</h3>
                        {a.author&&<p className="text-xs text-amber-600 mb-0.5">✒️ {a.author}</p>}
                        <p className="text-xs text-gray-500 line-clamp-2">{a.summary||makeSummary(a.body)}</p>
                      </div>
                    </ArticleLink>
                  ))}
                </div>
                {filtered.length>visibleCount&&(
                  <div className="mt-6 text-center">
                    <button onClick={()=>setVisibleCount(n=>n+20)} style={{borderColor:accentText,color:accentText}}
                      className="px-6 py-2.5 rounded-full border-2 text-sm font-medium hover:opacity-80 transition-opacity">
                      더 보기 ({filtered.length-visibleCount}개 남음)
                    </button>
                  </div>
                )}
              </div>
              <aside className="md:w-64 lg:w-72 space-y-4 md:flex-shrink-0">
                <div className={`rounded-xl border p-4 lg:p-5 ${card}`}>
                  <h3 className="font-bold text-sm mb-3 flex items-center gap-1.5"><TrendingUp size={15} className="text-red-500"/> 가장 많이 본 뉴스</h3>
                  <ol className="space-y-2.5">
                    {topViewed.map((a,i)=>(
                      <li key={a.id}><ArticleLink article={a} onOpen={openArticle} className="cursor-pointer flex gap-2 items-start group">
                        <span className={`font-bold text-sm w-5 flex-shrink-0 ${i===0?"text-red-500":i===1?"text-orange-400":i===2?"text-yellow-500":"text-gray-400"}`}>{i+1}</span>
                        <div className="min-w-0"><span className="text-xs leading-snug group-hover:underline line-clamp-2">{a.title}</span>
                        {a.type==="칼럼"&&<span className="text-xs text-amber-500 block">✒️ 칼럼</span>}</div>
                      </ArticleLink></li>
                    ))}
                  </ol>
                </div>
                <SidebarInfo dark={dark} card={card}/>
                <div className={`rounded-xl border p-4 lg:p-5 ${card}`}>
                  <h3 className="font-bold text-sm mb-3">오리너구리 SNS</h3>
                  <div className="space-y-2">
                    {SNS.map(s=>(
                      s.href ? (
                        <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer"
                          className={`flex items-center gap-2 text-xs hover:underline transition-opacity hover:opacity-80 ${s.color}`}>{s.icon}{s.label} 팔로우</a>
                      ) : (
                        <span key={s.label} className={`flex items-center gap-2 text-xs cursor-not-allowed ${dark?"text-gray-500":"text-gray-400"}`}>
                          {s.icon}{s.label} <span className="text-[10px] italic opacity-70">(준비 중)</span>
                        </span>
                      )
                    ))}
                  </div>
                </div>
              </aside>
            </div>
          </div>
        )}
      </main>

      {page==="home"&&!selected&&(
        <section className="mt-8 md:mt-12 relative overflow-hidden" style={{backgroundColor:SCD}}>
          <div className="absolute inset-0 opacity-10 pointer-events-none" style={{backgroundImage:"radial-gradient(circle at 20% 50%, white 0%, transparent 50%), radial-gradient(circle at 80% 50%, white 0%, transparent 50%)"}}/>
          <div className="relative max-w-6xl mx-auto px-4 py-8 md:py-14 text-center">
            <h3 className="text-white text-lg md:text-2xl lg:text-3xl font-bold mb-1.5 md:mb-2 tracking-tight">📬 오리너구리 뉴스레터 구독</h3>
            <p className="text-green-200 text-xs md:text-base mb-4 md:mb-6 px-2">매주 목요일 아침 주요 소식을 이메일로 받아보세요.</p>
            {subscribed
              ?<p className="text-green-300 font-medium text-sm md:text-base">{
                subscribed==="already"?"✅ 이미 구독 중인 이메일입니다."
                :subscribed==="pending"?"📩 이미 확인 메일을 보냈습니다. 메일함(스팸함·프로모션 포함)에서 링크를 눌러주세요. 3분 뒤에도 못 받으셨다면 다시 신청해주세요."
                :"✅ 확인 메일을 보냈습니다! 메일의 링크를 누르면 구독이 완료됩니다. (안 보이면 스팸함도 확인해주세요)"}</p>
              :<div className="max-w-sm md:max-w-md mx-auto">
                <div className="flex flex-col sm:flex-row justify-center gap-2">
                  <input value={email} onChange={e=>setEmail(e.target.value)} type="email" placeholder="이메일 주소를 입력하세요" className="flex-1 px-4 py-2.5 md:py-3 rounded-lg text-sm md:text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-400 shadow-sm"/>
                  {/* 허니팟: 사람에겐 안 보이고 봇만 채움 → 서버가 차단 */}
                  <input id="cv_hp" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{position:'absolute',left:'-9999px',width:'1px',height:'1px',opacity:0}}/>
                  <AsyncButton onClick={async()=>{
                    if(!email){ setSubscribeErr("이메일을 입력해주세요."); return; }
                    setSubscribeErr("");
                    try{
                      const hp=(typeof document!=='undefined'&&document.getElementById('cv_hp')?.value)||"";
                      const r=await fetch("/api/subscribe",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,hp})});
                      if(r.ok){ const j=await r.json().catch(()=>({})); setSubscribed(j.already?"already":j.pending&&j.cooldown?"pending":true); }
                      else if(r.status===429){ setSubscribeErr("요청이 너무 많습니다. 잠시 후 다시 시도해주세요."); }
                      else { setSubscribeErr("구독 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요."); }
                    }catch{ setSubscribeErr("네트워크 오류로 구독에 실패했습니다."); }
                  }} busyLabel="구독 처리 중..." style={{backgroundColor:SC}} className="px-5 md:px-6 py-2.5 md:py-3 text-white rounded-lg text-sm md:text-base font-medium hover:opacity-90 border border-green-400 transition-opacity whitespace-nowrap flex items-center justify-center gap-1.5">구독하기</AsyncButton>
                </div>
                {subscribeErr&&<p className="text-red-300 text-xs md:text-sm mt-2 text-center">{subscribeErr}</p>}
              </div>
            }
          </div>
        </section>
      )}

      <footer className={`border-t ${dark?"border-gray-800 bg-gray-950":"border-gray-200 bg-white"}`}>
        <div className="max-w-6xl mx-auto px-4 py-6 md:py-10">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-6">
            <div>
              <p className="font-bold text-base md:text-lg mb-1" style={{color:accentText}}>📰 오리너구리</p>
              <p className="text-xs md:text-sm text-gray-500">표선고등학교 학생 언론사</p>
            </div>
            <div className="text-xs md:text-sm text-gray-500 space-y-1 md:text-right">
              <p>문의: <a href="mailto:psnewspaper01@gmail.com" className="hover:underline break-all">psnewspaper01@gmail.com</a></p>
              <div className="flex gap-3 md:justify-end pt-1">
                {SNS.map(s=>(
                  s.href ? (
                    <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" aria-label={s.label}
                      className={`${s.color} hover:opacity-70 transition-opacity`}>{s.icon}</a>
                  ) : (
                    <span key={s.label} aria-label={`${s.label} (준비 중)`} title="준비 중"
                      className={`cursor-not-allowed ${dark?"text-gray-600":"text-gray-300"}`}>{s.icon}</span>
                  )
                ))}
              </div>
            </div>
          </div>
          <div className={`mt-5 md:mt-7 pt-4 md:pt-5 text-center text-[11px] md:text-xs text-gray-400 border-t ${dark?"border-gray-800":"border-gray-100"}`}>
            © 2026 오리너구리. All rights reserved.
          </div>
        </div>
      </footer>

      {/* 모바일 기사 하단 액션 바 */}
      {page==="home"&&selected&&(()=>{
        const saved = bookmarks.includes(selected.id);
        const itemCls = `flex flex-col items-center justify-center gap-0.5 min-h-[56px] text-[11px] font-medium active:scale-95 transition-transform ${dark?"text-gray-300":"text-gray-600"}`;
        return (
          <nav aria-label="기사 도구" className={`md:hidden fixed bottom-0 inset-x-0 z-40 border-t pb-[env(safe-area-inset-bottom)] ${dark?"bg-gray-900/95 border-gray-800":"bg-white/95 border-gray-200"} backdrop-blur`}>
            <div className="grid grid-cols-4">
              <button onClick={closeArticle} className={itemCls}><ArrowLeft size={20}/> 목록</button>
              <button onClick={like.toggle} aria-pressed={like.liked} className={itemCls}>
                <Heart size={20} className={like.liked?"text-red-500":""} fill={like.liked?"currentColor":"none"}/>
                <span className={like.liked?"text-red-500":""}>{like.count>0?like.count:"좋아요"}</span>
              </button>
              <button onClick={()=>{ if(!user){ setShowLogin(true); return; } toggleBookmark(selected.id, !saved); }} aria-pressed={saved} className={itemCls}>
                {saved?<BookmarkCheck size={20} className="text-amber-500"/>:<Bookmark size={20}/>}
                <span className={saved?"text-amber-500":""}>{saved?"저장됨":"저장"}</span>
              </button>
              <button onClick={()=>shareArticle(selected)} className={itemCls}><Share2 size={20}/> 공유</button>
            </div>
          </nav>
        );
      })()}

      <SuggestionBox user={user} dark={dark} onRequireLogin={()=>setShowLogin(true)}
        onSessionExpired={handleStaffSessionExpired} raised={page==="home"&&!!selected}/>
    </div>
    </SCContext.Provider>
  );
}
