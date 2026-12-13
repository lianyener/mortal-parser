import { CACHE, REF_MAP, REGEX_RELATIONSHIP, REGEX_TIME, REGEX_CONDITION, REGEX_ENEMY_STAT, REGEX_STAT_PREFIX, REGEX_CAMEL_KEBAB, REGEX_UNDERSCORE, STAGE_MAP, LOVER_MAP, STAT_MAP } from './state.js';
import { writeLog, removeUid, getGameJson, isValidJson } from './io.js';
import { mergeRelation } from './relation.js';

// Helper: 轉換比較運算符
export function convertComparison(operator, inverse = false) {
  switch (operator) {
    case 'Less':
      return inverse ? '≥' : '<';
    case 'LessEqual':
      return inverse ? '>' : '≤';
    case 'Greater':
      return inverse ? '≤' : '>';
    case 'GreaterEqual':
      return inverse ? '<' : '≥';
    case 'NotEqual':
      return inverse ? '=' : '≠';
    default:
      return inverse ? '≠' : '=';
  }
}

// Helper: 轉換邏輯運算符
export function convertLogic(operator, inverse = false) {
  return (operator === 'OR') === inverse ? '[*Custom.And*]' : '[*Custom.Or*]';
}

// Helper: 計算機率
export function calcProbability(statement) {
  // 例外處理
  const setError = () => {
    if (statement.left.includes('~')) statement.left = `[*Custom.Random*]${statement.left}`;
  };

  // 解析範圍
  const parts = statement.left.split('~').map((s) => parseInt(s.trim(), 10));
  if (parts.length !== 2 || isNaN(parts[0]) || isNaN(parts[1])) {
    writeLog('warn', `Invalid range format "${statement.left}".`);
    return setError();
  }

  // 解析計算用數值
  const min = Math.min(parts[0], parts[1]);
  const max = Math.max(parts[0], parts[1]);
  const target = parseInt(statement.right, 10);
  const total = max - min + 1;

  // 無法計算
  if (total <= 0 || isNaN(target)) return setError();

  // 計算符合條件的數量
  let count = 0;
  switch (statement.symbol) {
    case '≤':
    case '<=':
      count = Math.min(max, target) - min + 1;
      break;
    case '<':
      count = Math.min(max, target - 1) - min + 1;
      break;
    case '≥':
    case '>=':
      count = max - Math.max(min, target) + 1;
      break;
    case '>':
      count = max - Math.max(min, target + 1) + 1;
      break;
    case '=':
    case '==':
      count = target >= min && target <= max ? 1 : 0;
      break;
    default:
      writeLog('warn', `Unknown operator "${statement.symbol}".`);
      return setError();
  }

  // 修正範圍外數值並回存
  statement.left = '[*Custom.Probability*]';
  statement.right = `${Math.min(100, Math.round((Math.max(0, count) / total) * 100))}%`;
  statement.symbol = ':';
}

// Helper: 格式化旗標設定
export function handleFlagStatement(flagId, val, script, symbol = '=', isEffect = false) {
  // 初始化變數
  const statement = { left: `[*Label.Flag,${flagId}.0*]`, right: val, symbol, brackets: { left: '[%', right: '%]' } };

  // Helper: 調整旗標格式
  const formatFlag = (flagItem, index) => {
    const type = flagItem.type ?? '';
    statement.left = `[*Label.${type}Flag,${flagId}.${index}*]`;

    // 效果不加括號
    if (isEffect) statement.brackets = { left: '', right: '' };

    // 判斷旗標是否設定對應值
    if (flagItem?.value?.[val]) {
      statement.right = `[*Flag.${flagId}.${index}.${val}*]`;

      // 對應遊戲中幾個在Flag預設為0時把Flag=1寫成Flag+1的狀況
      if (symbol === '+' && (val === 1 || val === '1' || val === -1 || val === '-1')) statement.symbol = '=';
    }
  };

  // 取得旗標緩存
  const flagItems = CACHE.FLAG?.[flagId]?.data;
  if (flagItems && flagItems.length > 0) {
    // 通用設定
    formatFlag(flagItems[0], 0);

    // 確認劇本特殊設定（含 script 與選填 effect）
    if (script) {
      for (let i = 0; i < flagItems.length; i++) {
        if (flagItems[i].script?.includes(script) || flagItems[i].effect?.includes(script)) {
          formatFlag(flagItems[i], i);
          break;
        }
      }
    }
    // 劇本特殊設定未確認標記
    else if (flagItems.length > 1) {
      statement.left = `[*Flag.${flagId}.X*]`;
      statement.right = `[*Flag.${flagId}.X.${val}*]`;
    }
  } else {
    writeLog('warn', `Flag "${flagId}" in script "${script ?? 'none'}" data not found.`);
  }

  // 回傳內容
  statement.text = `${statement.brackets.left}${statement.left}${statement.symbol}${statement.right}${statement.brackets.right}`;
  return statement;
}

