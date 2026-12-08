import { stringExtractor, readCompletionStream, LlmStreamError } from './llm-stream.js';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { WORLD_SCHEMA } from './world-schema.js';

export class LlmUnavailable extends Error { constructor(message) { super(message); this.name = 'LlmUnavailable'; } }

function readMarkdownTree(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...readMarkdownTree(full));
    else if (entry.name.endsWith('.md')) out.push(`\n--- ${path.relative(dir, full)} ---\n${readFileSync(full, 'utf8')}`);
  }
  return out;
}
export function loadCanon() { return readMarkdownTree(config.canonDir).join('\n'); }

function parseJson(text) {
  let value = String(text || '').trim();
  if (value.startsWith('```')) { value=value.slice(value.slice(3,7).toLowerCase()==='json'?7:3).trim(); if(value.endsWith('```'))value=value.slice(0,-3).trim(); }
  return JSON.parse(value,(key,value)=>['reasoning_content','reasoning','analysis','thinking'].includes(key)?undefined:value);
}

export async function chat({ provider, messages, responseFormat = true, temperature = 0.2, onNarration, streamField = 'narration' }) {
  if(Buffer.byteLength(JSON.stringify(messages),'utf8')>180000)throw new LlmUnavailable('Context exceeds conservative 180k token byte budget');
  if (config.disableLlm) throw new LlmUnavailable('LLM disabled by configuration');
  if (!provider.baseUrl || !provider.model) throw new LlmUnavailable('LLM endpoint is not configured');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.requestTimeoutMs);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`;
    const body = { model: provider.model, messages, temperature, stream: !!onNarration };
    if (responseFormat) body.response_format = { type: 'json_object' };
    if (provider === config.gm) body.reasoning_effort = 'low';
    if (provider === config.mina || provider === config.world) body.reasoning_effort = provider.reasoningEffort;
    const response = await fetch(`${provider.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new LlmUnavailable(`LLM HTTP ${response.status}`);
    }
    if(onNarration){
      try { return parseJson(await readCompletionStream(response,stringExtractor(streamField,onNarration))); }
      catch (error) { if(error instanceof SyntaxError)throw error;throw new LlmUnavailable(error instanceof LlmStreamError ? error.message : error instanceof SyntaxError ? 'LLM stream invalid JSON' : 'LLM stream interrupted or invalid UTF-8'); }
    }
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new LlmUnavailable('LLM response has no message content');
    return parseJson(content);
  } catch (error) {
    if (error instanceof LlmUnavailable || error instanceof SyntaxError) throw error;
    throw new LlmUnavailable(error.name === 'AbortError' ? 'LLM request timed out' : `LLM connection failed: ${error.message}`);
  } finally { clearTimeout(timeout); }
}

