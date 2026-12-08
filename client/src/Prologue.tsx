import { useEffect, useState } from 'react';
import { art } from './art';

const SLIDES = [
  { img: 'story_p1', kicker: '前世', title: 'ある夜、エンジニアは倒れた。', body: '日本でエンジニア兼経営者として働き続け、過労で倒れた。気がつくと、見知らぬ光の中にいた。' },
  { img: 'story_p3', kicker: '転生', title: '交易都市ポルト・リーヴァ。', body: '目覚めたのは、港の倉庫の屋根裏。体の持ち主は父の店を潰した青年商人見習い。肩の上では、精霊ミナが「お兄ちゃん、起きた？」と笑っている。' },
  { img: 'story_p2', kicker: '借金', title: '90日後、銅11,500を返せ。', body: '残されたのは銅340枚と古い荷車、そして金貸しヴォルクとの盟約。返せなければ、荷車も住まいも差し押さえられる。' },
  { img: 'story_p4', kicker: 'Deal', title: '言葉が、掟になる世界。', body: 'この街の契約「Deal」は、誓印を押せば誰にも覆せない。前世の知識と交渉力で、商いを興し、借金を返そう。' },
  { img: 'scene_port', kicker: '遊び方', title: '話す、歩く、商う。', body: '画面下の「行動の候補」をタップするだけで物語が進む。もちろん自由に書いてもいい。迷ったら🎯目標か ✧ミナに相談 を見てみよう。' },
];

export default function Prologue({ onDone }: { onDone: () => void }) {
  const [i, setI] = useState(0);
  const s = SLIDES[i], last = i === SLIDES.length - 1;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); last ? onDone() : setI(i + 1); } if (e.key === 'ArrowLeft' && i) setI(i - 1); if (e.key === 'Escape') onDone(); };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [i, last]);
  return <div className="prologue" role="dialog" aria-modal="true" aria-label="プロローグ">
    {SLIDES.map((x, j) => <div key={x.img} className={`pro-bg ${j === i ? 'on' : ''}`} style={{ backgroundImage: `url(${art(x.img)})` }} />)}
    <div className="pro-shade" />
    <button className="pro-skip" onClick={onDone}>スキップ</button>
    <div className="pro-text" key={i} onClick={() => last ? onDone() : setI(i + 1)}>
      <p className="eyebrow">{s.kicker}</p>
      <h2>{s.title}</h2>
      <p>{s.body}</p>
      <div className="pro-nav">
        <div className="dots">{SLIDES.map((_, j) => <i key={j} className={j === i ? 'on' : ''} />)}</div>
        <button className="btn primary" onClick={e => { e.stopPropagation(); last ? onDone() : setI(i + 1); }}>{last ? '物語を始める' : '次へ'}</button>
      </div>
    </div>
  </div>;
}