// Helper: 組合判斷式
export function handleStatement(var1, operator, var2, script, inverse = false) {
  // 初始化變數
  const val = var2?.name ?? var2;
  const symbol = convertComparison(operator, inverse);
  let statement = { left: var1.name, right: val, symbol, brackets: { left: '[%', right: '%]' }, rel: {} };

  // 特殊格式判斷
  switch (var1.type) {
    case 'Random':
      calcProbability(statement);
      break;
    case 'Condition':
      statement.right = `[*Flag.Match.${val}*]`;
      break;
    case 'GroupFlagYesNo':
      statement.right = `[*Flag.YesNo.${val}*]`;
      break;
    case 'Develop':
    case 'Book':
    case 'Achievement': {
      const isOne = val === 1 || val === '1';
      const isZero = val === 0 || val === '0';
      if ((['≥', '='].includes(symbol) && isOne) || (symbol === '>' && isZero)) {
        statement.symbol = '=';
        statement.right = `[*Flag.Own.1*]`;
      } else if ((['≤', '='].includes(symbol) && isZero) || (symbol === '<' && isOne)) {
        statement.symbol = '=';
        statement.right = `[*Flag.Own.0*]`;
      }
      break;
    }
    case 'Flag':
      statement = handleFlagStatement(var1?.flag, val, script, symbol);
      statement.rel = {};
      break;
    case 'PlayerStat':
      // 判斷屬性值是否為心上人
      if (var1.name === '[*Label.Stat,lover*]') {
        statement.right = `[*PlayerInfo.Lover.${val}*]`;

        // 增加關聯角色
        const loverId = LOVER_MAP[val];
        if (loverId) {
          statement.right = `[*Label.Character,${loverId}*]`;
          mergeRelation(statement.rel, { Character: [loverId] });
        }
      }
      break;
  }

  // 合併關聯資料
  mergeRelation(statement.rel, var1.rel);
  mergeRelation(statement.rel, var2?.rel ?? {});

  // 回傳內容
  statement.text = `${statement.brackets.left}${statement.left}${statement.symbol}${statement.right}${statement.brackets.right}`;
  return statement;
}

// Helper: 組合條件式
export async function getCondition(conditionData, name, inverse = false) {
  // 初始化參數
  const rules = [];
  const rels = [];

  // 解析條件並組合
  for (const item of conditionData._items ?? conditionData ?? []) {
    const rule = [];
    const rel = {};
    for (const subItem of item._items ?? []) {
      const var1 = await getStatGroup(subItem._value1._name);
      const var2 = await getStatGroup(subItem._value2._name);
      const statement = handleStatement(var1, subItem._compareOp, var2, null, inverse);
      rule.push(statement.text);
      mergeRelation(rel, statement.rel);
    }

    if (rule.length > 0) {
      rules.push(rule.join(convertLogic(item._logicOp, inverse)));
      rels.push(rel);
    } else writeLog('warn', `1 rule of Condition "${name}" skipped.`);
  }

  // 無效條件
  if (rules.length === 0) return { name: `[*Custom.InvalidCondition,${name}*]`, rel: {} };

  // 複數條件(遊戲中理論上沒有)
  if (rules.length > 1) writeLog('warn', `Multi-Condition on "${name}".`);

  // 回傳第一個條件式
  return { name: rules[0], rel: rels[0] ?? {} };
}

// Helper: 取得屬性值變數的Key
export function getStatKey(type, statItem) {
  switch (type) {
    case '好感度':
      return statItem._relationship?._name;
    case '風雲史':
      return statItem._libraryAchieve?._name;
    case '技能':
    case '天賦':
      return (statItem._talentData ?? statItem._talent)?._name;
    case '遊戲時間':
      return statItem._gameTime?._name;
    case '書籍':
    case '秘笈等級':
      return statItem._book?._name;
    case '常數':
      return statItem._constant;
    case '貴重品':
      return statItem._specialItem?._name;
    case '已開發項目':
    case '開發項目等級':
      return statItem._upgradeItemData?._name;
    case '旗標':
      return statItem._flag?._name;
    case '條件設定':
      return statItem._condition?._name;
    case '角色數值':
      return statItem._stat?._name;
    case '隨機值':
      return `${statItem._randomMin}~${statItem._randomMax}`;
    case '雜物':
      return statItem._misc?._name;
    case '數值群組':
      return statItem._statGroup?._name;
    default:
      return null;
  }
}

