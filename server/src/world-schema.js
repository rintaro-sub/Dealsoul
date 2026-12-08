import { PROFILE_FIELDS } from './public-profiles.js';
import { integer, object, text, invariant } from './engine.js';

export const WORLD_SCHEMA = `Return one JSON object. Use EXACT English property keys and ID/enum values below; Japanese prose is allowed in descriptive string VALUES only. Do not translate keys (name, owner, needs, etc.) or enums. No Markdown.
{district_id:string (copy request), shop_type:string (copy request), name:string,
owner:{public_profile:{species:string,apparent_age:string (visible age group, never exact actual age),appearance:string,attire:string,first_impression:string (external impression only),visible_role?:string (only visibly apparent occupation)},id:string (unique stable ASCII ID),name:string,species:string,age:integer 18..1000,role:string,address:string,voice:string,catchphrase:string,goal:string,language:"ja"|"en",personality:{pride:integer 0..10,greed:integer 0..10,loyalty:integer 0..10,envy:integer 0..10,risk:integer 0..10,warmth:integer 0..10},values:[nonempty strings],avoided:string,knowledge_scope:string},
prices:{existing_market_item_id:integer_copper 1..1000000000},hours:string (not object),customers:string (not array),
needs:[{pain:string,alternative:string,people:integer 1..10000000,frequency:number >0..1000,max_price:integer_copper 0..1000000000}],
relationships:[{to_id:existing_NPC_ID,type:string,strength:integer -100..100}]}
All fields required. needs: 1..2 preexisting pains, no player-inspired demand. relationships: 1..12 existing NPC links. Prices within 0.5..2 times the corresponding market price. Descriptive strings must be nonempty. Personality uses ENGLISH keys and numeric 0..10 values, not Japanese trait names or prose. language is ja/en, not 日本語/英語. values is an array, avoided and knowledge_scope are strings.`;

export function validateWorldSchema(value) {
  const errors=[];
  const check=(ok,path,expected)=>{if(!ok&&errors.length<16)errors.push(`${path}: expected ${expected}`);};
  const str=(v,path,max=1000)=>check(text(v,max),path,`nonempty string, max ${max} chars (English key; Japanese value allowed)`);
  check(object(value),'world','object with English schema keys');
  const o=object(value)?value:{};
  for(const k of ['district_id','shop_type','name'])str(o[k],`world.${k}`,200);
  check(object(o.owner),'world.owner','object');const n=object(o.owner)?o.owner:{};
  for(const k of ['id','name','species','role','address','voice','catchphrase','goal','avoided','knowledge_scope'])str(n[k],`world.owner.${k}`,k==='id'?120:k==='name'?200:1000);
  check(object(n.public_profile),'world.owner.public_profile','visible public profile object');
  for(const key of PROFILE_FIELDS)str(n.public_profile?.[key],`world.owner.public_profile.${key}`);
  if(n.public_profile?.visible_role!=null)str(n.public_profile.visible_role,'world.owner.public_profile.visible_role');
  check(integer(n.age,18,1000),'world.owner.age','integer 18..1000');
  check(['ja','en'].includes(n.language),'world.owner.language','"ja" or "en" (not a translated language name)');
  check(object(n.personality),'world.owner.personality','object with English trait keys');
  for(const k of ['pride','greed','loyalty','envy','risk','warmth'])check(integer(n.personality?.[k],0,10),`world.owner.personality.${k}`,'integer 0..10');
  check(Array.isArray(n.values)&&n.values.length>=1&&n.values.length<=20&&n.values.every(v=>text(v,1000)),'world.owner.values','array of 1..20 nonempty strings');
  check(object(o.prices)&&Object.keys(o.prices).length>=1&&Object.keys(o.prices).length<=100&&Object.values(o.prices).every(v=>integer(v,1,1000000000)),'world.prices','object of market item IDs to integer copper prices 1..1000000000');
  str(o.hours,'world.hours',200);str(o.customers,'world.customers',500);
  check(Array.isArray(o.needs)&&o.needs.length>=1&&o.needs.length<=2,'world.needs','array of 1..2 needs');
  for(const [i,need] of (Array.isArray(o.needs)?o.needs.slice(0,2):[]).entries()){
    const n=object(need)?need:{};
    str(n.pain,`world.needs[${i}].pain`,2000);str(n.alternative,`world.needs[${i}].alternative`);
    check(integer(n.people,1,10000000),`world.needs[${i}].people`,'integer 1..10000000');
    check(typeof n.frequency==='number'&&Number.isFinite(n.frequency)&&n.frequency>0&&n.frequency<=1000,`world.needs[${i}].frequency`,'number >0..1000');
    check(integer(n.max_price,0,1000000000),`world.needs[${i}].max_price`,'integer copper 0..1000000000');
  }
  check(Array.isArray(o.relationships)&&o.relationships.length>=1&&o.relationships.length<=12,'world.relationships','array of 1..12 links to existing NPC IDs');
  for(const [i,r] of (Array.isArray(o.relationships)?o.relationships.slice(0,12):[]).entries()){
    str(r?.to_id,`world.relationships[${i}].to_id`,120);str(r?.type,`world.relationships[${i}].type`,100);
    check(integer(r?.strength,-100,100),`world.relationships[${i}].strength`,'integer -100..100');
  }
  invariant(!errors.length,errors.join('; '),'world_schema_invalid');
}
