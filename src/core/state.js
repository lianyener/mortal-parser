// 路徑常數
export const GAME_PATH = './Game';
export const DATA_PATH = './Data';

// 全域緩存
export const CACHE = {
  MISC: null,
  SPECIAL: null,
  TALENT: null,
  EFFECT: null,
  EFFECT_FULL: null,
  BOOK: null,
  EQUIP: null,
  SKILL: null,
  COMBATCHARACTER: null,
  FLAG: null,
  GROUP: {},
  GROUPSTAT: {},
  CONDITION: null,
  SWITCH: null,
  DICE: null,
  MISSION: null,
  TRIGGER: null,
  COMBAT: null,
  COMBAT_FULL: null,
  BATTLE: null,
  POSITION: null,
  SCRIPT: null,
  SCRIPT_FULL: null,
  SCRIPT_INDEX: {},
  SCRIPT_FREE: {},
  STAT: {},
  TIME: {},
  DEAD: {},
  END: {},
  ACHIEVEMENT: {},
  CHARACTER: {},
  TERM: { COMBAT_SKILL: {}, COMBAT_SKILL_DESC: {}, TALENT_NAME: {}, TALENT_DESC: {}, CHARACTER: {}, TEAM: {} }
};
export const CACHE_FULFILL = {
  MISC: false,
  SPECIAL: false,
  TALENT: false,
  EFFECT: false,
  BOOK: false,
  EQUIP: false,
  SKILL: false,
  COMBATCHARACTER: false,
  FLAG: false,
  GROUP: false,
  CONDITION: false,
  SWITCH: false,
  DICE: false,
  MISSION: false,
  TRIGGER: false,
  COMBAT: false,
  BATTLE: false,
  POSITION: false,
  SCRIPT: false,
  TERM: false
};
export const REF_MAP = { CHARACTER: {}, MISC: {}, SPECIAL: {}, TALENT: {}, BOOK: {}, EQUIP: {}, COMBATCHARACTER: {} };

// 重複使用之Regex規則
export const REGEX_UID = /(_\d+)(\.json)?$/;
export const REGEX_EXT = /(\.json|\.lua)$/;
export const REGEX_TIME = /第.年..?月.旬/;
export const REGEX_CAMEL_KEBAB = /([a-z])([A-Z])/g;
export const REGEX_UNDERSCORE = /_/g;
export const REGEX_RELATIONSHIP = /^relationship_(.+?)(?:_[^_]+)?_\d+$/i;
export const REGEX_STAT_PREFIX = /^(Player|Faction)_/;
export const REGEX_ENEMY_STAT = /enemy_(\d{3})_(\w+)/i;
export const REGEX_CHAR_EXTRA = /^(\w+)_(\d+|young|upper|lower|look|hand)(_\d+)?$/;
export const REGEX_CHAR_MAJOR = /^(dio\d+|big|girl\d+|special\d+|sister\d+|brother\d+|master|player)(_\w+)*$/;
export const REGEX_CONDITION = /^\[%(.+)%\]$/;

// 參照用常數
export const STAGE_MAP = { 上旬: '1', 中旬: '2', 下旬: '3' };
export const LOVER_MAP = { 0: 'sister1', 1: 'girl1', 2: 'girl2', 3: 'girl5', 4: 'girl9', 5: 'girl6', 6: 'girl7', 7: 'girl8', 8: 'girl4' };
export const STAT_MAP = {
  防禦: 'combat-defence',
  備揍防禦: 'combat-defence',
  攻擊: 'combat-attack',
  爆發: 'combat-attack-dice',
  攻擊爆擊: 'combat-attack-dice',
  攻擊骰子: 'combat-attack-dice',
  暗器攻擊: 'combat-weapon',
  暗器威力: 'combat-weapon',
  暗器爆發: 'combat-weapon-dice',
  暗器爆擊: 'combat-weapon-dice',
  暗器骰子: 'combat-weapon-dice',
  暗器命中補正: 'combat-weapon-hit',
  絕招: 'combat-ultimate',
  血量: 'hp',
  抗毒: 'poison-resistance',
  抗麻: 'paralysis-resistance',
  毒素累積: 'poison-value',
  毒藥累積: 'poison-value',
  麻痺累積: 'paralysis-value'
};
export const CACHE_PRIORITY = [
  ['MISC', 'SPECIAL', 'FLAG', 'TERM', 'SKILL'],
  ['EFFECT'],
  ['TALENT'],
  ['BOOK', 'EQUIP', 'COMBATCHARACTER'],
  ['GROUP'],
  ['MISSION', 'TRIGGER', 'POSITION', 'CONDITION', 'SWITCH', 'DICE', 'COMBAT', 'BATTLE'],
  ['SCRIPT']
];

export const LOG_STATS = { warn: 0, error: 0 };