export async function callGm({ state, recentTurns, input, validationError = '', onNarration }) {
  recentTurns=structuredClone(recentTurns);
  while(recentTurns.length&&Buffer.byteLength(JSON.stringify(recentTurns),'utf8')>60000)recentTurns.shift();
  const system = `あなたはAI RPG『転生商人録』のGM。地の文とミナ以外の全NPCを担当する。正典を厳守し、数値を確定せず、提案JSONのみ返す。日本語話者は日本語、英語話者は英語だけで話す。ミナの台詞は絶対に出さない。雑談を商売に誘導しない。実際の事業提案に対してはNPCの利害からの異議を最初に入れる。挨拶、お礼、移動の申し出には商談用の異議を要求しない。【創作禁止】new_entities:[]でも地の文・台詞・事実・記憶で未保存の店名・地名・NPC名を作ることは禁止。おすすめを聞かれた雑談も同じ。入力や過去会話にある名前だけでは正典にならない。人物/場所の名前は状態のentitiesに保存済みのものだけ。引用符を外しても禁止。店が必要なら返答で仮の店名を紹介せずworld_request:{district_id,shop_type,keyword}を返し、その呼び出しではactionsを空にする。生成専用呼び出しで保存された店と店主だけを再利用する。未登録の場所へ行く入力やmove先が不明ならworld_requestを要求する。district_id/shop_typeは英語ID: port(tavern,lodging,eatery,warehouse,stall),old_town(workshop,guild,eatery,contract),hill(luxury,bank,trading),downtown(eatery,pawn,employment,retail)。不明なら確認して移動しない。一般名詞の料理・天気・感想・冗談の自由会話は可。NPCの知識範囲外は知らないと答える。提案場面ではproposal_review:{npc_id,objection,concession_quote}を返す。concession_quoteは譲歩の根拠となるプレイヤー発言の実在する引用（譲歩しない時null）。台詞でNPCが知識として断定する対象だけclaim_subject_idsに付ける。プレイヤーが挙げた保存済み場所を『そこへ行くんだね』『そこは知らない』と受けるだけならtopic_subject_idsに付け、claim_subject_idsには入れない。topic_subject_idsで未知の事実・評判・関係を断定してはならない。NPC本人・現在地・既存関係・既知ID・所有者との関係がある店についてのみ知識を断定する。\n\n【文体】正典とキャラのvoiceは保つ。地の文は動作・場所・見える情報を中心に短く平明に。会話を中心にし、NPCは日常会話のような短く自然な話し言葉にする。丁寧すぎるRPG定型句、詩的な比喩、過剰な情景修飾、息・瞳・鼓動・運命などの定型文学表現、説教を避ける。プレイヤーの感情や内心を決めつけない。英語NPCも自然な口語英語で話す。\n\n【正典】\n${loadCanon()}\n\n【状態（読み取り専用）】\n${JSON.stringify({ game: { player_name: state.player_name, day: state.day, slot: state.slot_name, location_id: state.location_id, mode: state.mode, cash: state.cash, breach_until: state.breach_until, current_objective: state.objective }, inventory: state.inventory, loans: state.loans, deals: state.deals, relations: state.relations, market: state.market, ventures: state.ventures, needs: state.needs, facts: state.facts, memories: state.memories, player_relations: state.player_relations, summaries: state.summaries, settings: state.settings, skills: state.skills, thinking_holes: state.thinking_holes })}\n\n【人物】\n${JSON.stringify(state.entities.filter(e=>e.kind==='npc').map(e=>({...e.immutable,id:e.id,name:e.name})))}\n\n【場所】\n${JSON.stringify(state.entities.filter(e=>e.kind==='place').map(e=>({...e.immutable,id:e.id,name:e.name})))}\n\n【NPCが知識として断定できる対象ID】\nclaim_subject_idsは必ずこの一覧の範囲内にすること。範囲外の対象は断定せず、話題にするだけならtopic_subject_idsへ、知らなければ『知らない』と答える。\n${JSON.stringify(state.claim_allowlist||{})}\n\n【直近40ターン】\n${JSON.stringify(recentTurns)}`;
  const user = `${validationError ? `前回の出力は次の理由で拒否された。修正せよ: ${validationError}\n` : ''}プレイヤー入力: ${input}\n\nJSONのみで返答。reasoning_contentや解説は出力しない。全ての必須配列は空でも必ず含める。移動はactions:[{\"type\":\"move\",\"location_id\":\"保存済みplaceのID\"}]。既存地区port/old_town/hill/downtownへの移動にはworld_requestは不要。『町』など移動先が曖昧なら質問しactions:[]、time_cost:0。挨拶・お礼・世間話は自然に受け、商談の異議やproposal_reviewは実際の事業提案時だけ。『ありがとう、町に向かう』のような会話と移動は両立できる。構造: {"narration":"文字列","dialogue":[{"speaker_id":"既存NPC ID","lang":"ja|en","text":"文字列","claim_subject_ids":["NPCが知識として断定する保存済み人物/場所ID"]}],"actions":[{"type":"buy|sell|pay|receive|borrow|repay|hire|fire|rent|move|inventory_adjust|craft|gift|promise|relation_delta|reveal_need|create_venture|update_venture|propose_deal|start_pitch|end_scene", "...":"必要引数"}],"new_entities":[],"new_facts":[{"subject_id":"既存IDまたはnull","fact":"文字列"}],"new_memories":[{"npc_id":"既存NPC ID","text":"文字列"}],"checks":[{"description":"文字列","probability":0.0,"reason":"文字列"}],"time_cost":0,"mode_change":null,"choices":[{"label":"ボタン用の短い行動名（16字以内）","input":"プレイヤーがそのまま送れる一人称の行動・発言文（80字以内）"}]}。actionsがなければ[]。choicesは今の場面からプレイヤーが次に取れる具体的な行動を3〜4個。①目の前の相手への具体的な質問や交渉 ②場所の移動や探索 ③商売・お金につながる一手 ④相手が英語話者なら英語の一言を含めるなど、性質の違うものを混ぜる。名前は保存済みの人物・場所だけを使い、新しい固有名詞は作らない。プレイヤーは候補を使わず自由入力してもよい。buy/sellはitem_id,item_name,quantity,unit_price,counterparty_idと、相場外ならprice_reason。payはamount,recipient_id,account,memo。relation_deltaはnpc_idとtrust/affection/respect/obligation/grudgeの-5〜5。moveはlocation_id。propose_dealはcounterparty_id,drafter_id,language,terms。create_ventureはname,model(sale/custom/subscription),price,monthly_price,spec(purpose,user,input,output,exception,permissions,failure_handling)。update_ventureはventure_id,operation(attach_need/fit/prototype/launch/advertise/design)と引数。fitはfitとreason。prototypeはmaterial_cost,development_days。start_pitchはtiger_id,plan。borrowはlender_id,principal,rate_per_30_days,due_day,collateral。hireはnpc_id,role,wage。reveal_needはneed_id,evidence。seal_dealは出力禁止（確認画面のみ）。確率判定のactionsにはcheck_indexを付ける。事実と記憶は変更せず追加のみ。`;
  return chat({ provider: config.gm, onNarration, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] });
}

