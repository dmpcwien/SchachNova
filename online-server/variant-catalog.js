/* Wire descriptors are deliberately narrower than the complete rules registry.
 * Only variants whose board, figures and move syntax both clients can display
 * enter a room. Unsupported entries stay local/bot until adapters exist. */
import format from "../app/src/main/assets/online-board-format.js";

const base = {
  standard: ['Klassisch'], chess960: ['Schach960', { castling960:true }],
  threecheck: ['Drei-Schach', { checks:true }], kingofthehill: ['King of the Hill'],
  atomic: ['Atomschach', { kings:'atomic' }], crazyhouse: ['Crazyhouse', { reserves:true }],
  horde: ['Horde', { kings:'horde' }], racingkings: ['Racing Kings'],
  duck: ['Entenschach', { kings:'atomic', notation:'uci-duck' }],
};

export function roomCatalog(ids, registry = {}) {
  const variants = [];
  for (const id of ids) {
    if (!/^[a-z][a-z0-9-]{0,29}$/.test(id)) continue;
    const builtin = Object.hasOwn(base, id) ? base[id] : null;
    const item = builtin
      ? { width:8, height:8, symbols:'PNBRQK', label:builtin[0], kings:'both', ...builtin[1] }
      : Object.hasOwn(registry, id) && registry[id];
    if (!item || !format.supportsShape({ ...item, id }) || typeof item.label !== 'string' ||
        !item.label.trim() || item.label.length > 56) continue;
    if (!builtin && (item.online !== true || item.notation !== 'uci' ||
        !['both','horde','atomic','nonroyal','fivecheck'].includes(item.kings))) continue;
    variants.push({
      id, label:item.label, width:item.width, height:item.height, notation:format.extinctionId(id)?'uci-extinction':format.placementId(id)?'uci-placement':(item.notation??'uci'), symbols:item.symbols,
      reserves:item.reserves === true, castling960:item.castling960 === true,
      checks:item.checks === true, kings:item.kings, ep:item.engine === 'berolina' ? 'berolina' : 'square',
    });
  }
  return { type:'catalog', version:1, variants };
}
