import { useEffect, useRef, useState } from 'react';
import * as api from './api';
import { messagesFrom } from './model';
import { object, textOf, type Message, type Row, type Snapshot } from './types';
import { blankDrafts, clearDraftStorage, completeDraft, gameScope, pendingRequest, readDrafts, savePendingRequest, writeDrafts, readPreferences, savePreferences, type Preferences } from './composer';

export type Target = 'gm' | 'mina';
export interface PendingTurn { id: string; text: string; target: Target; started: number; stage: string; stageStarted: number; route: string }
const empty: Snapshot = { state: {} };
const FAILED = ['gm_unavailable', 'gm_output_rejected'];

/** All server I/O and conversation state. UI components only render what this returns. */
export function useGame() {
  const [needsLogin, setNeedsLogin] = useState(false), [sessionEnabled, setSessionEnabled] = useState(false), [loginError, setLoginError] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot>(empty), [messages, setMessages] = useState<Message[]>([]);
  const [connected, setConnected] = useState(false), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [input, setInput] = useState(''), [recipient, setRecipient] = useState<Target>('gm');
  const [pendingTurn, setPendingTurn] = useState<PendingTurn | null>(null), [uncertain, setUncertain] = useState(false);
  const [editing, setEditing] = useState<{ turnId: number; text: string; revision: string } | null>(null);
  const [preferences, setPreferences] = useState<Preferences>(readPreferences);
  const locked = useRef(false), generation = useRef(0), operation = useRef(false), abort = useRef<AbortController | null>(null);
  const drafts = useRef(blankDrafts()), scope = useRef(''), recipientRef = useRef<Target>('gm'), lastAttempt = useRef('');
  const snapshotRef = useRef(snapshot); snapshotRef.current = snapshot;

  const persistDrafts = () => { try { writeDrafts(sessionStorage, scope.current || 'awaiting-state', drafts.current); } catch { /* storage unavailable */ } };
  function editInput(value: string) { const d = drafts.current[recipientRef.current]; drafts.current[recipientRef.current] = { ...d, text: value, revision: d.revision + 1 }; setInput(value); persistDrafts(); }
  function chooseRecipient(value: Target) { recipientRef.current = value; setRecipient(value); setInput(drafts.current[value].text); }
  function fillDraft(value: string, target: Target = recipientRef.current) { chooseRecipient(target); editInput(value); }
  function clearPending() { try { savePendingRequest(sessionStorage, scope.current, ''); } catch { /* ignore */ } setUncertain(false); }
  function resetDrafts() { setEditing(null); try { clearDraftStorage(sessionStorage); } catch { /* ignore */ } drafts.current = blankDrafts(); setInput(''); scope.current = ''; setUncertain(false); }
  function updatePreference(key: keyof Preferences, value: boolean) { setPreferences(p => { const next = { ...p, [key]: value }; savePreferences(next); return next; }); }
  const vibrate = () => { if (preferences.feedback) try { navigator.vibrate?.(18); } catch { /* ignore */ } };

  function requireLogin() {
    locked.current = true; generation.current++; abort.current?.abort();
    setNeedsLogin(true); setSessionEnabled(true); setConnected(false); setEditing(null); setSnapshot(empty); setMessages([]); setError(''); setNotice('');
  }

  async function refresh(syncMessages = false) {
    const gen = generation.current;
    let data: Snapshot;
    try { data = await api.getSnapshot(); } catch (e) { setConnected(false); throw e; }
    if (locked.current || gen !== generation.current) throw new api.AuthError();
    const nextScope = gameScope(data);
    if (scope.current !== nextScope) {
      let restored = blankDrafts();
      try { restored = readDrafts(sessionStorage, nextScope); } catch { /* ignore */ }
      if (!scope.current) for (const t of ['gm', 'mina'] as const) if (drafts.current[t].text) restored[t] = drafts.current[t];
      scope.current = nextScope; drafts.current = restored; setInput(restored[recipientRef.current].text); persistDrafts();
      try {
        sessionStorage.removeItem('dealsoul-draft:awaiting-state');
        const interrupted = pendingRequest(sessionStorage, nextScope);
        if (interrupted) { lastAttempt.current = interrupted; setUncertain(true); setError('前回の送信中に画面が閉じられました。「状態を確認」を押してから続けてください。'); }
      } catch { /* ignore */ }
    }
    setSnapshot(data); setConnected(true);
    if (syncMessages && data.turns) setMessages(messagesFrom(data.turns));
    return data;
  }

  useEffect(() => {
    try { drafts.current = readDrafts(sessionStorage, 'awaiting-state'); setInput(drafts.current.gm.text); } catch { /* ignore */ }
    const unsubscribe = api.onUnauthorized(requireLogin);
    refresh(true)
      .then(async () => { const s = await api.sessionStatus(); if (!locked.current) setSessionEnabled(s?.authenticated === true); })
      .catch(e => { setConnected(false); if (!(e instanceof api.AuthError)) setError(e.message); })
      .finally(() => setLoading(false));
    const offline = () => { setConnected(false); setNotice('オフラインです。接続が戻ったら「状態を確認」を押してください。'); };
    window.addEventListener('offline', offline);
    return () => { unsubscribe(); abort.current?.abort(); window.removeEventListener('offline', offline); };
  }, []);

  async function signIn(token: string) {
    if (operation.current) return;
    operation.current = true; setBusy(true); setLoginError('');
    try { await api.login(token); locked.current = false; generation.current++; await refresh(true); setNeedsLogin(false); setSessionEnabled(true); }
    catch (e) { setLoginError(e instanceof api.AuthError ? 'ログインできませんでした。トークンを確認してください。' : e instanceof Error ? e.message : 'ログインできませんでした。'); }
    finally { operation.current = false; setBusy(false); }
  }

  /** Runs a non-turn operation exclusively; errors become a banner. */
  async function action(fn: () => Promise<void>) {
    if (operation.current) return false;
    operation.current = true; setBusy(true); setError(''); setNotice('');
    try { await fn(); return true; }
    catch (e) { if (!locked.current) setError(e instanceof TypeError ? '通信に失敗しました。処理が確定した可能性があります。「状態を確認」を押してください。' : e instanceof Error ? e.message : '処理に失敗しました。'); return false; }
    finally { operation.current = false; setBusy(false); }
  }

  async function check() { await action(async () => { await refresh(true); clearPending(); setNotice('最新の記録を読み込みました。'); }); }

  const canSend = connected && !busy && !uncertain && !locked.current;

  async function send(explicit?: string, target: Target = recipientRef.current, replacement?: { turn_id: number; edit_input?: string }) {
    const submitted = { ...drafts.current[target] };
    const message = (explicit ?? submitted.text).trim();
    if (navigator.onLine === false || !message || operation.current || locked.current || !connected || uncertain) return;
    operation.current = true; setBusy(true); setError(''); setNotice('');
    lastAttempt.current = message;
    try { savePendingRequest(sessionStorage, scope.current, message); } catch { /* ignore */ }
    const id = crypto.randomUUID(), controller = new AbortController(), gen = generation.current;
    abort.current = controller;
    let route: string = target === 'mina' || message.startsWith('ミナ') || message === 'タイム' ? 'mina' : 'gm';
    setPendingTurn({ id, text: message, target, started: Date.now(), stage: '送信中', stageStarted: Date.now(), route });
    let gotState = false, reconciled: Snapshot | undefined;
    const pending: Message[] = [];
    const before = snapshotRef.current;
    setMessages(m => [...m, { id: `${id}-p`, speaker: 'あなた', text: message, kind: 'player' }]);
    const stage = (s: string) => setPendingTurn(p => p ? { ...p, stage: s, stageStarted: Date.now(), route } : p);
    try {
      await api.turn({ input: message, target: message === 'タイム' ? 'mina' : target, expected_revision: before.state.revision, ...(replacement || {}) }, controller.signal, (event, data) => {
        if (locked.current || controller.signal.aborted || gen !== generation.current) return;
        if (event === 'error' || data.error) throw new Error(textOf(data.error || data.message));
        if (event === 'queued') return stage('順番待ち');
        if (event === 'turn') { route = data.route || route; return stage('考え中'); }
        if (event === 'reset') { const had = pending.length > 0; pending.length = 0; setMessages(m => m.filter(x => !x.id.startsWith(`${id}-n`))); if (had) stage('書き直し中'); return; }
        if (event === 'state') { const next = api.normalize(data); if (data.reconciled) reconciled = next; setSnapshot(next); setConnected(true); gotState = true; return; }
        if (event === 'committed') {
          pending.length = 0; route = data.route || route;
          if (data.narration) pending.push({ id: `${id}-n`, speaker: route === 'mina' ? 'ミナ' : '語り手', kind: route === 'mina' ? 'mina' : 'narration', text: data.narration });
        } else if (event === 'narration') {
          stage('語り中');
          const key = `${id}-n`, existing = pending.find(m => m.id === key);
          if (existing) existing.text += data.delta || '';
          else pending.push({ id: key, speaker: route === 'mina' ? 'ミナ' : '語り手', text: data.delta || '', provisional: true, kind: route === 'mina' ? 'mina' : 'narration' });
        } else if (event === 'dialogue') {
          for (const d of data.dialogue || []) pending.push({ id: `${id}-d${pending.length}`, speaker: d.speaker_id || d.speaker, text: d.text, lang: d.lang, kind: 'npc' });
        } else if (event === 'automatic') {
          pending.push(...messagesFrom([{ response: data }]).map((m, i) => ({ ...m, id: `${id}-a${pending.length}-${i}` })));
        } else if (event === 'result') {
          const result = object(data.result || data);
          pending.push(...messagesFrom([{ response: result }]).map((m, i) => ({ ...m, id: `${id}-r${i}` })));
          if (result.state) { setSnapshot(api.normalize(result)); gotState = true; setConnected(true); }
        }
        setMessages(m => [...m.filter(x => !/-(n|d\d+|r\d+|a\d+-\d+)$/.test(x.id) || !x.id.startsWith(id)), ...pending.map(x => ({ ...x }))]);
      });
      if (controller.signal.aborted) throw new DOMException('表示を停止しました', 'AbortError');
      if (!gotState) throw new Error('応答が途中で終了しました。');
      const current = reconciled ?? await refresh();
      if (gen !== generation.current || locked.current) return;
      setMessages(messagesFrom(current.turns || []));
      if (!explicit) { drafts.current[target] = completeDraft(drafts.current[target], submitted, false); persistDrafts(); if (recipientRef.current === target) setInput(drafts.current[target].text); }
      if (replacement) setEditing(null);
      clearPending(); vibrate();
    } catch (e) {
      setUncertain(true);
      if (locked.current) return;
      setError(e instanceof DOMException && e.name === 'AbortError'
        ? '表示を停止しました（サーバー側の処理は続いている可能性があります）。「状態を確認」で結果を確かめてください。'
        : `${e instanceof Error ? e.message : '応答を取得できませんでした。'} 入力内容は残っています。「状態を確認」を押してから続けてください。`);
    } finally {
      operation.current = false; setBusy(false); abort.current = null; setPendingTurn(null);
    }
  }

  function replay(turnId: number, text?: string) {
    if (operation.current || busy || uncertain || !connected) return;
    const row = snapshot.turns?.find(t => t.id === turnId);
    if (!row?.can_rollback) return;
    const later = snapshot.turns?.some(t => t.id > turnId && !object(t.response).warnings?.some((w: string) => FAILED.includes(w)));
    if ((text !== undefined || later) && !window.confirm('この発言の直前まで時間を巻き戻してやり直します。これ以降の会話と、お金・時間・場所などの変化はすべて消えます。続けますか？')) return;
    void send(text ?? row.input, 'gm', { turn_id: turnId, ...(text === undefined ? {} : { edit_input: text }) });
  }

  async function advance(cost: number) {
    await action(async () => {
      await api.post('/advance', { time_cost: cost });
      await refresh(true);
    });
  }

  return {
    needsLogin, sessionEnabled, loginError, setLoginError, signIn, requireLogin,
    snapshot, setSnapshot, messages, setMessages, connected, loading, busy, error, setError, notice, setNotice,
    input, editInput, recipient, chooseRecipient, fillDraft, drafts,
    pendingTurn, uncertain, editing, setEditing, preferences, updatePreference,
    refresh, action, check, send, replay, advance, canSend, resetDrafts, stop: () => abort.current?.abort(), lastAttempt,
  };
}
export type Game = ReturnType<typeof useGame>;
