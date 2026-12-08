// Guide-post objectives ("商いの道しるべ").
// Every step is judged only from persisted DB evidence; narration is never evidence.
// Hints are suggestions the player may send as-is; they never change game state by themselves.

const one = (db, sql, ...args) => !!db.prepare(sql).get(...args);

export const CHAPTERS = [
  { id: 'arrival', title: '序章 港に立つ', summary: '転生したばかり。まずは街を知り、人と話そう。', steps: [
    { id: 'look', label: '港を見て回る', hint: '港を歩いて、市場や店の様子を見て回る',
      done: db => one(db, "SELECT 1 FROM turns WHERE route='gm'") },
    { id: 'talk', label: '誰かと言葉を交わす', hint: '波止場の灯へ行って、看板娘のティナに港の噂を聞く',
      done: db => one(db, "SELECT 1 FROM turns WHERE route='gm' AND json_array_length(json_extract(response_json,'$.dialogue'))>0") },
    { id: 'move', label: '別の場所へ移動する', hint: '旧市街へ行って、職人街とギルドの様子を見る',
      done: db => one(db, "SELECT 1 FROM turns t, json_each(json_extract(t.response_json,'$.actions')) a WHERE t.route='gm' AND json_extract(a.value,'$.type')='move'") },
  ] },
  { id: 'first_coin', title: '第一章 最初の稼ぎ', summary: '元手は銅340。安く買って高く売る、商いの基本から。', steps: [
    { id: 'trade', label: '何かを売買する', hint: '市場の露店で、安く仕入れられる品がないか値段を聞いて回る',
      done: db => one(db, "SELECT 1 FROM journal_transactions WHERE kind IN ('buy','sell')") },
    { id: 'earn', label: '初めての売上を立てる', hint: '仕入れた品を、高く買ってくれそうな相手を探して売り込む',
      done: db => one(db, "SELECT 1 FROM journal_transactions WHERE kind IN ('sell','venture_revenue','receive','deal_receipt')") },
    { id: 'cash1000', label: '所持金を銀10（銅1000）にする', hint: '港で一番もうかっている商いは何か、ティナに聞いてみる',
      done: (db, s) => s.cash >= 1000 },
  ] },
  { id: 'need', title: '第二章 困りごとを掘る', summary: '前世の知識が活きるのは、誰かの「面倒」を見つけたとき。', steps: [
    { id: 'discover', label: '街の困りごと（需要）を発見する', hint: '港の商人に、毎日の仕事でいちばん面倒なことは何か聞く',
      done: db => one(db, 'SELECT 1 FROM needs WHERE discovered=1') },
    { id: 'venture', label: '事業を構想する', hint: '見つけた困りごとを解決する商売を考え、誰がいくら払うかを相手に確かめる',
      done: db => one(db, 'SELECT 1 FROM ventures') },
    { id: 'prototype', label: '試作品をつくる', hint: '事業の試作品を作るために、材料と刻印師の手配について聞く',
      done: db => one(db, "SELECT 1 FROM ventures WHERE status IN ('prototype','operating')") },
  ] },
  { id: 'covenant', title: '第三章 盟約', summary: 'この世界の契約「Deal」は、結んだら誰にも覆せない。', steps: [
    { id: 'draft', label: 'Dealの条項案をつくる', hint: '取引の条件を書面にして、Dealとして結ぼうと相手に持ちかける',
      done: db => one(db, "SELECT 1 FROM deal_drafts") || one(db, "SELECT 1 FROM deals WHERE id<>'deal_initial_volk'") },
    { id: 'seal', label: 'Dealを成立させる', hint: '条項案の中身を確認し、納期と違約条項に穴がないか相手と詰める',
      done: db => one(db, "SELECT 1 FROM deals WHERE id<>'deal_initial_volk'") },
  ] },
  { id: 'operate', title: '第四章 商いを回す', summary: '一度きりの儲けではなく、毎日お金が入る仕組みを。', steps: [
    { id: 'launch', label: '事業を開始する', hint: '試作品を実際の客に使ってもらい、事業として始める',
      done: db => one(db, "SELECT 1 FROM ventures WHERE status='operating'") },
    { id: 'revenue', label: '事業から売上を得る', hint: 'お客を増やすために、宣伝の方法と費用を考える',
      done: db => one(db, "SELECT 1 FROM journal_transactions WHERE kind='venture_revenue'") },
  ] },
  { id: 'tigers', title: '第五章 金虎会', summary: '街を動かす豪商たち。認められれば、桁違いの資金が動く。', steps: [
    { id: 'pitch', label: '金虎会で面談する', hint: '丘の上の金虎会議場へ行き、面談の申し込み方を聞く',
      done: db => one(db, 'SELECT 1 FROM pitch_sessions') },
  ] },
  { id: 'repay', title: '終章 返済', summary: '90日目までにヴォルクへ銅11500。これが全ての始まりの約束。', steps: [
    { id: 'repaid', label: 'ヴォルクに完済する', hint: '旧市街のヴォルクを訪ね、返済の手続きについて確認する',
      done: db => one(db, "SELECT 1 FROM loans WHERE id='loan_initial_volk' AND status='repaid'") },
  ] },
];

export function objectives(store) {
  const db = store.db, s = store.state();
  const loan = db.prepare("SELECT * FROM loans WHERE id='loan_initial_volk'").get();
  const chapters = CHAPTERS.map(c => {
    const steps = c.steps.map(step => ({ id: step.id, label: step.label, hint: step.hint, done: !!step.done(db, s) }));
    return { id: c.id, title: c.title, summary: c.summary, steps, done: steps.every(x => x.done) };
  });
  // The current step is the first unfinished one; chapters can be cleared out of order.
  let current = null;
  for (const c of chapters) { const step = c.steps.find(x => !x.done); if (step) { current = { chapter_id: c.id, chapter_title: c.title, ...step }; break; } }
  const amount = loan?.amount_due ?? 11500, due = loan?.due_day ?? 90;
  return {
    goal: { title: 'ヴォルクへの返済', amount, due_day: due, cash: s.cash, days_left: Math.max(0, due - s.day),
      status: loan?.status ?? 'active', progress: Math.max(0, Math.min(1, s.cash / amount)) },
    chapters, current,
    cleared: chapters.reduce((n, c) => n + c.steps.filter(x => x.done).length, 0),
    total: chapters.reduce((n, c) => n + c.steps.length, 0),
  };
}
