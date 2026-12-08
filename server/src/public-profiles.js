// Authored visible details for fixed characters; never derived from private goals/traits.
const fixed = {
 mina:['精霊','小さな少女の姿','肩に乗るほど小さく、宙に浮いている。','軽い短衣。','表情がころころ変わり、話しかけやすそう。'],
 garan_vest:['人間','壮年','大柄で、日に焼けた顔。短く刈った髪。','厚手の上着に大きな留め金。','どっしり座っていて、声がよく通る。'],
 celestia_orm:['人間','壮年','髪をきっちりまとめ、背筋を伸ばしている。','仕立てのよい暗色の服。手元に帳面。','身だしなみに隙がなく、落ち着いて見える。'],
 bordeaux:['ドワーフ','中年ほど','低い背丈に太い腕。ひげを束ねている。','使い込んだ革の前掛けと工具。','手仕事に慣れていそうな姿。'],
 lin_fa:['人間','成人','短くまとめた髪。身振りがきびきびしている。','動きやすい上着と小さな筆記具。','返事が早く、忙しそう。'],
 edward_hargrave:['人間','中年ほど','短く整えた髪。細身で姿勢がよい。','襟の整った上着と革の書類入れ。','時計や書類をこまめに確認している。'],
 mother_irza:['人間','年配','髪に白いものが混じる。大きな手。','質素な長衣に、繕った跡のある袋。','柔らかい声で、相手の顔を見て話す。'],
 volk:['人間','中年ほど','細身で、口元をあまり動かさずに話す。','暗い上着。帳面と筆を携帯している。','近寄りがたいほど無表情に見える。'],
 glad_ironheart:['人間','壮年','がっしりした体格。髪には白髪が混じる。','厚手の正装にギルドの徽章。','立ち姿が堂々としている。'],
 tina:['人間','若い成人','髪を後ろで結び、店内を小走りで行き来する。','袖をまくった服と宿の前掛け。','目が合うとすぐ声をかけてくる。'],
 leonard_ardel:['人間','若い成人','髪を整え、顎を上げて立っている。','明るい色の上着に飾りのある留め具。','身振りが大きく、人目を引く。'],
 mary_stone:['人間','壮年','日に焼けた顔。肩幅が広く、足取りがしっかりしている。','船乗りの長い上着と擦れた革靴。','よく通る声で気軽に話しかけてくる。'],
 jig:['人間','成人','赤みのある目。口元に笑みを浮かべている。','派手な襟の上着。折り畳んだ書類。','人との距離が近く、愛想がよさそう。'],
 noe:['人間','成人','指先にインクの跡がある。髪をきれいに結んでいる。','契約院の書記服と筆記具。','声の調子が一定で、言葉を区切って話す。']
};
export const PROFILE_FIELDS=['species','apparent_age','appearance','attire','first_impression'];
export function publicProfile(value={}){
 const out={};for(const key of PROFILE_FIELDS)out[key]=typeof value[key]==='string'&&value[key].trim()?value[key]:'未確認';
 if(typeof value.visible_role==='string'&&value.visible_role.trim())out.visible_role=value.visible_role;
 return out;
}
export function installPublicProfiles(db){
 db.exec(`CREATE TABLE IF NOT EXISTS npc_public_profiles(npc_id TEXT PRIMARY KEY REFERENCES entities(id),profile_json TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS npc_notes(npc_id TEXT PRIMARY KEY REFERENCES entities(id),note TEXT NOT NULL CHECK(length(note)<=2000));`);
 const insert=db.prepare('INSERT OR IGNORE INTO npc_public_profiles(npc_id,profile_json) VALUES(?,?)');
 for(const e of db.prepare("SELECT id,source FROM entities WHERE kind='npc'").all()){
  const data=e.source==='fixed'?fixed[e.id]:null;
  insert.run(e.id,JSON.stringify(data?Object.fromEntries(PROFILE_FIELDS.map((key,i)=>[key,data[i]])):publicProfile()));
 }
}
export function readPublicProfile(db,id){return publicProfile(JSON.parse(db.prepare('SELECT profile_json FROM npc_public_profiles WHERE npc_id=?').get(id)?.profile_json||'{}'));}
