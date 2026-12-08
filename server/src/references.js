// Conservative name cues, not a catalogue of fictional names. This is a guardrail,
// not full Japanese/English named-entity recognition; the prompt remains essential.
const normalize = s => s.normalize('NFKC').toLowerCase().replace(/[\s・._-]/g, '');
export function validateTextReferences(output, state) {
  const known = state.entities.flatMap(e => [e.id, e.name, e.immutable?.name, ...(e.immutable?.aliases || [])]).filter(x => typeof x === 'string');
  known.push(state.player_name);
  const isKnown = name => known.some(k => normalize(k) === normalize(name));
  const fields = [output.narration, ...output.dialogue.map(d => d.text), ...output.new_facts.map(f => f.fact), ...output.new_memories.map(m => m.text)];
  for (const value of fields) {
    // Mask persisted names before looking for unquoted introductions.
    const masked = known.filter(Boolean).sort((a,b) => b.length-a.length).reduce((s,k) => s.replaceAll(k, '既知'), value);
    const candidates = [];
    for (const match of value.matchAll(/[「『“"]([^「」『』“”"\n]{1,100})[」』”"]/g)) {
      const before = value.slice(Math.max(0, match.index-24), match.index);
      const after = value.slice(match.index+match[0].length, match.index+match[0].length+40);
      if (/(?:店|飯屋|食堂|酒場|宿|料理|レストラン|人物|店主|職人|商人|restaurant|tavern|inn|named|called|おすすめ|お勧め|お薦め|店名|名前)\s*(?:の|は|なら|という|:|：)?\s*$/i.test(before) ||
          /^(?:という|っていう|って|と呼ばれる)?(?:店|飯屋|食堂|酒場|宿|レストラン|店主|職人|商人|さん|氏|の店主|の主人)/.test(after) ||
          /^(?:が|は|を)?(?:おすすめ|お勧め|お薦め|に行|へ行|に向か|で食|で飲)/.test(after)) candidates.push(match[1]);
    }
    for (const match of masked.matchAll(/([ァ-ヶー]{2,30})(?:さん|氏|という(?:男|女|人|店主|商人))/g)) if (match[1] !== '既知') candidates.push(match[1]);
    for(const match of masked.matchAll(/(?:^|[。、！？\s])([^。、！？「」\s]{2,50})(?:という|っていう)(?:店|飯屋|食堂|酒場|宿|レストラン|店主|商人)/g)) {
      if(!match[1].includes('既知'))candidates.push(match[1]);
    }
    for (const name of candidates) {
      if (!isKnown(name)) {
        const error=new Error('Unpersisted named place/NPC reference in text. Remove the name or return world_request {district_id,shop_type,keyword} with actions:[]; use only persisted entities after generation.');
        error.code='unpersisted_reference';throw error;
      }
    }
  }
}
