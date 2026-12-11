import { LOG_STATS } from './src/core/state.js';
import { registerParsers, executeDirectly, executeOptionally, loadCache } from './src/core/cacheLoader.js';
import { parseTerm } from './src/parsers/term.js';
import { parseFlag } from './src/parsers/flag.js';
import { parseCombatEffect } from './src/parsers/combatEffect/index.js';
import { parseMisc, parseSpecial, parseTalent, parseBook, parseEquip, parseBattleSkill } from './src/parsers/items.js';
import { parseEnemy } from './src/parsers/enemy.js';
import { parseStatGroup } from './src/parsers/statGroup.js';
import { parseCondition, parseSwitch, parseDice } from './src/parsers/logic.js';
import { parseMission } from './src/parsers/mission.js';
import { parsePosition } from './src/parsers/position.js';
import { parseCombat } from './src/parsers/combat.js';
import { parseBattle } from './src/parsers/battle.js';
import { parseScript } from './src/parsers/script.js';
import { organizeOutputData } from './src/pipeline/organize.js';
import { parseLocalization } from './src/pipeline/localization.js';
// 註冊各類別解析器 [解析策略, 解析函式]
registerParsers({
  // 強制解析
  TERM: [executeDirectly, parseTerm],
  MISC: [executeDirectly, parseMisc],
  SPECIAL: [executeDirectly, parseSpecial],
  TALENT: [executeDirectly, parseTalent],
  BOOK: [executeDirectly, parseBook],
  EQUIP: [executeDirectly, parseEquip],
  EFFECT: [executeDirectly, parseCombatEffect],
  COMBATCHARACTER: [executeDirectly, parseEnemy],
  // 非強制解析
  SKILL: [executeOptionally, parseBattleSkill],
  FLAG: [executeOptionally, parseFlag],
  GROUP: [executeOptionally, parseStatGroup],
  MISSION: [executeOptionally, parseMission],
  TRIGGER: [executeOptionally, parseMission],
  POSITION: [executeOptionally, parsePosition],
  CONDITION: [executeOptionally, parseCondition],
  SWITCH: [executeOptionally, parseSwitch],
  DICE: [executeOptionally, parseDice],
  COMBAT: [executeOptionally, parseCombat],
  BATTLE: [executeOptionally, parseBattle],
  SCRIPT: [executeOptionally, parseScript]
});
export {
  parseTerm,
  parseFlag,
  parseMisc,
  parseSpecial,
  parseCombatEffect,
  parseTalent,
  parseBook,
  parseEquip,
  parseBattleSkill,
  parseEnemy,
  parseStatGroup,
  parseCondition,
  parseSwitch,
  parseDice,
  parseMission,
  parsePosition,
  parseCombat,
  parseBattle,
  parseScript,
  organizeOutputData,
  parseLocalization
};
export async function parser(method) {
  LOG_STATS.warn = 0;
  LOG_STATS.error = 0;
  switch (method.toLowerCase()) {
    case 'test':
      await parseBattleSkill();
      break;
    case 'all':
      await loadCache(
        [
          'MISC',
          'SPECIAL',
          'EFFECT',
          'TALENT',
          'SKILL',
          'COMBATCHARACTER',
          'FLAG',
          'TERM',
          'BOOK',
          'EQUIP',
          'GROUP',
          'MISSION',
          'POSITION',
          'CONDITION',
          'SWITCH',
          'DICE',
          'COMBAT',
          'BATTLE',
          'SCRIPT'
        ],
        true
      );
      await organizeOutputData();
      await parseLocalization();
      break;
    case 'locale':
      await parseLocalization();
      break;
    case 'switch':
      await parseSwitch();
      break;
    case 'dice':
      await parseDice();
      break;
    case 'condition':
      await parseCondition();
      break;
    case 'position':
      await parsePosition();
      break;
    case 'mission':
      await parseMission();
      break;
    case 'flag':
      await parseFlag();
      break;
    case 'term':
      await parseTerm();
      break;
    case 'effect':
      await parseCombatEffect();
      break;
    case 'combat':
      await parseCombat();
      break;
    case 'enemy':
      await parseEnemy();
      break;
    case 'battle':
      await parseBattle();
      break;
    case 'script':
      await parseScript();
      break;
    default:
      process.exit(1);
  }
  const color = LOG_STATS.error > 0 ? '\u001b[1;31m' : LOG_STATS.warn > 0 ? '\u001b[1;33m' : '\u001b[1;32m';
  console.log(`${color}Finished "${method}": ${LOG_STATS.warn} warning(s), ${LOG_STATS.error} error(s).\u001b[0m`);
}
