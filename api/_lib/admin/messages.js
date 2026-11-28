// 관리자 ↔ 기자 메시지(채팅).
//  - 관리자(스태프 토큰, admin): 기자별 대화 목록·대화 내용 조회, 기자 한 명 또는 전체 기자에게 발송
//  - 기자(회원 세션, reporter/columnist): 관리자와의 대화 조회, 관리자에게 발송
// 표(staff_messages, message_email_log)는 RLS로 막혀 있어 service_role로만 접근한다.
// 서버 함수 개수 제한(12개) 때문에 별도 함수가 아니라 /api/admin/messages 리소스로 둔다.
//
// 알림 메일: 관리자가 보낼 때 기자에게 메일을 보내되, 기자 한 명당 2주(14일)에 한 번만 보낸다.
import { createClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';
import { requireStaff } from '../staffToken.js';
import { resolvePrincipal } from '../principal.js';
import { writeAudit } from '../audit.js';
import { rateLimited } from '../rateLimit.js';
import { V } from '../validate.js';
import { BASE, escapeHtml } from '../ssr.js';

const REPORTER_ROLES = ['reporter', 'columnist'];
const EMAIL_INTERVAL_MS = 14 * 24 * 60 * 60 * 1000;
const HISTORY_LIMIT = 300;
const COLUMNS = 'id, reporter_id, sender, sender_name, body, broadcast, read_at, created_at';

export default async function handler(req, res) {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return res.status(500).json({ error: 'server not configured' });
  const svc = createClient(process.env.SUPABASE_URL, serviceKey, { auth: { persistSession: false } });

  const staff = requireStaff(req, ['admin']);
  if (staff) return adminHandler(req, res, svc, staff);

  const p = await resolvePrincipal(req, svc);
  if (p && p.kind === 'member' && REPORTER_ROLES.includes(p.role)) return reporterHandler(req, res, svc, p);

  return res.status(401).json({ error: 'unauthorized' });
}

// ───────────────────────── 관리자 ─────────────────────────
async function adminHandler(req, res, svc, staff) {
  const q = req.query || {};

  if (req.method === 'GET') {
    if (q.summary) {
      const { count, error } = await svc.from('staff_messages')
        .select('id', { count: 'exact', head: true })
        .eq('sender', 'reporter').is('read_at', null);
      if (error) return res.status(500).json({ error: 'load failed' });
      return res.status(200).json({ unread: count || 0 });
    }

    if (q.reporter === 'all') return res.status(200).json({ broadcasts: await loadBroadcasts(svc) });

    if (q.reporter) {
      const idv = V.uuid(q.reporter);
      if (!idv.ok) return res.status(400).json({ error: 'invalid reporter' });
      const messages = await loadThread(svc, idv.value);
      if (!messages) return res.status(500).json({ error: 'load failed' });
      await svc.from('staff_messages').update({ read_at: new Date().toISOString() })
        .eq('reporter_id', idv.value).eq('sender', 'reporter').is('read_at', null);
      return res.status(200).json({ messages });
    }

    return res.status(200).json({ conversations: await loadConversations(svc) });
  }

  if (req.method === 'POST') {
    const { to, body } = req.body || {};
    const bv = V.text(body, { max: 2000, field: '메시지' });
    if (!bv.ok) return res.status(400).json({ error: bv.error });

    let recipients;
    if (to === 'all') {
      const { data, error } = await svc.from('profiles')
        .select('id, display_name, email').in('role', REPORTER_ROLES);
      if (error) return res.status(500).json({ error: 'load failed' });
      recipients = data || [];
      if (!recipients.length) return res.status(400).json({ error: '메시지를 받을 기자가 없습니다.' });
    } else {
      const idv = V.uuid(to);
      if (!idv.ok) return res.status(400).json({ error: 'invalid recipient' });
      const { data } = await svc.from('profiles')
        .select('id, display_name, email, role').eq('id', idv.value).maybeSingle();
      if (!data || !REPORTER_ROLES.includes(data.role)) return res.status(404).json({ error: '기자를 찾을 수 없습니다.' });
      recipients = [data];
    }

    const broadcast = to === 'all';
    const rows = recipients.map((r) => ({
      reporter_id: r.id, sender: 'admin', sender_name: staff.name || '관리자', body: bv.value, broadcast,
    }));
    const { data: inserted, error } = await svc.from('staff_messages').insert(rows).select(COLUMNS);
    if (error) return res.status(500).json({ error: 'send failed' });

    await writeAudit(svc, {
      actor: staff, action: 'message.send', targetTable: 'staff_messages',
      targetId: broadcast ? 'all' : recipients[0].id, detail: { recipients: recipients.length }, req,
    });
    const emailed = await notifyByEmail(svc, recipients);

    return res.status(200).json({ ok: true, sent: inserted.length, emailed, message: inserted[0] });
  }

  return res.status(405).end();
}

// 기자 목록 + 각 대화의 마지막 메시지·안 읽은 수(기자가 보낸 것 중 관리자가 안 읽은 것).
async function loadConversations(svc) {
  const [{ data: reporters }, { data: recent }, { data: unread }] = await Promise.all([
    svc.from('profiles').select('id, display_name, role').in('role', REPORTER_ROLES),
    svc.from('staff_messages').select('reporter_id, sender, body, broadcast, created_at')
      .order('created_at', { ascending: false }).limit(1000),
    svc.from('staff_messages').select('reporter_id').eq('sender', 'reporter').is('read_at', null),
  ]);
  const last = new Map();
  for (const m of recent || []) if (!last.has(m.reporter_id)) last.set(m.reporter_id, m);
  const unreadBy = new Map();
  for (const m of unread || []) unreadBy.set(m.reporter_id, (unreadBy.get(m.reporter_id) || 0) + 1);

  return (reporters || [])
    .map((r) => ({
      id: r.id, name: r.display_name || '기자', role: r.role,
      last: last.get(r.id) || null, unread: unreadBy.get(r.id) || 0,
    }))
    .sort((a, b) => {
      const ta = a.last ? Date.parse(a.last.created_at) : 0;
      const tb = b.last ? Date.parse(b.last.created_at) : 0;
      return tb - ta || a.name.localeCompare(b.name, 'ko');
    });
}

// 전체 발송 기록: 기자마다 한 줄씩 저장되므로 같은 시각·같은 내용끼리 묶어 읽음 수를 센다.
async function loadBroadcasts(svc) {
  const { data } = await svc.from('staff_messages').select('body, sender_name, read_at, created_at')
    .eq('sender', 'admin').eq('broadcast', true)
    .order('created_at', { ascending: false }).limit(2000);
  const groups = new Map();
  for (const m of data || []) {
    const key = `${m.created_at}|${m.body}`;
    const g = groups.get(key) || { body: m.body, sender_name: m.sender_name, created_at: m.created_at, total: 0, read: 0 };
    g.total += 1;
    if (m.read_at) g.read += 1;
    groups.set(key, g);
  }
  return [...groups.values()].slice(0, 100).reverse();
}

async function loadThread(svc, reporterId) {
  const { data, error } = await svc.from('staff_messages').select(COLUMNS)
    .eq('reporter_id', reporterId).order('created_at', { ascending: false }).limit(HISTORY_LIMIT);
  if (error) return null;
  return (data || []).reverse();
}

// ───────────────────────── 기자 ─────────────────────────
async function reporterHandler(req, res, svc, p) {
  if (req.method === 'GET') {
    if ((req.query || {}).summary) {
      const { count, error } = await svc.from('staff_messages')
        .select('id', { count: 'exact', head: true })
        .eq('reporter_id', p.id).eq('sender', 'admin').is('read_at', null);
      if (error) return res.status(500).json({ error: 'load failed' });
      return res.status(200).json({ unread: count || 0 });
    }
    const messages = await loadThread(svc, p.id);
    if (!messages) return res.status(500).json({ error: 'load failed' });
    await svc.from('staff_messages').update({ read_at: new Date().toISOString() })
      .eq('reporter_id', p.id).eq('sender', 'admin').is('read_at', null);
    return res.status(200).json({ messages });
  }

  if (req.method === 'POST') {
    if (await rateLimited(svc, { key: `message:${p.id}`, max: 20, windowSeconds: 600 }))
      return res.status(429).json({ error: '메시지를 너무 자주 보냈습니다. 잠시 후 다시 시도해 주세요.' });
    const bv = V.text((req.body || {}).body, { max: 2000, field: '메시지' });
    if (!bv.ok) return res.status(400).json({ error: bv.error });
    const { data, error } = await svc.from('staff_messages')
      .insert({ reporter_id: p.id, sender: 'reporter', sender_name: p.name, body: bv.value })
      .select(COLUMNS).single();
    if (error) return res.status(500).json({ error: 'send failed' });
    return res.status(200).json({ ok: true, message: data });
  }

  return res.status(405).end();
}

// ───────────────────────── 알림 메일 ─────────────────────────
// 기자 한 명당 14일에 한 번만 보낸다. 발송 권한을 DB에서 원자적으로 '선점'한 기자에게만 보내므로
// 동시에 여러 메시지를 보내도 중복 발송되지 않는다. 실패해도 메시지 발송 자체는 막지 않는다.
export async function claimEmailSlot(svc, reporterId) {
  const now = new Date();
  const ins = await svc.from('message_email_log')
    .upsert({ reporter_id: reporterId, last_sent_at: now.toISOString() }, { onConflict: 'reporter_id', ignoreDuplicates: true })
    .select('reporter_id');
  if (ins.data?.length) return true;
  const cutoff = new Date(now.getTime() - EMAIL_INTERVAL_MS).toISOString();
  const up = await svc.from('message_email_log')
    .update({ last_sent_at: now.toISOString() })
    .eq('reporter_id', reporterId).lt('last_sent_at', cutoff)
    .select('reporter_id');
  return !!up.data?.length;
}

async function notifyByEmail(svc, recipients) {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) return 0;
  try {
    const withEmail = recipients.filter((r) => r.email);
    const claimed = await Promise.all(withEmail.map((r) => claimEmailSlot(svc, r.id)));
    const targets = withEmail.filter((_, i) => claimed[i]);
    if (!targets.length) return 0;

    const t = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
    });
    const single = targets.length === 1;
    try {
      await t.sendMail({
        from: `오리너구리 <${process.env.GMAIL_USER}>`,
        to: single ? targets[0].email : process.env.GMAIL_USER,
        ...(single ? {} : { bcc: targets.map((r) => r.email) }),
        subject: '[오리너구리] 관리자가 새 메시지를 보냈습니다',
        html: emailHtml(single ? targets[0].display_name : null),
      });
    } catch (e) {
      // 발송 실패 → 선점 기록을 지워 다음 메시지 때 다시 시도되게 한다
      // (선점 전 기록은 없었거나 14일 이상 지난 것이므로 지워도 제한이 풀리는 것 외엔 영향 없음).
      await svc.from('message_email_log').delete().in('reporter_id', targets.map((r) => r.id));
      console.error('[messages] 알림 메일 실패:', e?.message);
      return 0;
    }
    return targets.length;
  } catch (e) {
    console.error('[messages] 알림 처리 실패:', e?.message);
    return 0;
  }
}

function emailHtml(name) {
  const hello = name ? `${escapeHtml(name)} 기자님, 안녕하세요.` : '기자님, 안녕하세요.';
  return `<div style="font-family:system-ui,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#1f2937">
  <h1 style="font-size:20px;color:#1a6b3c;margin:0 0 16px">📰 오리너구리</h1>
  <p style="font-size:15px;line-height:1.7;margin:0 0 12px">${hello}<br/>관리자가 새 메시지를 보냈습니다.</p>
  <p style="font-size:15px;line-height:1.7;margin:0 0 20px">사이트에 로그인한 뒤 <strong>마이페이지 → 메시지</strong>에서 확인해 주세요.</p>
  <p style="margin:0 0 24px"><a href="${BASE}/" style="display:inline-block;background:#1a6b3c;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">오리너구리 바로가기</a></p>
  <p style="font-size:12px;color:#6b7280;line-height:1.6;margin:0">알림 메일은 2주에 한 번만 보내 드립니다. 그 사이에 온 메시지는 사이트에서 확인해 주세요.</p>
</div>`;
}
