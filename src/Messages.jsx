// 관리자 ↔ 기자 메시지(채팅) 화면.
//  - AdminMessages   : 관리자 메뉴의 '기자 메시지' 탭 (기자별 대화 + 전체 기자 공지)
//  - ReporterMessages: 기자 마이페이지의 '메시지' 탭 (관리자와의 대화)
//  - useUnreadMessages: 머리글 배지용 안 읽은 메시지 수(1분마다 갱신)
// 서버: /api/admin/messages (관리자는 HttpOnly 쿠키, 기자는 Supabase 세션 헤더로 인증)
import { useState, useEffect, useRef, useCallback } from "react";
import { Send, ArrowLeft, Megaphone, RefreshCw, MessageCircle } from "lucide-react";

const SC = "#1a6b3c";
const POLL_THREAD_MS = 15000;
const POLL_BADGE_MS = 60000;
const MAX_LEN = 2000;

async function callApi(query = "", { method = "GET", body, headers = {} } = {}) {
  const res = await fetch(`/api/admin/messages${query}`, {
    method,
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = {};
  try { json = await res.json(); } catch {}
  if (!res.ok) {
    const e = new Error(json.error || `요청 실패 (HTTP ${res.status})`);
    e.status = res.status;
    throw e;
  }
  return json;
}

const pad = (n) => String(n).padStart(2, "0");
function timeLabel(iso) {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function dateLabel(iso) {
  const d = new Date(iso);
  const days = ["일", "월", "화", "수", "목", "금", "토"];
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${days[d.getDay()]})`;
}
function shortWhen(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  return d.toDateString() === now.toDateString() ? timeLabel(iso) : `${d.getMonth() + 1}/${d.getDate()}`;
}

// 문서가 보이는 동안만 주기적으로 fn을 실행한다.
function usePolling(fn, ms, enabled = true) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!enabled) return;
    const tick = () => { if (document.visibilityState === "visible") ref.current(); };
    const id = setInterval(tick, ms);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, [ms, enabled]);
}

// 부모가 매번 새로 만드는 함수를 넘겨도 효과(effect)가 다시 돌지 않도록 최신 값만 참조로 보관한다.
function useLatest(value) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/* ── 말풍선 목록 ── */
function ChatBubbles({ messages, me, dark, emptyText }) {
  const endRef = useRef(null);
  const lastId = messages.length ? messages[messages.length - 1].id ?? messages[messages.length - 1].created_at : null;
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [lastId]);

  if (!messages.length) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center text-sm text-gray-400 p-8">
        <MessageCircle size={32} className="mb-2 opacity-50" />
        {emptyText}
      </div>
    );
  }

  let prevDate = "";
  return (
    <div className="flex-1 overflow-y-auto p-3 md:p-4 space-y-2">
      {messages.map((m, i) => {
        const mine = m.sender === me;
        const day = dateLabel(m.created_at);
        const showDay = day !== prevDate;
        prevDate = day;
        return (
          <div key={m.id ?? `${m.created_at}-${i}`}>
            {showDay && (
              <div className="flex justify-center my-3">
                <span className={`text-[11px] px-3 py-0.5 rounded-full ${dark ? "bg-gray-800 text-gray-400" : "bg-gray-100 text-gray-500"}`}>{day}</span>
              </div>
            )}
            <div className={`flex items-end gap-1.5 ${mine ? "justify-end" : "justify-start"}`}>
              {mine && (
                <div className="text-[10px] text-gray-400 text-right leading-tight flex-shrink-0">
                  {m.readLabel && <div style={{ color: m.read_at || m.readStrong ? SC : undefined }}>{m.readLabel}</div>}
                  <div>{timeLabel(m.created_at)}</div>
                </div>
              )}
              <div className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                mine ? "text-white rounded-br-md" : dark ? "bg-gray-800 text-gray-100 rounded-bl-md" : "bg-gray-100 text-gray-900 rounded-bl-md"
              }`} style={mine ? { backgroundColor: SC } : undefined}>
                {m.broadcast && (
                  <div className={`flex items-center gap-1 text-[11px] font-semibold mb-0.5 ${mine ? "text-green-100" : "text-amber-600"}`}>
                    <Megaphone size={11} /> 전체 공지
                  </div>
                )}
                {m.body}
              </div>
              {!mine && <div className="text-[10px] text-gray-400 flex-shrink-0">{timeLabel(m.created_at)}</div>}
            </div>
          </div>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}

/* ── 입력창: 엔터로 보내기, 쉬프트+엔터로 줄바꿈 ── */
function ChatComposer({ onSend, dark, placeholder }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const submit = async () => {
    const body = text.trim();
    if (!body || busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try { if (await onSend(body)) setText(""); }
    finally { busyRef.current = false; setBusy(false); }
  };
  return (
    <div className={`border-t p-2 md:p-3 flex items-end gap-2 ${dark ? "border-gray-800" : "border-gray-200"}`}>
      <div className="flex-1">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, MAX_LEN))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
          }}
          rows={2}
          placeholder={placeholder}
          aria-label="메시지 입력"
          className={`w-full resize-none rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-green-600/40 ${
            dark ? "bg-gray-800 border-gray-700 text-gray-100 placeholder-gray-500" : "bg-white border-gray-300 text-gray-900"
          }`}
        />
        {text.length > MAX_LEN - 200 && <p className="text-[11px] text-gray-400 text-right">{text.length}/{MAX_LEN}</p>}
      </div>
      <button
        onClick={submit}
        disabled={busy || !text.trim()}
        aria-label="보내기"
        style={{ backgroundColor: SC }}
        className="flex items-center gap-1 px-3 md:px-4 py-2 mb-1.5 rounded-xl text-white text-sm font-medium disabled:opacity-40 flex-shrink-0"
      >
        {busy ? <RefreshCw size={14} className="animate-spin" /> : <Send size={14} />}
        <span className="hidden sm:inline">보내기</span>
      </button>
    </div>
  );
}

