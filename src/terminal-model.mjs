const brands = {work:'Codex', agy:'AGY'};
const reserved = /^(codex|agy|antigravity|work|工作|协调员|coordinator|runtime|微信|you|terminal)$/i;
function shortName(model, lane) {
  const name = (model?.name || model?.id || '').trim();
  const brand = lane === 'work' ? /^GPT[-\s]*/i : /^Gemini[-\s]*/i;
  return name.replace(brand,'').replace(/[-_]/g,' ').replace(/^\s*\d+(?:\.\d+)*(?:\s+|$)/,'')
    .trim().replace(/^\w/, ch => ch.toUpperCase()) || name || brands[lane];
}

export function terminalMembers(work = {}, agy = {}) {
  const catalogs = {work, agy}, names = {}, selected = {}, aliases = new Map();
  for (const [lane, {model, models = []}] of Object.entries(catalogs)) {
    selected[lane] = models.find(m => m.id === model) || {id:model};
    names[lane] = shortName(selected[lane], lane);
  }
  const same = names.work.toLowerCase() === names.agy.toLowerCase();
  function add(alias, lane) {
    if (!alias || reserved.test(alias)) return;
    const key = alias.toLowerCase();
    aliases.set(key, aliases.has(key) && aliases.get(key) !== lane ? null : lane);
  }
  for (const [lane, {models = []}] of Object.entries(catalogs)) {
    if (same || (reserved.test(names[lane]) && names[lane] !== brands[lane])) names[lane] += ' ('+brands[lane]+')';
    for (const item of [...models, selected[lane]]) {
      for (const alias of [shortName(item,lane), item.name, item.id]) add(alias, lane);
    }
  }
  for (const [lane, name] of Object.entries(names)) {
    if (!reserved.test(name)) aliases.set(name.toLowerCase(), lane);
  }
  // 先匹配更长的完整称呼。
  const terms = [...aliases.keys()].filter(a => aliases.get(a)).sort((a,b) => b.length-a.length)
    .map(a => a.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&'));
  const pattern = terms.length && new RegExp('(?<![a-z0-9_@＠])[@＠]('+terms.join('|')+')(?![a-z0-9_@＠]|[.-][a-z0-9_])','gi');
  const greetings = [...terms,'工作\\s*(?:codex|agy|antigravity)','微信\\s*(?:coordinator|runtime)','codex','agy','antigravity','协调员','你','coordinator','you','runtime'];
  const leading = new RegExp('^\\s*(?:[@＠](?:'+greetings.join('|')+')(?=$|[\\s,，、:：])[\\s,，、:：]*)+','i');
  return {
    names,
    routingText: text => pattern ? text.replace(pattern, (_, name) => '@'+brands[aliases.get(name.toLowerCase())]) : text,
    deliveryText: text => text.replace(leading,'')
  };
}

