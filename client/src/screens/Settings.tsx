import * as api from '../api';
import type { Game } from '../useGame';
import InstallApp, { useInstallApp } from '../InstallApp';
import { Section } from '../ui';

export default function Settings({ game, onNew, onImport, onPrologue }: { game: Game; onNew: () => void; onImport: (f: File) => void; onPrologue: () => void }) {
  const install = useInstallApp();
  const settings = game.snapshot.settings || {};
  const put = (body: Record<string, unknown>) => void game.action(async () => { const saved = await api.putSettings(body); game.setSnapshot(s => ({ ...s, settings: saved })); game.setNotice('設定を保存しました。'); });
  return <div className="settings">
    <Section title="物語">
      <div className="setting-row"><span><strong>プロローグを見る</strong><small>この世界と目的のおさらい</small></span><button className="btn ghost small" onClick={onPrologue}>見る</button></div>
      <div className="setting-row"><span><strong>新しい物語を始める</strong><small>現在の記録は置き換わります</small></span><button className="btn ghost small danger" disabled={game.busy} onClick={onNew}>はじめから</button></div>
    </Section>
    <Section title="学習">
      {([['reflection_enabled', '商談後の振り返り', '交渉が終わると、ミナが良かった点と次の一手を教えてくれます。'], ['english_correction', '英語の自動添削', '英語で話した後、より自然な言い方を教えてくれます。']] as const).map(([k, l, d]) =>
        <label className="setting-row" key={k}><span><strong>{l}</strong><small>{d}</small></span>
          <input type="checkbox" className="switch" disabled={game.busy || settings[k] == null} checked={!!settings[k]} onChange={e => put({ [k]: e.target.checked })} /></label>)}
      <label className="setting-row"><span><strong>英語の難しさ</strong><small>アルビオン人の話す英語のレベル</small></span>
        <select disabled={game.busy || !settings.english_difficulty} value={settings.english_difficulty || 'adaptive'} onChange={e => put({ english_difficulty: e.target.value })}>
          <option value="adaptive">自動</option><option value="beginner">やさしい</option><option value="intermediate">ふつう</option><option value="advanced">むずかしい</option></select></label>
    </Section>
    <Section title="この端末">
      {([['feedback', '振動フィードバック', '応答が届いたときに短く振動します（対応端末のみ）。'], ['reduced', '演出をひかえめに', 'アニメーションを減らします。']] as const).map(([k, l, d]) =>
        <label className="setting-row" key={k}><span><strong>{l}</strong><small>{d}</small></span><input type="checkbox" className="switch" checked={game.preferences[k]} onChange={e => game.updatePreference(k, e.target.checked)} /></label>)}
    </Section>
    <Section title="セーブデータ">
      <p className="muted">記録はサーバーに自動保存されています。別の端末へ移すときや、念のための控えに。</p>
      <div className="row">
        <button className="btn" disabled={game.busy || !game.connected} onClick={() => void game.action(async () => { await api.downloadSave(); game.setNotice('ダウンロードを開始しました。'); })}>⬇ ダウンロード</button>
        <label className={`btn ${game.busy ? 'disabled' : ''}`}>⬆ 読み込む<input type="file" hidden accept=".sqlite,.sqlite3,.db" disabled={game.busy} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onImport(f); }} /></label>
      </div>
    </Section>
    <InstallApp {...install} />
    {game.sessionEnabled && <Section title="ログイン"><button className="btn ghost small" disabled={game.busy} onClick={() => void game.action(async () => { await api.logout(); game.resetDrafts(); game.requireLogin(); })}>ログアウト</button></Section>}
  </div>;
}
