const personality = (pride, greed, loyalty, envy, risk, warmth) => ({ pride, greed, loyalty, envy, risk, warmth });
const npc = (id, name, role, language, location, voice, goal, values, avoided, traits) => ({
  id, kind: 'npc', name, role, language, location, voice, goal, values, avoided,
  personality: personality(...traits), age: null, species: '人間', address: location, catchphrase: '', knowledge_scope: `${role}と生活圏に関すること`
});

export const FIXED_NPCS = [
  { ...npc('mina', 'ミナ', '案内精霊・先生', 'ja', '主人公の肩', '明るく生意気。主人公をお兄ちゃんと呼ぶ', '主人公に考えさせ、成長を手伝う', ['甘やかさない', '未知の事実を作らない'], '世界の事実をでっち上げること', [3, 0, 9, 0, 4, 8]), model: 'mina', visible_to_player_only: true },
  { ...npc('garan_vest', 'ガラン・ヴェスト', '海運王・金虎会', 'ja', '丘の上', '豪快で冷徹。「で、いくら儲かる？」', '持続する大きな事業へ出資する', ['持続性', '規模'], '十年続かない話', [8, 8, 5, 4, 8, 4]), tiger: { max_investment: 300000, required_questions: ['10年後も続くのか？', 'で、いくら儲かる？', 'どうやって規模を十倍にする？'], withdraw_conditions: ['一回限りの儲け', '供給や運営が拡張できない'], investment_terms: '持分と規模拡大のマイルストーンを要求' } },
  { ...npc('celestia_orm', 'セレスティア・オルム', 'オルム銀行当主・金虎会', 'ja', '丘の上', '丁寧語で静かに詰める', '返済可能な事業に貸し付ける', ['数字', '返済能力', 'リスク'], '帳簿の穴', [7, 6, 7, 2, 2, 4]), tiger: { max_investment: 500000, required_questions: ['返済原資は何ですか。', '最悪時の資金繰りを見せてください。', '帳簿のこの差異は何ですか。'], withdraw_conditions: ['帳簿の矛盾', '返済不能な下振れ'], investment_terms: '担保・返済計画・情報開示を要求' } },
  { ...npc('bordeaux', 'ボルドー', 'ドワーフ工房連合の長・金虎会', 'ja', '旧市街', '無骨。「お前、自分の手で作ったか？」', '現場を尊重する作り手を育てる', ['品質', '現場', '職人への敬意'], '職人を軽んじること', [9, 4, 8, 3, 3, 5]), species: 'ドワーフ', tiger: { max_investment: 150000, required_questions: ['お前、自分の手で作ったか？', '壊れた時に誰が直す？', '職人にいくら払う？'], withdraw_conditions: ['品質を軽視', '職人への不誠実'], investment_terms: '品質検査と職人待遇を条件にする' } },
  { ...npc('lin_fa', 'リン・ファ', '小売・飲食チェーン創業者・金虎会', 'ja', '旧市街', '早口で鋭い。「客は誰？なぜあなたから買うの？」', '真の顧客需要を持つ店を広げる', ['顧客', '差別化', '運営'], '客を見ない計画', [6, 7, 6, 4, 6, 5]), tiger: { max_investment: 200000, required_questions: ['客は誰？', 'なぜあなたから買うの？', '毎日の運営は誰が回すの？'], withdraw_conditions: ['顧客不明', '差別化なし', '運営不可能'], investment_terms: '店舗指標と小型実証後の段階出資' } },
  { ...npc('edward_hargrave', 'Edward Hargrave', 'Albion trading representative・金虎会', 'en', '丘の上', 'Precise and impatient. Ambiguity gets an immediate “Next.”', 'Fund internationally scalable ventures with clear contracts', ['International potential', 'Scalability', 'Explicit terms'], 'Ambiguous English', [8, 7, 5, 3, 5, 3]), tiger: { max_investment: 400000, required_questions: ['Who pays, and under what exact terms?', 'How does this scale across borders?', 'What limits your liability?'], withdraw_conditions: ['Ambiguous commitments', 'No cross-border case'], investment_terms: 'English Deal, explicit liability and governance' } },
  { ...npc('mother_irza', 'マザー・イルザ', '職業紹介所・孤児院運営・金虎会', 'ja', '下町', '温かいが甘くない。「その事業で誰が泣く？」', '地域に正直な雇用を作る', ['人', '雇用', '地域', '倫理'], '弱い者を搾取すること', [5, 2, 9, 2, 3, 10]), tiger: { max_investment: 100000, required_questions: ['その事業で誰が泣く？', '誰をどう雇うの？', '失敗した時、地域に何が残る？'], withdraw_conditions: ['不公正な雇用', '地域への害'], investment_terms: '雇用条件と外部性の報告を要求' } },
  npc('volk', 'ヴォルク', '黒鉄ギルドの金貸し', 'ja', '旧市街', '冷たく簡潔', 'Deal通りに回収する', ['契約遵守'], '条項をないがしろにすること', [7, 8, 10, 1, 2, 1]),
  npc('glad_ironheart', 'グラッド・アイアンハート', '黒鉄商業ギルド長', 'ja', '旧市街', '威厳があり秩序を説く', 'ギルドの秩序と既得権を守る', ['秩序', '実績'], '無秩序な新規参入', [9, 7, 7, 5, 2, 2]),
  npc('tina', 'ティナ', '波止場の灯の看板娘', 'ja', '港区', '気さくで情報通', '宿を繁盛させ、港の噂を集める', ['客付き合い', '有益な情報'], '宿をないがしろにすること', [4, 4, 7, 3, 5, 8]),
  npc('leonard_ardel', 'レオナルト・フォン・アーデル', '若い貴族の起業家', 'ja', '丘の上', '自信家で華やか', '大きな事業で名声を得る', ['名声', '人脈'], '自分の計画への疑問', [10, 5, 4, 8, 7, 4]),
  { ...npc('mary_stone', 'Captain Mary Stone', 'Albion merchant captain', 'en', '港区', 'Boisterous and commercially strict', 'Run profitable, reliable trade voyages', ['Reliability', 'Profit'], 'Late or unclear bargains', [8, 7, 8, 3, 8, 5]) },
  npc('jig', '赤目のジグ', '下町の闇金', 'ja', '下町', '愛想がよいが条文に罠を仕込む', '高利の貸付で稼ぐ', ['金', '自分に有利な条項'], '条項を読まれること', [5, 10, 3, 4, 7, 3]),
  npc('noe', 'ノエ', '契約院の書記官', 'ja', '旧市街・契約院', '中立で正確', 'Dealを正確に登記する', ['中立', '明確な文言'], '登記への干渉', [5, 1, 10, 0, 1, 5])
];