// Helper: 嘗試取得Id (Misc/Special/Book/Talent/Equip)
export async function queryItemId(key, ref, dir) {
  // 嘗試取得Cache
  let id = ref?.[key];
  if (id) return id;

  // 無Cache嘗試讀檔
  const data = await getGameJson(key, dir);
  id = data?._id ?? data?._key ?? data?.Value;
  if (id) return (ref[key] = id);

  writeLog('warn', `Querying id of "${key}" failed.`);
  return 'Unknown';
}

// Helper: 轉換名稱格式
export function toKebab(str) {
  return str.replace(REGEX_CAMEL_KEBAB, '$1-$2').replace(REGEX_UNDERSCORE, '-').toLowerCase();
}

// 進行中的 Stat / StatGroup 解析 Promise，防止並發重複計算
const INFLIGHT_STAT = new Map();
const INFLIGHT_GROUP = new Map();

// 取得屬性值變數
export async function getStat(statItem) {
  // 判斷類別並取得鍵值
  const type = statItem._checkType ?? statItem._type ?? '角色數值';
  const key = getStatKey(type, statItem);
  const statId = key ? `${type}:${key}` : null;

  if (statId) {
    if (CACHE.STAT[statId]) return CACHE.STAT[statId];
    if (INFLIGHT_STAT.has(statId)) return await INFLIGHT_STAT.get(statId);
  }

  // 解析內容
  const promise = (async () => {
    try {
      switch (type) {
        case '好感度': {
          const subId = key.toLowerCase().replace(REGEX_RELATIONSHIP, '$1');
          return { name: `[*Label.Relationship,${subId}*]`, type: 'Relationship', rel: { Character: [subId] } };
        }
        case '風雲史': {
          const subId = removeUid(key);
          return { name: `[*Label.Achievement,${subId}*]`, type: 'Achievement', rel: { Achievement: [subId] } };
        }
        case '天賦':
        case '技能': {
          const subId = await queryItemId(key, REF_MAP.TALENT, 'PlayerTalentData');
          return { name: `[*Label.Talent,${subId}*]`, type: 'Talent', rel: { Talent: [subId] } };
        }
        case '遊戲時間': {
          const subId = removeUid(key);

          // 遊戲目前時間
          if (subId === 'PlayerGameTime') {
            return { name: `[*Custom.GameTime*]`, type: 'GameTime' };
          }

          // 時間常數
          if (REGEX_TIME.test(subId)) {
            const data = await getGameJson(key, 'GameTimeData');
            const { Year, Month, Stage } = data?.GameTime ?? { Year: 0, Month: 0, Stage: 0 };
            return { name: `[*Custom.GameTimeText,${Year},${Month},${STAGE_MAP[Stage] ?? '0'}*]`, type: 'TimeData' };
          }

          // 時間變數
          CACHE.TIME[subId] = {};
          return { name: `[*Label.Time,${subId}*]`, type: 'TimeVar', rel: { Time: [subId] } };
        }
        case '書籍': {
          const subId = await queryItemId(key, REF_MAP.BOOK, 'Book');
          return { name: `[*Label.Book,${subId}*]`, type: 'Book', rel: { Book: [subId] } };
        }
        case '秘笈等級': {
          const subId = await queryItemId(key, REF_MAP.BOOK, 'Book');
          return { name: `[*Label.Book,${subId}*]LV`, type: 'BookLevel', rel: { Book: [subId] } };
        }
        case '常數':
          return { name: key, type: 'Constant' };
        case '貴重品': {
          const subId = await queryItemId(key, REF_MAP.SPECIAL, 'SpecialItem');
          return { name: `[*Label.Special,${subId}*]`, type: 'Special', rel: { Special: [subId] } };
        }
        case '已開發項目': {
          const subId = await queryItemId(key, REF_MAP.EQUIP, 'UpgradeItemData');
          return { name: `[*Label.Equip,${subId}*]`, type: 'Equip', rel: { Equip: [subId] } };
        }
        case '開發項目等級': {
          const subId = await queryItemId(key, REF_MAP.EQUIP, 'UpgradeItemData');
          return { name: `[*Label.Equip,${subId}*]LV`, type: 'EquipLevel', rel: { Equip: [subId] } };
        }
        case '旗標': {
          const subId = removeUid(key);
          return { name: `[*Label.Flag,${subId}*]`, type: 'Flag', flag: subId, rel: { Flag: [subId] } };
        }
        case '條件設定': {
          const data = await getGameJson(key, 'ConditionResultData');
          if (!isValidJson(data, key)) {
            return { name: `[*Custom.InvalidCondition,${key}*]`, type: 'Condition', rel: {} };
          }
          const condition = await getCondition(data, key);
          return { name: `[*Custom.Condition*][${condition.name.replace(REGEX_CONDITION, '$1')}]`, type: 'Condition', rel: condition.rel };
        }
        case '角色數值': {
          const subId = removeUid(key);

          // 非主角屬性值
          const matched = subId.match(REGEX_ENEMY_STAT);
          if (matched) {
            return { name: `[*Label.Enemy,${matched[1]}*][*PlayerStat.${toKebab(matched[2])}*]`, type: 'EnemyStat' };
          }

          // 主角屬性值
          const statName = toKebab(subId.replace(REGEX_STAT_PREFIX, ''));
          return { name: `[*Label.Stat,${STAT_MAP[statName] ?? statName}*]`, type: 'PlayerStat' };
        }
        case '隨機值':
          return { name: key, type: 'Random' };
        case '雜物': {
          const subId = await queryItemId(key, REF_MAP.MISC, 'Misc');
          return { name: `[*Label.Misc,${subId}*]`, type: 'Misc', rel: { Misc: [subId] } };
        }
        case '數值群組':
          return await getStatGroup(key);
        default:
          writeLog('error', `Parsing statVar type "${type}" unknown.`);
          return { name: type, type: 'UnknownType' };
      }
    } catch (err) {
      writeLog('error', `Parsing statVar type "${type}" failed.`, err.stack);
      return { name: `Error(${type})`, type: 'Error' };
    }
  })();

  if (statId) {
    INFLIGHT_STAT.set(statId, promise);
  }
  try {
    const result = await promise;
    if (statId) CACHE.STAT[statId] ??= result;
    return result;
  } finally {
    if (statId) INFLIGHT_STAT.delete(statId);
  }
}

