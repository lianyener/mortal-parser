import { CACHE, REGEX_RELATIONSHIP } from '../../core/state.js';
import { getGameJson, isValidJson, removeUid, writeLog } from '../../core/io.js';
import { mergeRelation, mergeCharacterRelation } from '../../core/relation.js';
import { handleFlagStatement, convertComparison, queryItemId } from '../../core/expression.js';

// 語意化階段順序
export const PHASE_ORDER = ['Condition', 'Passive', 'Init', 'BeforeAction', 'InitAction', 'AfterAction', 'Attacked', 'AfterResult', 'Remove'];

// CombatActionTriggerType -> 語意化階段對應
export const TRIGGER_PHASE_MAP = {
  動作開始前: 'BeforeAction',
  初始化動作: 'InitAction',
  動作開始後: 'AfterAction',
  回合結束前: 'AfterAction',
  回合結束後: 'AfterResult',
  被攻擊後: 'Attacked'
};

// CombatCharacterType -> 相對對象 Key / Term（持有者本身省略，對方顯示「對方」）
export function charKey(type) {
  if (type === '敵方' || type === 'Enemy') return 'Custom.Opponent';
  if (type === '雙方' || type === 'Both') return 'Custom.Both';
  return '';
}

export function charTerm(type) {
  const key = charKey(type);
  return key ? `[*${key}*]` : '';
}

// 絕對對象 Term（供 CombatEventAction 使用，固定指向玩家/敵人）
function absCharTerm(type) {
  if (type === '敵方' || type === 'Enemy') return '[*Custom.Enemy*]';
  if (type === '雙方' || type === 'Both') return '[*Custom.Both*]';
  return '[*Custom.Player*]';
}

// CombatStatType -> Term
const COMBAT_STAT_MAP = {
  體力: 'stamina',
  內力: 'internal',
  輕功: 'dexterity',
  暗器: 'weapon',
  拳掌: 'fist',
  刀劍: 'sword',
  嘴力: 'talking',
  抗毒: 'poison-resistance',
  抗麻: 'paralysis-resistance',
  毒藥: 'poison-value',
  麻痺: 'paralysis-value',
  心相: 'mental',
  儒學: 'confucianism',
  釋學: 'buddhism',
  道學: 'taoism',
  形意: 'xingyi',
  防禦: 'defence',
  命中: 'hit',
  暗器命中: 'weapon-hit',
  迴避: 'dodge',
  捅人格檔: 'attack-parry',
  備揍格檔: 'block-parry',
  傷害減免: 'damage-absorb',
  暗器傷害: 'weapon-damage',
  嘴功傷害: 'talk-damage',
  所有傷害: 'all-damage',
  額外暗器骰: 'weapon-dice',
  額外武器骰: 'attack-dice',
  捅人傷害: 'attack-damage',
  絕招傷害: 'ultimate-damage',
  嘴攻機率: 'talk-rate',
  捅人機率: 'attack-rate',
  暗器機率: 'weapon-rate',
  備揍機率: 'block-rate',
  絕招機率: 'ultimate-rate',
  命運: 'fate'
};

const SIX_STATS = ['體力', '內力', '輕功', '暗器', '拳掌', '刀劍'];

export function statKey(statType) {
  const key = COMBAT_STAT_MAP[statType];
  return key ? `CombatStat.${key}` : 'Custom.Unknown';
}

export function statTerm(statType) {
  const key = COMBAT_STAT_MAP[statType];
  if (key) return `[*CombatStat.${key}*]`;
  return statType ?? '[*Custom.Unknown*]';
}

export function statKeyList(statTypes) {
  if (!Array.isArray(statTypes) || statTypes.length === 0) return ['Custom.Unknown'];
  const unique = [...new Set(statTypes)];
  if (SIX_STATS.every((s) => unique.includes(s))) {
    const rest = unique.filter((s) => !SIX_STATS.includes(s));
    return ['CombatStat.six-stats', ...rest.map(statKey)];
  }
  return unique.map(statKey);
}