/* ── 기자: 관리자와의 대화 ── */
export function ReporterMessages({ dark, card, getAuthHeaders, onRead }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const authRef = useLatest(getAuthHeaders);
  const onReadRef = useLatest(onRead);

  const load = useCallback(async () => {
    try {
      const { messages: list } = await callApi("", { headers: await authRef.current() });
      setMessages(list || []);
      setError("");
      onReadRef.current?.();
    } catch (e) {
      setError(e.status === 401 ? "로그인이 만료되었습니다. 다시 로그인해 주세요." : "메시지를 불러오지 못했습니다.");
    } finally { setLoading(false); }
  }, [authRef, onReadRef]);

  useEffect(() => { load(); }, [load]);
  usePolling(load, POLL_THREAD_MS);

  const send = async (body) => {
    try {
      const { message } = await callApi("", { method: "POST", body: { body }, headers: await authRef.current() });
      setMessages((prev) => [...prev, message]);
      return true;
    } catch (e) { alert(e.message); return false; }
  };

  return (
    <div className={`rounded-xl border flex flex-col h-[60vh] min-h-[380px] ${card}`}>
      <div className={`px-4 py-3 border-b text-sm font-semibold flex items-center gap-2 ${dark ? "border-gray-800" : "border-gray-200"}`}>
        <MessageCircle size={15} style={{ color: dark ? "#4ade80" : SC }} /> 관리자와의 대화
      </div>
      {loading ? (
        <div className="flex-1 flex items-center justify-center text-sm text-gray-400"><RefreshCw size={16} className="animate-spin mr-2" /> 불러오는 중...</div>
      ) : error ? (
        <div className="flex-1 flex items-center justify-center text-sm text-red-500 p-6 text-center">{error}</div>
      ) : (
        <ChatBubbles
          messages={messages.map((m) => (m.sender === "reporter" ? { ...m, readLabel: m.read_at ? "읽음" : "" } : m))}
          me="reporter" dark={dark}
          emptyText={<>아직 주고받은 메시지가 없습니다.<br />관리자에게 궁금한 점을 보내 보세요.</>}
        />
      )}
      <ChatComposer onSend={send} dark={dark} placeholder="관리자에게 보낼 메시지 (엔터: 보내기, 쉬프트+엔터: 줄바꿈)" />
    </div>
  );
}

