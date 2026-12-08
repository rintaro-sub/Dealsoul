import type { Row } from './types';

const BASE = (import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/');
export const art = (name: string) => `${BASE}art/${name}.webp`;

const FIXED_SCENES = ['port', 'old_town', 'hill', 'downtown', 'contract_court', 'harbor_lamp', 'attic'];
const FIXED_DISTRICT: Record<string, string> = { contract_court: 'old_town', harbor_lamp: 'port', attic: 'port' };
const SHOPS = ['tavern', 'lodging', 'eatery', 'warehouse', 'stall', 'workshop', 'guild', 'luxury', 'bank', 'trading', 'pawn', 'employment', 'retail', 'magic'];
export const DISTRICTS: { id: string; name: string; icon: string; blurb: string }[] = [
  { id: 'port', name: '港区', icon: '⚓', blurb: '倉庫・市場・酒場。外国船も着く' },
  { id: 'old_town', name: '旧市街', icon: '⚒', blurb: '職人街・ギルド・契約院' },
  { id: 'hill', name: '丘の上', icon: '♜', blurb: '豪商と貴族、金虎会議場' },
  { id: 'downtown', name: '下町', icon: '⌂', blurb: '貧民街と安い労働力' },
];

export function sceneFor(place?: Row): string {
  if (!place) return art('scene_port');
  if (FIXED_SCENES.includes(place.id)) return art(`scene_${place.id}`);
  const shop = place.shop_type === 'contract' ? null : place.shop_type;
  if (shop && SHOPS.includes(shop)) return art(`shop_${shop}`);
  if (place.shop_type === 'contract') return art('scene_contract_court');
  const district = place.district_id;
  return art(`scene_${FIXED_SCENES.includes(district) ? district : 'port'}`);
}
export function districtOf(place?: Row): string {
  if (!place) return 'port';
  if (DISTRICTS.some(d => d.id === place.id)) return place.id;
  return place.district_id || FIXED_DISTRICT[place.id] || 'port';
}

const PORTRAITS = new Set(['mina', 'tina', 'volk', 'jig', 'noe', 'glad_ironheart', 'leonard_ardel', 'mary_stone', 'garan_vest', 'celestia_orm', 'bordeaux', 'lin_fa', 'edward_hargrave', 'mother_irza']);
export const portraitFor = (id?: string) => id && PORTRAITS.has(id) ? art(`npc_${id}`) : null;
export const PLAYER_PORTRAIT = art('npc_player');
