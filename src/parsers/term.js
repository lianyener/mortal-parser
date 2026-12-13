import path from 'path';
import { GAME_PATH, CACHE, CACHE_FULFILL, REF_MAP } from '../core/state.js';
import { loadJson, getGameJson, getDataJson, isValidJson, exportJson, writeLog } from '../core/io.js';
import { extractMainCharacter } from '../core/relation.js';

// 解析用詞資料
export async function parseTerm(doExport = true) {
  // Helper: 深層賦值
  const safeAssign = (root, keys, value) => {
    let current = root;
    for (let i = 0; i < keys.length - 1; i++) {
      const k = keys[i];
      current[k] ??= {};
      current = current[k];
    }
    current[keys[keys.length - 1]] = value;
  };

  // Regex常數
  const regexNewLine = /\s*\n\s*/gm;
  const regexVoice = /{size=(\d+)}(.*?){\/size}/gm;
  const regexParamN = /{(\d+):N0}/g;
  const regexParamP = /{(\d+):P0}/g;
  const libraryMap = { 1: 'Dead', 2: 'End', 3: 'Achievement' };

  // 讀取資料
  const [data, optionCustom] = await Promise.all([getGameJson('zh-tw', '../Localizations'), getDataJson('option')]);
  if (!isValidJson(data, 'zh-tw', false)) return;

  // 初始化變數
  const dialog = { Story: {} };
  const option = { Story: {} };
  const term = { System: {}, Facility: { Name: {} } };

  // 遍歷項目並處理
  for (const [key, val] of Object.entries(data)) {
    const keys = key.split('/');
    const category = keys[0];
    const type = keys[1] ?? '';
    const id = keys[keys.length - 1];

    switch (category) {
      case 'System':
        if (keys.length >= 3) {
          if (['Start'].includes(type)) break;
          safeAssign(term, [category, type, id], val);
        } else {
          safeAssign(term, [category, id], val);
        }
        break;
      case 'PlayerTalent':
        if (keys.length >= 3) {
          if (['Dialog', 'Format', 'Brother1'].includes(type)) break;
          safeAssign(term, [category, type, id], val);
          if (type === 'Name') CACHE.TERM.TALENT_NAME[id] = val;
          else if (type === 'Desc') CACHE.TERM.TALENT_DESC[id] = val;
        } else writeLog('warn', `"${category}/${id}" has skipped (insufficient depth).`);
        break;
      case 'Special':
      case 'Position':
      case 'PlayerInfo':
      case 'Misc':
      case 'MapPosition':
      case 'Equip':
      case 'CombatCharacter':
      case 'Book':
      case 'BattleSkill':
      case 'Middle':
        if (keys.length >= 3) {
          if (['Dialog', 'Format', 'Brother1'].includes(type)) break;
          safeAssign(term, [category, type, id], val);
        } else writeLog('warn', `"${category}/${id}" has skipped (insufficient depth).`);
        break;
      case 'CombatSkill':
        if (keys.length >= 3) {
          safeAssign(term, [category, type, id], val);
          if (type === 'Name') CACHE.TERM.COMBAT_SKILL[id] = val;
          else if (type === 'Desc') CACHE.TERM.COMBAT_SKILL_DESC[id] = val;
        } else writeLog('warn', `"${category}/${id}" has skipped (insufficient depth).`);
        break;
      case 'Library':
        if (keys.length >= 3) {
          safeAssign(term, [category, type, id], val);
          if (type === 'Title') {
            const libCat = libraryMap[id[0]]?.toUpperCase();
            if (libCat) CACHE[libCat][id] = {};
            else writeLog('warn', `Unknown Library category for "${id}".`);
          }
        } else writeLog('warn', `"${category}/${id}" has skipped (insufficient depth).`);
        break;
      case 'SaveTagGroup':
      case 'SaveTag':
      case 'StatLevel':
      case 'PlayerStat':
      case 'PlayerStatDesc':
      case 'MiddleMenu':
      case 'CombatAction':
      case 'CombatInfo':
      case 'CharacterTitle':
      case 'CharacterIntro0':
      case 'CharacterIntro1':
      case 'CharacterIntro2':
      case 'CharacterIntro3':
      case 'CharacterIntro4':
      case 'MartialStatDisplay':
      case 'MartialCondition':
      case 'DevelopRefund':
      case 'DevelopCondition':
      case 'Develop':
        safeAssign(term, [category, id], val);
        break;
      case 'UpgradeItemRelationDesc':
        safeAssign(term, [category, id], val.replace(regexParamN, '{$1}').replace(regexParamP, '{$1}%'));
        break;
      case 'Character':
        safeAssign(term, [category, id.toLowerCase()], val);
        CACHE.TERM.CHARACTER[id] = val;
        break;
      case 'EnemyTeam':
        safeAssign(term, [category, id.toLowerCase()], val);
        CACHE.TERM.TEAM[id] = val;
        break;
      case 'Facility':
        if (keys[1] === 'Name') term.Facility.Name[id] = val;
        break;
      case 'Story': {
        const text = val.replace(regexNewLine, '').replace(regexVoice, '([*Custom.Voice$1*])$2');
        if (id.startsWith('O_')) option.Story[id] = { _: text, short: optionCustom?.Story?.[id]?.short ?? text };
        else dialog.Story[id] = text;
        break;
      }
      case 'LegendInfo':
      case 'CombatTalking':
      case 'BattleDialog':
        safeAssign(dialog, [category, id], val.replace(regexNewLine, ''));
        break;
    }
  }
  writeLog('log', `Localizations parsed successfully!`);
  CACHE_FULFILL.TERM = true;

  // 處理角色
  REF_MAP.CHARACTER = {};
  for (const key in CACHE.TERM.CHARACTER) {
    const majorNpc = extractMainCharacter(key, false);
    if (majorNpc) {
      // 建立反向參照及Cache
      REF_MAP.CHARACTER[CACHE.TERM.CHARACTER[key]] ??= key;
      CACHE.CHARACTER[majorNpc] ??= {};
    }
  }
  // 補充缺失角色
  CACHE.CHARACTER.special213 = {};
  CACHE.CHARACTER.special214 = {};
  CACHE.CHARACTER.special215 = {};
  CACHE.CHARACTER.special998 = {};

  // 並行輸出結果
  if (doExport)
    await Promise.all([
      exportJson(term, 'term'),
      exportJson(dialog, 'dialog'),
      exportJson(option, 'option'),
      exportJson(CACHE.CHARACTER, 'character'),
      exportJson(CACHE.DEAD, 'dead'),
      exportJson(CACHE.ACHIEVEMENT, 'achievement'),
      exportJson(CACHE.END, 'end')
    ]);
}