// 取得屬性值變數群組
export async function getStatGroup(fileName) {
  // 判斷是否有Cache或進行中的解析
  const groupId = removeUid(fileName);
  if (CACHE.GROUP[groupId]) return CACHE.GROUP[groupId];
  if (INFLIGHT_GROUP.has(groupId)) return await INFLIGHT_GROUP.get(groupId);

  const promise = (async () => {
    // 讀取屬性值變數群組資料
    const data = await getGameJson(fileName, 'StatGroupVariable');
    if (!isValidJson(data, groupId)) return { name: `Error(${groupId})`, type: 'Error' };

    // 初始化並記錄屬性值變數群組資料
    const groupType = data._groupType;
    const stats = [];
    const names = [];
    const result = { rel: {} };

    // 取得屬性值資料
    for (const value of data._value) {
      const stat = await getStat(value);
      stats.push(stat);
      names.push(stat.name);
      mergeRelation(result.rel, stat.rel);
    }

    // 判斷是否為群組
    if (names.length > 1) {
      switch (groupType) {
        case 'Sum':
          result.name = names.join('+');
          break;
        case 'Max':
        case 'Min':
          result.name = `[*Custom.${groupType}*](${names.join(',')})`;
          break;
        case 'Multiply':
          result.name = names.join('×');
          break;
        case 'Or':
          result.name = `(${names.join('[*Custom.Or*]')})`;
          break;
        case 'And':
          result.name = `(${names.join('[*Custom.And*]')})`;
          break;
        default:
          writeLog('warn', `Unknown StatGroup type: "${groupType}".`);
          result.name = names.join(',');
      }
      result.type = 'Group';
    } else if (names.length === 1) {
      result.name = names[0];
      result.type = stats[0].type;
      const flag = stats[0]?.flag;
      if (flag) result.flag = flag;
    } else {
      writeLog('warn', `"${groupId}" skipped (empty group).`);
      return { name: `Error(${groupId})`, type: 'Error', rel: {} };
    }

    // 儲存內容並回傳
    CACHE.GROUP[groupId] ??= result;
    return result;
  })();

  INFLIGHT_GROUP.set(groupId, promise);
  try {
    return await promise;
  } finally {
    INFLIGHT_GROUP.delete(groupId);
  }
}