export function statListTerm(statTypes) {
  return statKeyList(statTypes)
    .map((k) => `[*${k}*]`)
    .join('、');
}

// 組合「依 X (rate) 提升/降低 Y」的多語系參數化句型
export function formatScaleEffect(srcKey, rateStr, dstKeys, { isIncrease = true, dstChar = '' } = {}) {
  const keys = Array.isArray(dstKeys) ? dstKeys : [dstKeys];
  if (!dstChar) {
    if (keys.length === 1) {
      return `[*EffectText.${isIncrease ? 'ScaleIncrease' : 'ScaleDecrease'},${srcKey},${rateStr},${keys[0]}*]`;
    }
    if (keys.length === 2) {
      return `[*EffectText.${isIncrease ? 'ScaleIncrease2' : 'ScaleDecrease2'},${srcKey},${rateStr},${keys[0]},${keys[1]}*]`;
    }
  }
  const dstText = keys.map((k) => `[*${k}*]`).join('、');
  const verb = isIncrease ? '[*EffectText.StatUp*]' : '[*EffectText.StatDown*]';
  return `[*EffectText.AccordingToRate,${srcKey},${rateStr}*]:${dstChar}${dstText}${verb}`;
}

// CombatActionType -> Term
const ACTION_MAP = {
  無動作: 'idle',
  嘴砲: 'curse',
  捅人: 'attack',
  暗器: 'weapon',
  備揍: 'block',
  絕招: 'ultimate',
  絕招1: 'ultimate',
  絕招2: 'ultimate',
  絕招3: 'ultimate'
};

export function actionKey(actionType) {
  const key = ACTION_MAP[actionType];
  return `CombatAction.${key ?? 'action'}`;
}

export function actionTerm(actionType) {
  return `[*${actionKey(actionType)}*]`;
}

export function actionListTerm(actionTypes, joiner = '[*Custom.Or*]') {
  if (!Array.isArray(actionTypes) || actionTypes.length === 0) return '[*CombatAction.any-attack*]';
  const unique = [...new Set(actionTypes.map(actionTerm))];
  return unique.join(joiner);
}

// 攻擊三布林 (_attackAction / _weaponAction / _ultimateAction) -> 文字
export function attackFlagsTerm(attack, weapon, ultimate, joiner = '[*Custom.Or*]') {
  const list = [];
  if (attack) list.push('[*CombatAction.attack*]');
  if (weapon) list.push('[*CombatAction.weapon*]');
  if (ultimate) list.push('[*CombatAction.ultimate*]');
  if (list.length === 3) return '[*CombatAction.any-attack*]';
  if (list.length === 0) return '[*CombatAction.none*]';
  return list.join(joiner);
}

// CombatCrazyMode -> Term
export function crazyModeTerm(mode) {
  switch (mode) {
    case 'Attack':
      return '[*CombatAction.attack*]';
    case 'Weapon':
      return '[*CombatAction.weapon*]';
    case 'AttackWeapon':
      return '[*CombatAction.attack*][*Custom.Or*][*CombatAction.weapon*]';
    case 'Block':
      return '[*CombatAction.block*]';
    case 'Talk':
      return '[*CombatAction.curse*]';
    case 'Ultimate':
      return '[*CombatAction.ultimate*]';
    default:
      return '[*CombatAction.none*]';
  }
}

// CombatDamageType -> Key / Term
export function damageTypeKey(damageType) {
  return damageType === '氣力' ? 'PlayerStat.sp' : 'PlayerStat.hp';
}

export function damageTypeTerm(damageType) {
  return `[*${damageTypeKey(damageType)}*]`;
}