/* ── 관리자: 기자별 대화 + 전체 공지 ── */
export function AdminMessages({ dark, card, onSessionExpired, onRead }) {
  const [conversations, setConversations] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [selected, setSelected] = useState(null); // null | "all" | 기자 id
  const [messages, setMessages] = useState([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const selectedRef = useRef(null);
  selectedRef.current = selected;
  const expiredRef = useLatest(onSessionExpired);
  const onReadRef = useLatest(onRead);

  const handleError = useCallback((e) => {
    if (e.status === 401) { expiredRef.current?.(); return; }
    console.error("[messages]", e.message);
  }, [expiredRef]);

  const loadList = useCallback(async () => {
    try {
      const { conversations: list } = await callApi();
      setConversations(list || []);
    } catch (e) { handleError(e); }
    finally { setListLoading(false); }
  }, [handleError]);

  const loadThread = useCallback(async (target) => {
    if (!target) return;
    try {
      const json = await callApi(`?reporter=${encodeURIComponent(target)}`);
      if (selectedRef.current !== target) return; // 그 사이 다른 대화로 옮겼으면 무시
      setMessages(target === "all" ? (json.broadcasts || []) : (json.messages || []));
      if (target !== "all") {
        setConversations((prev) => prev.map((c) => (c.id === target ? { ...c, unread: 0 } : c)));
        onReadRef.current?.();
      }
    } catch (e) { handleError(e); }
    finally { setThreadLoading(false); }
  }, [handleError, onReadRef]);

  useEffect(() => { loadList(); }, [loadList]);
  usePolling(() => { loadList(); loadThread(selectedRef.current); }, POLL_THREAD_MS);

  const open = (target) => {
    setSelected(target);
    setMessages([]);
    setThreadLoading(true);
    loadThread(target);
  };

  const send = async (body) => {
    const target = selected;
    if (target === "all" && !confirm(`기자 ${conversations.length}명 모두에게 이 메시지를 보낼까요?`)) return false;
    try {
      const json = await callApi("", { method: "POST", body: { to: target, body } });
      if (target === "all") {
        setMessages((prev) => [...prev, { body, created_at: json.message.created_at, total: json.sent, read: 0, broadcast: true }]);
      } else {
        setMessages((prev) => [...prev, json.message]);
      }
      if (json.emailed > 0) {
        // 알림 메일이 나간 경우만 짧게 알린다(2주 제한 때문에 매번 나가지 않음).
        setTimeout(() => alert(`보냈습니다. 기자 ${json.emailed}명에게 알림 메일도 발송했습니다.`), 0);
      }
      loadList();
      return true;
    } catch (e) {
      if (e.status === 401) { expiredRef.current?.(); return false; }
      alert(e.message);
      return false;
    }
  };

  const current = conversations.find((c) => c.id === selected);
  const border = dark ? "border-gray-800" : "border-gray-200";
  const hover = dark ? "hover:bg-gray-800" : "hover:bg-gray-50";
  const activeBg = dark ? "bg-gray-800" : "bg-green-50";

  const list = (
    <div className={`flex flex-col min-h-0 ${selected ? "hidden md:flex" : "flex"} md:border-r ${border}`}>
      <button onClick={() => open("all")}
        className={`flex items-center gap-2 px-4 py-3 text-left border-b ${border} ${selected === "all" ? activeBg : hover}`}>
        <span className="w-9 h-9 rounded-full bg-amber-500 text-white flex items-center justify-center flex-shrink-0"><Megaphone size={16} /></span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold">전체 기자에게</span>
          <span className="block text-xs text-gray-400">기자 {conversations.length}명 모두에게 공지</span>
        </span>
      </button>
      <div className="overflow-y-auto flex-1">
        {listLoading ? (
          <p className="text-sm text-gray-400 p-4">불러오는 중...</p>
        ) : conversations.length === 0 ? (
          <p className="text-sm text-gray-400 p-4">승인된 기자가 없습니다.</p>
        ) : conversations.map((c) => (
          <button key={c.id} onClick={() => open(c.id)}
            className={`w-full flex items-center gap-2 px-4 py-3 text-left border-b ${border} ${selected === c.id ? activeBg : hover}`}>
            <span className="w-9 h-9 rounded-full text-white font-bold text-sm flex items-center justify-center flex-shrink-0" style={{ backgroundColor: SC }}>{c.name?.[0] || "?"}</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold truncate">{c.name}<span className="ml-1 text-[11px] font-normal text-gray-400">{c.role === "columnist" ? "칼럼니스트" : "기자"}</span></span>
                <span className="text-[11px] text-gray-400 flex-shrink-0">{shortWhen(c.last?.created_at)}</span>
              </span>
              <span className="flex items-center justify-between gap-2">
                <span className="text-xs text-gray-400 truncate">
                  {c.last ? `${c.last.sender === "admin" ? "나: " : ""}${c.last.body}` : "대화 없음"}
                </span>
                {c.unread > 0 && <span className="bg-red-500 text-white rounded-full px-1.5 text-[10px] font-semibold flex-shrink-0">{c.unread}</span>}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );

  const thread = selected ? (
    <div className="flex flex-col min-h-0">
      <div className={`px-3 md:px-4 py-3 border-b flex items-center gap-2 text-sm font-semibold ${border}`}>
        <button onClick={() => setSelected(null)} className="md:hidden p-1 -ml-1" aria-label="대화 목록으로"><ArrowLeft size={16} /></button>
        {selected === "all" ? <><Megaphone size={15} className="text-amber-500" /> 전체 기자 공지</> : <>{current?.name || "기자"}와의 대화</>}
      </div>
      {threadLoading ? (
        <div className="flex-1 flex items-center justify-center text-sm text-gray-400"><RefreshCw size={16} className="animate-spin mr-2" /> 불러오는 중...</div>
      ) : (
        <ChatBubbles
          me="admin" dark={dark}
          messages={selected === "all"
            ? messages.map((b, i) => ({ ...b, id: `b${i}`, sender: "admin", broadcast: false, readLabel: `${b.read}/${b.total}명 읽음`, readStrong: b.read === b.total }))
            : messages.map((m) => (m.sender === "admin" ? { ...m, readLabel: m.read_at ? "읽음" : "안 읽음" } : m))}
          emptyText={selected === "all" ? "아직 보낸 전체 공지가 없습니다." : "아직 주고받은 메시지가 없습니다."}
        />
      )}
      <ChatComposer onSend={send} dark={dark}
        placeholder={selected === "all" ? "전체 기자에게 보낼 공지 (엔터: 보내기)" : "기자에게 보낼 메시지 (엔터: 보내기, 쉬프트+엔터: 줄바꿈)"} />
    </div>
  ) : (
    <div className="hidden md:flex flex-col items-center justify-center text-sm text-gray-400 p-8 text-center">
      <MessageCircle size={32} className="mb-2 opacity-50" />
      왼쪽에서 대화할 기자를 고르거나<br />'전체 기자에게'를 눌러 공지를 보내세요.
    </div>
  );

  return (
    <div className={`rounded-xl border overflow-hidden grid md:grid-cols-[280px_1fr] h-[70vh] min-h-[420px] ${card}`}>
      {list}
      {thread}
    </div>
  );
}

/* ── 안 읽은 메시지 수 (머리글 배지) ── */
// kind: "admin" | "reporter" | null(해당 없음)
export function useUnreadMessages(kind, getAuthHeaders) {
  const [unread, setUnread] = useState(0);
  const authRef = useLatest(getAuthHeaders);
  const refresh = useCallback(async () => {
    if (!kind) { setUnread(0); return; }
    try {
      const headers = kind === "reporter" ? await authRef.current() : {};
      const { unread: n } = await callApi("?summary=1", { headers });
      setUnread(n || 0);
    } catch { /* 배지는 실패해도 조용히 무시 */ }
  }, [kind, authRef]);
  useEffect(() => { refresh(); }, [refresh]);
  usePolling(refresh, POLL_BADGE_MS, !!kind);
  return [unread, refresh];
}
