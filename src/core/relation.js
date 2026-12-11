import { REGEX_CHAR_MAJOR, REGEX_CHAR_EXTRA } from './state.js';

// Helper: 提取主要角色
export function extractMainCharacter(charId, convertAlias = true) {
  // 檢查是否為主要角色
  if (REGEX_CHAR_MAJOR.test(charId)) {
    // 特例處理
    if (charId === 'big_trainee_girl_1') {
      if (convertAlias) return 'dio1';
      return undefined;
    }
    if (charId.startsWith('big_trainee')) {
      if (convertAlias) return 'big_shock1';
      return undefined;
    }

    // 檢查額外後綴判斷是否為別名
    const match = charId.match(REGEX_CHAR_EXTRA);
    if (match) {
      if (convertAlias) return match[1];
      return undefined;
    }

    // 正常回傳本身
    return charId;
  }
  // 非主要角色
  else return undefined;
}

// 針對大型關聯陣列建立 Set 索引以加速去重，並追蹤已排序陣列以避免重複排序
const REL_SET_CACHE = new WeakMap();
const REL_SORTED_CACHE = new WeakSet();

// Helper: 合併關聯屬性
export function mergeRelation(targetRel, sourceRel) {
  if (!sourceRel) return targetRel;
  // 遍歷來源
  for (const [category, items] of Object.entries(sourceRel)) {
    const target = targetRel[category];
    // 目標已有該類別則執行合併
    if (target) {
      let targetSet = REL_SET_CACHE.get(target);
      if (!targetSet && target.length >= 8) {
        targetSet = new Set(target);
        REL_SET_CACHE.set(target, targetSet);
      }
      let added = false;
      for (const item of items) {
        if (targetSet) {
          if (!targetSet.has(item)) {
            targetSet.add(item);
            target.push(item);
            added = true;
          }
        } else if (!target.includes(item)) {
          target.push(item);
          added = true;
        }
      }
      if (added || !REL_SORTED_CACHE.has(target)) {
        if (target.length > 1) target.sort();
        REL_SORTED_CACHE.add(target);
      }
    }
    // 目標無該類別則執行拷貝
    else {
      const copied = items.length > 1 ? [...items].sort() : [...items];
      REL_SORTED_CACHE.add(copied);
      targetRel[category] = copied;
    }
  }
  return targetRel;
}

// Helper: 合併重要角色關聯屬性
export function mergeCharacterRelation(rel, charId) {
  const mainCharId = extractMainCharacter(charId);
  if (mainCharId) mergeRelation(rel, { Character: [mainCharId] });
}