// 數字格式化（消除浮點數雜訊）
export function formatNum(val, decimals = 2) {
  if (val == null || Number.isNaN(val)) return '0';
  const factor = 10 ** decimals;
  const rounded = Math.round(val * factor) / factor;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export function formatPctVal(rate) {
  return formatNum((rate ?? 0) * 100);
}

export function formatPct(rate, signed = false) {
  const num = Math.round((rate ?? 0) * 10000) / 100;
  const str = `${formatNum(num)}%`;
  if (signed && num > 0) return `+${str}`;
  return str;
}

export function formatSigned(val) {
  const num = Number(val ?? 0);
  if (num > 0) return `+${formatNum(num)}`;
  return formatNum(num);
}

// DiceStatItem 格式化：同時顯示公式與範圍，如 10+5d6(15~40) 或 5d6(5~30)
export function formatDice(diceStat, defaultSides = 6) {
  if (!diceStat) return '0';
  const base = diceStat._base ?? 0;
  const dice = diceStat._dice ?? 0;
  const sides = diceStat._sides ?? defaultSides;

  if (dice <= 0) return `${base}`;
  const min = base + dice;
  const max = base + dice * sides;
  const formula = base > 0 ? `${base}+${dice}d${sides}` : `${dice}d${sides}`;
  return `${formula}(${min}~${max})`;
}

// 純骰子數 (如 N 顆 6 面骰)
export function formatSimpleDice(dice, sides = 6) {
  return formatDice({ _base: 0, _dice: dice, _sides: sides }, sides);
}

// 機率前綴（100% 時省略）
export function probPrefix(rate) {
  if (rate == null || rate >= 1) return '';
  return `[*EffectText.Prob,${formatPctVal(rate)}*]`;
}

// 條件包覆 Helper
export function wrapCond(condText, nodes) {
  if (!condText) return nodes;
  return [
    {
      form: 'branch',
      type: 'Condition',
      text: '',
      branches: [{ index: 0, text: condText, content: nodes }]
    }
  ];
}

// 檢查 VFX 是否有效（有 Prefab/Sound/Duration 任一）
export function hasVfx(vfxItem) {
  if (!vfxItem) return false;
  return Boolean(vfxItem.Sound?._name || vfxItem.Duration > 0 || vfxItem.Position);
}

export function vfxNode() {
  return { form: 'perform', type: 'Perform', text: '◇[*Custom.VFX*]' };
}

// 建立每個 Effect 的解析上下文
export function createEffectContext(effectId, metaIndex, sharedCaches) {
  const phases = Object.fromEntries(PHASE_ORDER.map((p) => [p, []]));
  const rel = { pre: {}, post: {}, intra: {}, to: {} };

  const resolveEffectRef = (ref) => {
    const fileName = ref?._name;
    if (!fileName) return null;
    const meta = metaIndex.byFile.get(fileName);
    if (meta) return meta;
    // 嘗試去掉 UID 或 .json 再找
    const clean = removeUid(fileName);
    const byKey = metaIndex.byKey.get(clean);
    if (byKey) return byKey;
    return { id: clean, state: 'Effect', show: false, label: `[*Label.Effect,${clean}*]` };
  };

  const resolveEffectByKey = (key) => {
    if (!key) return null;
    const meta = metaIndex.byKey.get(key);
    if (meta) return meta;
    return { id: key, state: 'Effect', show: false, label: `[*Label.Effect,${key}*]` };
  };

  const addRel = (dir, obj) => {
    if (!obj || !rel[dir]) return;
    mergeRelation(rel[dir], obj);
  };

  const addNode = (phase, node) => {
    if (!node) return;
    const target = phases[phase] ?? phases.Passive;
    if (Array.isArray(node)) target.push(...node);
    else target.push(node);
  };

  const addBranch = (phase, condText, nodes) => {
    if (!nodes || nodes.length === 0) return;
    addNode(phase, wrapCond(condText, nodes));
  };

  const hiddenMark = (meta) => (meta && !meta.show ? '*' : '');

  const formatEffectTag = (meta, relDir = 'post') => {
    if (!meta) return '[*CombatSkill.Name.Unknown*]';
    if (relDir) addRel(relDir, { Effect: [meta.id] });
    return meta.label;
  };

  const formatApplyState = (item, { relDir = 'post', verb = '[*Custom.Add*]', includeVfx = false } = {}) => {
    if (!item?._effect) return [];
    const meta = resolveEffectRef(item._effect);
    if (!meta) return [];
    const nodes = [];
    const show = hiddenMark(meta);
    const prob = probPrefix(item._castRate ?? 1);
    const count = (item._castCount ?? 1) > 1 ? `×${item._castCount}` : '';
    const tag = formatEffectTag(meta, relDir);
    const target = charTerm(item._castType ?? '我方');
    nodes.push({ form: 'effect', type: 'State', text: `${show}${prob}${target}${verb}${tag}${count}` });
    if (includeVfx && hasVfx(item._vfxItem)) nodes.push(vfxNode());
    return nodes;
  };

  const formatDialogs = async (dialogs) => {
    if (!Array.isArray(dialogs) || dialogs.length === 0) return [];
    const nodes = [{ form: 'effect', type: 'Dialog', text: '◇[*Custom.EventDialog*]' }];
    for (const dialogItem of dialogs) {
      if (!dialogItem?._key) continue;
      const dialogChar = dialogItem._character ?? '';
      let charLabel = '';
      let dialogType = 'character';

      if (dialogChar.startsWith('第三者', 2) && dialogItem._characterKey?._name) {
        const charId = await queryItemId(dialogItem._characterKey._name, sharedCaches.character, 'StoryMappingItem');
        charLabel = `[*CombatCharacter.Name.${charId}*]`;
        mergeCharacterRelation(rel.intra, charId);
      } else if (dialogChar.startsWith('我方')) {
        charLabel = '[*Custom.Player*]';
      } else if (dialogChar.startsWith('敵方')) {
        charLabel = '[*Custom.Enemy*]';
      }

      if (dialogChar.endsWith('心想')) dialogType = 'think';
      else if (dialogChar.endsWith('旁白')) dialogType = 'narrative';

      const text = `${charLabel}[*DialogType.${dialogType}*]「[*CombatTalking.${dialogItem._key}*]」`;
      nodes.push({ form: 'perform', type: 'Dialog', text });
    }
    return nodes;
  };

  const formatDialogKeys = (keys, speaker = '') => {
    if (!Array.isArray(keys) || keys.length === 0) return [];
    const valid = keys.filter(Boolean);
    if (valid.length === 0) return [];
    const nodes = [{ form: 'effect', type: 'Dialog', text: '◇[*Custom.EventDialog*]' }];
    for (const key of valid) {
      nodes.push({ form: 'perform', type: 'Dialog', text: `${speaker}[*DialogType.character*]「[*CombatTalking.${key}*]」` });
    }
    return nodes;
  };

  const formatFlagEffect = (flagRef, value, symbol = '=') => {
    if (!flagRef?._name) return null;
    const flagId = removeUid(flagRef._name);
    const stat = handleFlagStatement(flagId, value, effectId, symbol, true);
    addRel('post', { Flag: [flagId] });
    return { form: 'effect', type: 'Flag', text: stat.text };
  };

  const formatFlagCondition = (flagRef, op, value) => {
    if (!flagRef?._name) return null;
    const flagId = removeUid(flagRef._name);
    const symbol = convertComparison(op);
    const stat = handleFlagStatement(flagId, value, effectId, symbol, false);
    addRel('pre', { Flag: [flagId] });
    return stat.text;
  };

  return {
    effectId,
    phases,
    rel,
    sharedCaches,
    resolveEffectRef,
    resolveEffectByKey,
    addRel,
    addNode,
    addBranch,
    hiddenMark,
    formatEffectTag,
    formatApplyState,
    formatDialogs,
    formatDialogKeys,
    formatFlagEffect,
    formatFlagCondition
  };
}

// C_Effect_Base 通用包裝器：自動處理 _trigger 階段、動作條件、旗標條件
export function withEffectBase(actionFn) {
  return async (data, ctx) => {
    const phase = TRIGGER_PHASE_MAP[data._trigger] ?? 'BeforeAction';
    const conds = [];

    // 旗標條件
    if (data._checkFlag && data._flagData?._name) {
      const flagCond = ctx.formatFlagCondition(data._flagData, data._flagOp, data._flagValue ?? 0);
      if (flagCond) conds.push(flagCond);
    }

    // 動作條件
    if (data._condition && Array.isArray(data._typeList) && data._typeList.length > 0) {
      const actor = charTerm(data._character);
      const actions = actionListTerm(data._typeList);
      let resultSuffix = '';
      if (data._checkSuccess) {
        if (!data._success) {
          resultSuffix = '[*Custom.Failed*]';
        } else if (data._checkHit) {
          resultSuffix = data._hit ? '[*Custom.Hit*]' : '[*Custom.NotHit*]';
        } else {
          resultSuffix = '[*Custom.Success*]';
        }
      }
      conds.push(`[%${actor}[*Custom.Use*]${actions}${resultSuffix}%]`);
    }

    const innerNodes = await actionFn(data, ctx, phase);
    if (!innerNodes || innerNodes.length === 0) return;

    if (conds.length > 0) {
      ctx.addBranch(phase, conds.join('[*Custom.And*]'), innerNodes);
    } else {
      ctx.addNode(phase, innerNodes);
    }
  };
}

// 解析 S_059 中引用的 CombatEventAction（與 parseCombat 保持格式一致）
export async function parseCombatEventAction(actionRef, ctx) {
  if (!actionRef?._type || !actionRef?._name) return [];
  const type = actionRef._type;
  const key = actionRef._name;
  const data = await getGameJson(key, type);
  if (!isValidJson(data, key)) {
    return [{ form: 'effect', type: 'System', text: '※[*Custom.Unknown*]' }];
  }

  const statTermMap = { 血量: 'hp', 氣力: 'sp', 血量值: 'hp', 氣力值: 'sp', 毒藥: 'poison-value', 麻痺: 'paralysis-value' };
  const stateTypeMap = { 新增: 'Add', 移除: 'Remove', 無法動作: 'BanAction' };

  switch (type) {
    case 'CombatEventActionCrazyMode':
      return [{ form: 'effect', type: 'Action', text: `${absCharTerm(data._character)}[*Custom.ForceAction*]:${crazyModeTerm(data._mode)}` }];
    case 'CombatEventActionIdleRound':
      return [{ form: 'effect', type: 'Action', text: `[*Custom.Both*][*Custom.IdleRound,${data._rounds}*]` }];
    case 'CombatEventActionDialog':
      return await ctx.formatDialogs(data._dialogs);
    case 'CombatEventActionFlagRound': {
      const flagId = removeUid(data._flag._name);
      const flagLeft = handleFlagStatement(flagId, undefined, ctx.effectId, '=', true).left;
      ctx.addRel('post', { Flag: [flagId] });
      return [{ form: 'effect', type: 'Flag', text: `${flagLeft}=[*Custom.Round*]+${data._add}` }];
    }
    case 'CombatEventActionLoadScene':
      return [{ form: 'effect', type: 'System', text: '◎[*Custom.EndCombat*]' }];
    case 'CombatEventActionModifyFlag': {
      const node = ctx.formatFlagEffect(data._flag, data._state, '=');
      return node ? [node] : [];
    }
    case 'CombatEventActionModifyStat':
    case 'CombatEventActionModifyWeaponValue': {
      const unit = data._valueType === '百分比' ? '%' : '';
      const vfx = data._useVFX ? '([*Custom.VFX*])' : '';
      const sign = data._value >= 0 ? '+' : '';
      const stat = `[*PlayerStat.${statTermMap[data._type] ?? 'Unknown'}*]`;
      return [{ form: 'effect', type: 'Stat', text: `${absCharTerm(data._character)}${stat}${sign}${data._value}${unit}${vfx}` }];
    }
    case 'CombatEventActionPunchSupport': {
      const meta = ctx.resolveEffectRef(data._support);
      return [{ form: 'effect', type: 'Action', text: `${ctx.formatEffectTag(meta, 'intra')}[*Custom.Attacked*]` }];
    }
    case 'CombatEventActionRelationshipAttack': {
      const charId = data._relationshipData._name.toLowerCase().replace(REGEX_RELATIONSHIP, '$1');
      const vfx = data._useVFX ? '([*Custom.VFX*])' : '';
      ctx.addRel('intra', { Character: [charId] });
      return [{ form: 'effect', type: 'Action', text: `[*Label.Character,${charId}*][*Custom.RelationshipAttack*]${vfx}` }];
    }
    case 'CombatEventActionRemoveAllStateEffect':
      return [{ form: 'effect', type: 'State', text: `${absCharTerm(data._character)}[*Custom.RemoveAllState*]` }];
    case 'CombatEventActionRemoveAllSupport':
      return [
        {
          form: 'effect',
          type: 'State',
          text: `${absCharTerm(data._character)}${data._removeAll ? '[*Custom.RemoveAllSupport*]' : `[*Custom.RemoveRandomSupport,${data._count ?? '1'}*]`}`
        }
      ];
    case 'CombatEventActionSetStoryScript':
      ctx.addRel('to', { Script: [data._name] });
      return [{ form: 'effect', type: 'System', text: `◎[*Custom.CombatNextScript*][*Label.Script,${data._name}*]` }];
    case 'CombatEventActionStateEffect': {
      const meta = ctx.resolveEffectRef(data._effect);
      const verb = `[*Custom.${stateTypeMap[data._type] ?? 'Unknown'}*]`;
      const tag = ctx.formatEffectTag(meta, data._type === '新增' ? 'post' : 'pre');
      return [{ form: 'effect', type: 'State', text: `${ctx.hiddenMark(meta)}${absCharTerm(data._character)}${verb}${tag}` }];
    }
    case 'CombatEventActionReduceEffectCount': {
      const meta = ctx.resolveEffectRef(data._effect);
      const tag = ctx.formatEffectTag(meta, 'pre');
      return [{ form: 'effect', type: 'State', text: `${ctx.hiddenMark(meta)}${absCharTerm(data._character)}${tag}[*Custom.Reduce,${data._amount}*]` }];
    }
    case 'CombatEventActionShowImage':
      return [{ form: 'perform', type: 'Perform', text: '◇[*Custom.ShowImage*]' }];
    case 'CombatEventActionVFX':
      return [vfxNode()];
    case 'CombatEventActionCount': {
      const branches = [];
      for (const item of data._items ?? []) {
        const actions = [];
        for (const sub of item.Actions ?? []) {
          actions.push(...(await parseCombatEventAction(sub, ctx)));
        }
        branches.push({ index: 0, text: `[*Custom.Count*]=${item.Count}`, content: actions });
      }
      return [{ form: 'branch', type: 'Count', text: '', branches }];
    }
    default:
      writeLog('warn', `Unknown CombatEventAction type "${type}" in effect "${ctx.effectId}".`);
      return [{ form: 'effect', type: 'System', text: `※[*Custom.Unknown*](${type})` }];
  }
}

// 驗證是否已存在於 CACHE.TERM（輔助除錯，保留匯出）
export function hasTermCombatSkill(key) {
  return Boolean(CACHE.TERM?.COMBAT_SKILL?.[key]);
}
