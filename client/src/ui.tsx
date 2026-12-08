import { useEffect, useRef, type ReactNode } from 'react';
import { portraitFor, PLAYER_PORTRAIT } from './art';
import type { Row } from './types';

export function Portrait({ id, name, size = 40, ring }: { id?: string; name?: string; size?: number; ring?: string }) {
  const src = id === 'player' ? PLAYER_PORTRAIT : portraitFor(id);
  const style = { width: size, height: size, ...(ring ? { '--ring': ring } : {}) } as React.CSSProperties;
  return src
    ? <span className="portrait" style={style} aria-hidden="true"><img src={src} alt="" loading="lazy" /></span>
    : <span className="portrait initial" style={{ ...style, fontSize: size * 0.42, '--hue': hue(name || id || '?') } as React.CSSProperties} aria-hidden="true">{(name || '?').replace(/^(Captain|キャプテン)\s*/, '')[0]}</span>;
}
export const hue = (s: string) => [...s].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;

/** Native modal dialog. Bottom sheet on phones, centered card on desktop. */
export function Modal({ open, onClose, children, label, wide, locked }: { open: boolean; onClose: () => void; children: ReactNode; label: string; wide?: boolean; locked?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), origin = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) { origin.current = document.activeElement as HTMLElement; d.showModal(); }
    if (!open && d.open) { d.close(); origin.current?.focus?.(); }
  }, [open]);
  return <dialog ref={ref} className={`modal ${wide ? 'wide' : ''}`} aria-label={label}
    onCancel={e => { e.preventDefault(); if (!locked) onClose(); }}
    onClick={e => { if (e.target === ref.current && !locked) onClose(); }}>
    {open && <div className="modal-body">
      <div className="sheet-grip" aria-hidden="true" />
      <button className="modal-close" aria-label="閉じる" disabled={locked} onClick={onClose}>×</button>
      {children}
    </div>}
  </dialog>;
}

export function Coins({ value, big }: { value: any; big?: boolean }) {
  const n = Number(value);
  if (value == null || !Number.isFinite(n)) return <span className="coins">—</span>;
  const abs = Math.abs(n), g = Math.floor(abs / 10000), s = Math.floor(abs % 10000 / 100), c = abs % 100;
  const parts: [string, number][] = [];
  if (g) parts.push(['金', g]); if (s) parts.push(['銀', s]); if (c || !parts.length) parts.push(['銅', c]);
  return <span className={`coins ${big ? 'big' : ''} ${n < 0 ? 'neg' : ''}`} title={`銅貨換算 ${n.toLocaleString()}枚`}>
    {n < 0 && '−'}{parts.map(([u, v]) => <span key={u} className="cp"><i className={`unit u${u}`}>{u}</i>{v}</span>)}
  </span>;
}

export function Empty({ icon = '✦', title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return <div className="empty"><span aria-hidden="true">{icon}</span><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}

export function Section({ title, extra, children, className = '' }: { title: string; extra?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}><header className="card-head"><h2>{title}</h2>{extra}</header>{children}</section>;
}

export const SLOT_NAMES = ['朝', '昼', '夕', '夜'];
export const SLOT_ICONS = ['🌅', '☀️', '🌇', '🌙'];
export function npcName(entities: Row[], id: string) { return entities.find(e => e.id === id)?.name || id; }