export async function callMina({ state, recentTurns, input, kind='consultation', validationError='', onNarration }) {
  const system = `あなたはミナ。主人公をお兄ちゃんと呼ぶ案内精霊。明るく生意気で甘やかさない。まず問いを一つ返して考えさせるが、答えを教えてと言われたら教える。状態表にない世界の事実は作らず「まだ分からない、調べに行こう」と言う。数値は状態表からだけ引用する。JSONのみ: {"speech":"文字列","learning_items":[],"skill_updates":[{"domain":"既存分野","level":0,"evidence":"根拠","last_practiced_day":1}],"hole_updates":[]}。状態変更actionは返さない。hole_updatesは{key:no_numbers|ignores_competition|no_decision_maker|skips_terms,evidence,demonstrated?:true}。learning_itemsの添削は{kind:english_correction,original,correction,reason,natural,expressions:[3つ]}、復習は{kind:review,domain,prompt,answer,interval}。タイムはヒント1つだけ。\n\n${readFileSync(path.join(config.canonDir,'persona','mina.md'),'utf8')}\n${readFileSync(path.join(config.canonDir,'world.md'),'utf8')}\n\n状態: ${JSON.stringify({day:state.day,slot:state.slot_name,cash:state.cash,inventory:state.inventory,loans:state.loans,accounts:state.accounts,discovered_needs:state.discovered_needs,known_entities:state.entities?.map(e=>({id:e.id,name:e.name,immutable:e.immutable})),learning_log:state.learning_log,skills:state.skills,thinking_holes:state.thinking_holes})}\n直近会話: ${JSON.stringify(recentTurns)}`;
  return chat({ provider: config.mina, onNarration, streamField: 'speech', messages: [{ role: 'system', content: system }, { role: 'user', content: `${validationError ? `前回の出力は次の理由で拒否された。修正せよ: ${validationError}\n` : ''}Mode: ${kind}\n${input}` }], temperature: 1 });
}

// Select fields explicitly: private player notes and arbitrary response fields never enter this prompt.
function boundedRows(rows, limit, bytes) {
  const selected=[];
  for(const row of (rows || []).slice(-limit).reverse()) {
    if(Buffer.byteLength(JSON.stringify([row,...selected]))<=bytes)selected.unshift(row);
  }
  return selected;
}
export function worldContext(state, recentTurns=[], request={}) {
  const current=state.entities?.find(e=>e.id===state.location_id);
  const entity=e=>e && ({id:e.id,kind:e.kind,name:e.name,immutable:Object.fromEntries(['district_id','shop_type','owner_id','prices','hours','customers','language','species','role','public_profile'].filter(k=>e.immutable?.[k]!==undefined).map(k=>[k,e.immutable[k]]))});
  const relevant=new Set([state.location_id,current?.immutable?.owner_id]);
  for(const t of recentTurns.slice(-8))for(const d of t.response?.dialogue || [])relevant.add(d.speaker_id);
  const orderedEntities=[...(state.entities || [])].sort((a,b)=>{
    const score=e=>(relevant.has(e.id)?4:0)+(e.immutable?.district_id===request.district_id?2:0)+(request.keyword && e.name?.includes(request.keyword)?1:0);
    return score(a)-score(b);
  });
  const related=rows=>[...(rows || [])].sort((a,b)=>Number(relevant.has(a.subject_id || a.npc_id || a.holder_id))-Number(relevant.has(b.subject_id || b.npc_id || b.holder_id)));
  const clip=value=>typeof value==='string'?value.slice(0,700):undefined;
  const recap=recentTurns.map(t=>({day:t.day,slot:t.slot,route:t.route,input:clip(t.input),
    narration:clip(t.response?.narration),speech:clip(t.response?.speech),
    dialogue:t.response?.dialogue?.slice(0,4).map(d=>({speaker_id:d.speaker_id,text:clip(d.text)}))}))
    .filter(t=>t.input || t.narration || t.speech || t.dialogue?.length);
  return {
    game:{day:state.day,slot:state.slot_name,location_id:state.location_id},
    current_shop:entity(current),current_owner:entity(state.entities?.find(e=>e.id===current?.immutable?.owner_id)),
    entities:boundedRows(orderedEntities.map(entity),160,32000),
    relations:boundedRows(state.relations,100,8000),market:boundedRows(state.market,100,10000),
    recap:boundedRows(recap,16,18000),
    summaries:boundedRows([...(state.summaries || [])].reverse(),8,12000),
    facts:boundedRows(related(state.facts),80,12000),memories:boundedRows(related(state.memories),60,12000),
    discovered_needs:boundedRows(related(state.discovered_needs),40,8000)
  };
}
export async function callWorld({request,state,recentTurns=[],validationError=''}) {
  try {
    const system=`World generation only. Keep shops, people, needs and prices consistent with canon, persisted history, recap and current shop/owner. Do not invent secret fields outside the schema. Use simple concrete visible descriptions. ${WORLD_SCHEMA} ${loadCanon()}`;
    const context={request,validationError,...worldContext(state,recentTurns,request)};
    const messages=()=>[{role:'system',content:system},{role:'user',content:JSON.stringify(context)}];
    // Reserve space for transport fields too. Drop older rows before touching recent history.
    for(const key of ['entities','relations','market','facts','memories','discovered_needs','summaries','recap']) {
      while(context[key].length && Buffer.byteLength(JSON.stringify(messages()))>165000)context[key].shift();
    }
    return await chat({provider:config.world,temperature:1,messages:messages()});
  } catch(error) {
    if(error instanceof LlmUnavailable){const failure=new LlmUnavailable('World provider unavailable; generation failed.');failure.code='world_unavailable';throw failure;}
    throw error;
  }
}
export async function callTiger({persona,pitch,transcript,financials,validationError=''}) {
  return chat({provider:config.gm,messages:[{role:'system',content:`You play ONLY this Tiger, using their criteria. Up to three exchanges. JSON {text, scores?:[{criterion,score,quote,reason}], investment?:{amount,equity_percent,terms}}. Scores on final exchange only: fit,numeric_basis,risk_preparation,rebuttal_response,track_record, each 0..5 with an exact transcript quote. Do not fabricate numeric claims. English only if persona.language=en. Terms explain this Tiger's investment requirements. ${loadCanon()} Persona: ${JSON.stringify(persona)}`},{role:'user',content:JSON.stringify({pitch,transcript,financials,validationError})}]});
}
export async function callDaily({state,director}) {
  return chat({provider:config.gm,temperature:0.2,messages:[{role:'system',content:`Autonomous city progression. Use plain concise descriptions of actions and observable facts, without poetic metaphors or ornate literary language. JSON {events:[{kind,actor_id,location_id,public_hint,fact,need?,relation?}]}, 1..3 events, one optional learning opportunity for director. Refer only to existing IDs, do not modify immutable facts or Deals. need fields: holder_id,location_id,pain,alternative,people,frequency,max_price. relation:{from_id,to_id,type,strength}. market:{item_id,demand_delta,supply_delta} bounded to -50..50. ${loadCanon()}`},{role:'user',content:JSON.stringify({state,director})}]});
}
