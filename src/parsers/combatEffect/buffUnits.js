import {
  charTerm,
  statKey,
  statKeyList,
  statListTerm,
  formatScaleEffect,
  actionListTerm,
  attackFlagsTerm,
  crazyModeTerm,
  formatNum,
  formatPct,
  formatPctVal,
  formatSigned,
  probPrefix,
  hasVfx,
  vfxNode
} from './common.js';

// Factory: 設定精通/戰術等級 (B_Stat_005/014/015/016/017)
function makeSetLevelHandler(statKeyName) {
  return (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Stat',
      text: `[*EffectText.SetTo,CombatStat.${statKeyName},${data._level}*]`
    });
  };
}

// Factory: 精通/戰術等級提升數值 (B_Stat_006/018/019/020/021)
function makeLevelBoostStatHandler(statKeyName) {
  return (data, ctx) => {
    const stats = statListTerm(data._relationStat);
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Stat',
      text: `[*EffectText.PerLevel,CombatStat.${statKeyName}*]:${stats}${formatPct(data._rate, true)}`
    });
  };
}

export const BUFF_UNIT_HANDLERS = {
  // === B_Action ===
  B_Action_001: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Action',
      text: `[*Custom.ForceAction*]:${crazyModeTerm(data._mode)}`
    });
    if (data._flag?._name) {
      const flagNode = ctx.formatFlagEffect(data._flag, data._flagState ?? 0, '=');
      if (flagNode) ctx.addNode('Remove', flagNode);
    }
  },

  B_Action_002: (_data, ctx) => {
    ctx.addNode('Passive', { form: 'effect', type: 'Defence', text: '[*EffectText.Invincible*]' });
  },

  B_Action_003: (data, ctx) => {
    const condModes = data._conditionModes ?? [];
    if (condModes.length === 0) {
      ctx.addNode('Passive', {
        form: 'effect',
        type: 'Action',
        text: `[*Custom.ForceAction*]:${crazyModeTerm(data._defaultMode)}`
      });
      return;
    }

    const branches = [];
    for (const cm of condModes) {
      const tags = (cm._existAnyEffects ?? []).map((e) => ctx.formatEffectTag(ctx.resolveEffectRef(e), 'pre')).filter(Boolean);
      const condText = `[%[*Custom.Have*]${tags.join('[*Custom.Or*]')} %]`.replace(' %]', '%]');
      branches.push({
        index: 0,
        text: condText,
        content: [{ form: 'effect', type: 'Action', text: `[*Custom.ForceAction*]:${crazyModeTerm(cm._mode)}` }]
      });
    }
    branches.push({
      index: 0,
      text: '[*EffectText.Other*]',
      content: [{ form: 'effect', type: 'Action', text: `[*Custom.ForceAction*]:${crazyModeTerm(data._defaultMode)}` }]
    });
    ctx.addNode('Passive', { form: 'branch', type: 'Condition', text: '', branches });
  },

  B_Action_006: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Damage',
      text: `[*EffectText.CritDice*]${formatSigned(data._addDice)}`
    });
  },

  // === B_Damage ===
  B_Damage_001: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Damage',
      text: `[*EffectText.Damage*]${formatPct(data._rate, true)}`
    });
  },

  B_Damage_002: (data, ctx) => {
    const actions = actionListTerm(data._actionType);
    const srcKey = statKey(data._statType);
    ctx.addBranch('AfterAction', `[%[*Custom.Use*]${actions}%]`, [
      {
        form: 'effect',
        type: 'Damage',
        text: `[*EffectText.ScaleIncrease,${srcKey},${formatPct(data._rate)},EffectText.Damage*]`
      }
    ]);
  },

  B_Damage_003: (data, ctx) => {
    const actions = actionListTerm(data._actionType);
    ctx.addBranch('AfterAction', `[%[*Custom.Use*]${actions}%]`, [
      { form: 'effect', type: 'Damage', text: `[*EffectText.Damage*]${formatPct(data._rate, true)}` }
    ]);
  },

  B_Damage_004: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Damage',
      text: `[*EffectText.PerLevel,CombatStat.strategy-level*]:[*EffectText.Damage*]${formatPct(data._rate, true)}`
    });
  },

  B_Damage_005: (data, ctx) => {
    const actions = actionListTerm(data._actionType);
    ctx.addBranch('AfterAction', `[%[*Custom.Use*]${actions}%]`, [
      {
        form: 'effect',
        type: 'Damage',
        text: `[*EffectText.ScaleIncrease,PlayerStat.disposition,${formatPct(data._rate)},EffectText.Damage*]`
      }
    ]);
  },

  B_Damage_006: (data, ctx) => {
    const actions = actionListTerm(data._actionType);
    ctx.addBranch('AfterAction', `[%[*Custom.Use*]${actions}%]`, [
      {
        form: 'effect',
        type: 'Damage',
        text: `[*EffectText.ScaleIncrease,PlayerStat.sp,${formatPct(data._rate)},EffectText.Damage*]`
      }
    ]);
  },

  B_Damage_007: (data, ctx) => {
    const actions = actionListTerm(data._actionTypes);
    const target = charTerm(data._checkCharacter ?? '敵方');
    const joiner = data._checkMode === '全部都持有' ? '[*Custom.And*]' : '[*Custom.Or*]';
    const tags = (data._existEffects ?? []).map((e) => ctx.formatEffectTag(ctx.resolveEffectRef(e), 'pre')).filter(Boolean);
    const cond = `[%[*Custom.Use*]${actions}%][*Custom.And*][%${target}[*Custom.Have*]${tags.join(joiner)}%]`;
    ctx.addBranch('AfterAction', cond, [
      { form: 'effect', type: 'Damage', text: `[*EffectText.Damage*]${formatPct(data._rate, true)}` }
    ]);
  },

  // === B_Defence ===
  B_Defence_001: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Defence',
      text: `[*EffectText.DamageAbsorb*]${formatPct(data._rate, true)}`
    });
  },

  B_Defence_003: async (data, ctx) => {
    if ((data._minHealth ?? 0) > 0) {
      ctx.addNode('Passive', {
        form: 'effect',
        type: 'Defence',
        text: `[*EffectText.MinHealth,${data._minHealth}*]`
      });
    }
    const blockNodes = [{ form: 'effect', type: 'Defence', text: '[*EffectText.DamageAbsorb*]+100%' }];
    if (data._activeBlockDialog && data._blockDialog?.length) {
      blockNodes.push(...(await ctx.formatDialogs(data._blockDialog)));
    }
    if (hasVfx(data._blockVFX)) blockNodes.push(vfxNode());
    ctx.addBranch('AfterAction', `[%[*PlayerStat.hp*]≤${data._blockHealth ?? 10}%]`, blockNodes);

    const removeNodes = [];
    if ((data._resotreHealthRate ?? 0) > 0) {
      removeNodes.push({
        form: 'effect',
        type: 'Stat',
        text: `[*EffectText.Restore,${formatPct(data._resotreHealthRate)},CombatStat.max-hp*]`
      });
    }
    if (data._flagData?._name) {
      const f = ctx.formatFlagEffect(data._flagData, data._flagValue ?? 0, '=');
      if (f) removeNodes.push(f);
    }
    if (data._activeRemoveDialog && data._removeDialog?.length) {
      removeNodes.push(...(await ctx.formatDialogs(data._removeDialog)));
    }
    if (removeNodes.length > 0) ctx.addNode('Remove', removeNodes);
  },

  B_Defence_004: (data, ctx) => {
    const actions = attackFlagsTerm(data._attackAction ?? true, data._weaponAction ?? true, data._ultimateAction ?? true);
    const prob = probPrefix(data._rate ?? 1);
    const extras = [];
    if ((data._blockCount ?? 0) > 0) extras.push(`[*EffectText.BlockCount,${data._blockCount}*]`);
    if (data._remove) extras.push('[*EffectText.RemoveAfterTrigger*]');
    const suffix = extras.length > 0 ? ` (${extras.join(' / ')})` : '';

    const nodes = [
      {
        form: 'effect',
        type: 'Defence',
        text: `${prob}[*EffectText.DamageAbsorb*]${formatPct(data._damageAbsort ?? 1, true)}${suffix}`
      }
    ];
    if (hasVfx(data._blockVFX)) nodes.push(vfxNode());
    ctx.addBranch('Attacked', `[%[*Custom.Opponent*][*Custom.Use*]${actions}%]`, nodes);
  },

  B_Defence_005: async (data, ctx) => {
    const actions = actionListTerm(data._actions);
    const countText = (data._count ?? 1) > 0 ? ` ([*EffectText.BlockCount,${data._count ?? 1}*])` : '';
    const blockNodes = [{ form: 'effect', type: 'Defence', text: `[*EffectText.DamageAbsorb*]+100%${countText}` }];
    if (data._beforeDialogs?.length) blockNodes.push(...(await ctx.formatDialogs(data._beforeDialogs)));
    if (hasVfx(data._blockVFX)) blockNodes.push(vfxNode());
    ctx.addBranch('Attacked', `[%[*Custom.Opponent*][*Custom.Use*]${actions}%]`, blockNodes);

    const removeNodes = [];
    for (const item of data._removeStateItem ?? []) {
      removeNodes.push(...ctx.formatApplyState(item, { relDir: 'post' }));
    }
    if (data._flagData?._name) {
      const f = ctx.formatFlagEffect(data._flagData, data._flagValue ?? 0, '=');
      if (f) removeNodes.push(f);
    }
    if (data._removeDialogs?.length) removeNodes.push(...(await ctx.formatDialogs(data._removeDialogs)));
    if (removeNodes.length > 0) ctx.addNode('Remove', removeNodes);
  },

  B_Defence_006: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Defence',
      text: `[*EffectText.MaxDamageCap,${formatPctVal(data._rate ?? 1)}*]`
    });
  },

  // === B_Heath ===
  B_Heath_001: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Defence',
      text: `[*EffectText.MinHealth,${data._minHealth ?? 1}*]`
    });
  },

  B_Heath_002: (data, ctx) => {
    const nodes = [];
    if ((data._healthRate ?? 0) > 0) {
      nodes.push({
        form: 'effect',
        type: 'Stat',
        text: `[*EffectText.Restore,${formatPct(data._healthRate)},CombatStat.max-hp*]`
      });
    }
    if ((data._weaponValue ?? 0) > 0) {
      nodes.push({
        form: 'effect',
        type: 'Stat',
        text: `[*CombatStat.poison-value*]、[*CombatStat.paralysis-value*]-${data._weaponValue}`
      });
    }
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    if (nodes.length === 0) return;

    const threshold = data._threshold ?? 100;
    if (threshold <= 100) {
      ctx.addBranch('AfterResult', `[%[*PlayerStat.hp*]<${formatNum(threshold)}%%]`, nodes);
    } else {
      ctx.addNode('AfterResult', nodes);
    }
  },

  // === B_Stamina ===
  B_Stamina_001: (data, ctx) => {
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Stat',
      text: `[*PlayerStat.sp*]${formatSigned(data._addStamina ?? 1)}`
    });
  },

  B_Stamina_002: (data, ctx) => {
    ctx.addNode('Init', {
      form: 'effect',
      type: 'Stat',
      text: `[*PlayerStat.sp*]${formatSigned(data._initStamina ?? 1)}`
    });
  },

  B_Stamina_003: (data, ctx) => {
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Stat',
      text: `[*EffectText.PerLevel,CombatStat.strategy-level*]:[*PlayerStat.sp*]${formatSigned(data._rate ?? 1)}`
    });
  },

  B_Stamina_004: (data, ctx) => {
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Stat',
      text: `[*EffectText.PerCombo*]:[*PlayerStat.sp*]${formatSigned(data._rate ?? 1)}`
    });
  },

  B_Stamina_005: (data, ctx) => {
    ctx.addBranch('AfterResult', '[%[*CombatInfo.dodgeSuccess*]%]', [
      { form: 'effect', type: 'Stat', text: `[*PlayerStat.sp*]${formatSigned(data._addStamina ?? 1)}` }
    ]);
  },

  B_Stamina_006: (data, ctx) => {
    const target = charTerm(data._castType ?? '我方');
    ctx.addBranch('AfterResult', '[%[*Custom.Use*][*CombatAction.any-attack*][*Custom.Hit*]%]', [
      {
        form: 'effect',
        type: 'Stat',
        text: `[*EffectText.PerCombo*]:${target}[*PlayerStat.sp*]${formatSigned(data._staminaRate ?? 1)}`
      }
    ]);
  },

  B_Stamina_007: (data, ctx) => {
    const owner = charTerm(data._owner ?? '我方');
    const tags = (data._states ?? []).map((s) => ctx.formatEffectTag(ctx.resolveEffectRef(s), 'pre')).filter(Boolean);
    ctx.addBranch('Remove', `[%${owner}${tags.join('[*Custom.Or*]')}[*EffectText.OnRemoved*]%]`, [
      { form: 'effect', type: 'Stat', text: `[*PlayerStat.sp*]${formatSigned(data._addStamina ?? 1)}` }
    ]);
  },

  // === B_Stat ===
  B_Stat_001: (data, ctx) => {
    const srcKey = statKey(data._statType);
    const dstChar = charTerm(data._character ?? '我方');
    const dstKeys = statKeyList(data._relationStat);
    const rate = data._rate ?? 0;
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Stat',
      text: formatScaleEffect(srcKey, formatPct(Math.abs(rate)), dstKeys, { isIncrease: rate >= 0, dstChar })
    });
  },

  B_Stat_002: (data, ctx) => {
    const srcKey = statKey(data._statType);
    const rate = data._rate ?? 0;
    ctx.addNode('Init', {
      form: 'effect',
      type: 'Stat',
      text: formatScaleEffect(srcKey, formatPct(Math.abs(rate)), 'PlayerStat.sp', { isIncrease: rate >= 0 })
    });
  },

  B_Stat_003: (data, ctx) => {
    const target = charTerm(data._target ?? '我方');
    const stats = statListTerm(data._statType);
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Stat',
      text: `${target}${stats}${formatPct(data._rate, true)}`
    });
  },

  B_Stat_004: (data, ctx) => {
    const profKeys = [];
    if (data._confucianism) profKeys.push('CombatStat.confucianism');
    if (data._buddhism) profKeys.push('CombatStat.buddhism');
    if (data._taoism) profKeys.push('CombatStat.taoism');
    if (data._xingyi) profKeys.push('CombatStat.xingyi');
    let perLevelText;
    if (profKeys.length === 1) {
      perLevelText = `[*EffectText.PerLevel,${profKeys[0]}*]`;
    } else if (profKeys.length === 3 && !data._xingyi && data._confucianism && data._buddhism && data._taoism) {
      perLevelText = '[*EffectText.PerLevel,CombatStat.three-teachings*]';
    } else {
      perLevelText = profKeys.map((k) => `[*EffectText.PerLevel,${k}*]`).join('、');
    }
    const stats = statListTerm(data._statType);
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Stat',
      text: `${perLevelText}:${stats}${formatPct(data._rate, true)}`
    });
  },

  B_Stat_005: makeSetLevelHandler('strategy-level'),
  B_Stat_006: makeLevelBoostStatHandler('strategy-level'),

  B_Stat_007: (data, ctx) => {
    ctx.addNode('Init', {
      form: 'effect',
      type: 'Stat',
      text: `[*EffectText.SetTo,CombatStat.combo,${data._combo ?? 0}*]`
    });
  },

  B_Stat_008: (data, ctx) => {
    const srcKey = data._statType === '毒藥' ? 'CombatStat.poison-value' : 'CombatStat.paralysis-value';
    const dstChar = charTerm(data._character ?? '我方');
    const dstKeys = statKeyList(data._relationStat);
    const rate = data._rate ?? 0;
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Stat',
      text: formatScaleEffect(srcKey, formatPct(Math.abs(rate)), dstKeys, { isIncrease: rate >= 0, dstChar })
    });
  },

  B_Stat_009: (data, ctx) => {
    const pctStats = new Set(['命中', '暗器命中', '迴避', '捅人格檔', '備揍格檔', '傷害減免', '所有傷害', '捅人傷害', '絕招傷害']);
    const target = charTerm(data._target ?? '我方');
    const statTypes = data._statType ?? [];
    const stats = statListTerm(statTypes);
    const unit = statTypes.length > 0 && statTypes.every((s) => pctStats.has(s)) ? '%' : '';
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Stat',
      text: `${target}${stats}${formatSigned(data._addValue ?? 0)}${unit}`
    });
  },

  B_Stat_010: (data, ctx) => {
    const target = charTerm(data._target ?? '我方');
    if (data._poison) {
      ctx.addNode('BeforeAction', { form: 'effect', type: 'Stat', text: `${target}[*CombatStat.poison-value*]${formatSigned(data._poison)}` });
    }
    if (data._paralyzed) {
      ctx.addNode('BeforeAction', { form: 'effect', type: 'Stat', text: `${target}[*CombatStat.paralysis-value*]${formatSigned(data._paralyzed)}` });
    }
  },

  B_Stat_011: (data, ctx) => {
    const target = charTerm(data._character ?? '我方');
    const stats = statListTerm(data._relationStat);
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Stat',
      text: `[*EffectText.PerCombo*]:${target}${stats}${formatSigned(data._rate ?? 0)}`
    });
  },

  B_Stat_012: (data, ctx) => {
    const srcKeys = statKeyList(data._statTypes);
    const dstChar = charTerm(data._character ?? '我方');
    const dstKeys = statKeyList(data._relationStat);
    const rate = data._rate ?? 0;
    const text =
      srcKeys.length === 1
        ? formatScaleEffect(srcKeys[0], formatPct(Math.abs(rate)), dstKeys, { isIncrease: rate >= 0, dstChar })
        : `[*EffectText.AccordingTo*]${srcKeys.map((k) => `[*${k}*]`).join('、')}(${formatPct(Math.abs(rate))}):${dstChar}${dstKeys.map((k) => `[*${k}*]`).join('、')}${rate >= 0 ? '[*EffectText.StatUp*]' : '[*EffectText.StatDown*]'}`;
    ctx.addNode('Passive', { form: 'effect', type: 'Stat', text });
  },

  B_Stat_013: (data, ctx) => {
    ctx.addBranch('AfterAction', '[%[*Custom.Use*][*CombatAction.ultimate*]%]', [
      { form: 'effect', type: 'Damage', text: `[*EffectText.Damage*]${formatPct(data._rate, true)}` }
    ]);
  },

  B_Stat_014: makeSetLevelHandler('buddhism'),
  B_Stat_015: makeSetLevelHandler('taoism'),
  B_Stat_016: makeSetLevelHandler('confucianism'),
  B_Stat_017: makeSetLevelHandler('xingyi'),
  B_Stat_018: makeLevelBoostStatHandler('buddhism'),
  B_Stat_019: makeLevelBoostStatHandler('taoism'),
  B_Stat_020: makeLevelBoostStatHandler('confucianism'),
  B_Stat_021: makeLevelBoostStatHandler('xingyi'),

  B_Stat_022: (_data, ctx) => {
    ctx.addNode('Passive', { form: 'effect', type: 'Action', text: '[*EffectText.LockUltimate*]' });
  },

  B_Stat_023: (data, ctx) => {
    const target = charTerm(data._target ?? '我方');
    const stats = statListTerm(data._statType);
    ctx.addBranch('BeforeAction', '[%[*EffectText.HasSupport*]%]', [
      { form: 'effect', type: 'Stat', text: `${target}${stats}${formatPct(data._rate, true)}` }
    ]);
  },

  B_Stat_024: (data, ctx) => {
    const dstKeys = statKeyList(data._relationStat);
    const rate = data._rate ?? 0;
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Stat',
      text: formatScaleEffect('CombatStat.total-martial', formatPct(Math.abs(rate)), dstKeys, { isIncrease: rate >= 0 })
    });
  },

  B_Stat_025: (data, ctx) => {
    const target = charTerm(data._character ?? '我方');
    const dstKeys = statKeyList(data._relationStat);
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Stat',
      text: formatScaleEffect('CombatStat.lost-hp', formatPct(data._rate), dstKeys, { isIncrease: true, dstChar: target })
    });
  },

  B_Stat_026: (data, ctx) => {
    const isEnemyCheck = data._checkTarget === '敵方' || data._checkTarget === 'Enemy';
    const srcKey = statKey(data._statType);
    const dstChar = charTerm(data._castTarget ?? '我方');
    const dstKeys = statKeyList(data._relationStat);
    const rate = data._rate ?? 0;
    const pct = formatPct(Math.abs(rate));
    const cap = (data._maxValue ?? 0) > 0 ? ` ([*EffectText.Max,${data._maxValue}*])` : '';
    const phase = data._updateEveryRound ? 'BeforeAction' : 'Passive';

    let body;
    if (data._useComplement && !dstChar && dstKeys.length === 1) {
      const tpl = isEnemyCheck
        ? rate >= 0
          ? 'ScaleOpponentComplementIncrease'
          : 'ScaleOpponentComplementDecrease'
        : rate >= 0
          ? 'ScaleComplementIncrease'
          : 'ScaleComplementDecrease';
      body = `[*EffectText.${tpl},${srcKey},${pct},${dstKeys[0]}*]`;
    } else {
      body = formatScaleEffect(srcKey, pct, dstKeys, { isIncrease: rate >= 0, dstChar });
    }
    ctx.addNode(phase, { form: 'effect', type: 'Stat', text: `${body}${cap}` });
  },

  B_Stat_027: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Stat',
      text: `[*EffectText.AdditionalCombo,${formatSigned(data._addCombo ?? 1)}*]`
    });
  },

  B_Stat_028: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Stat',
      text: `[*EffectText.ScaleRatioIncrease,CombatStat.total-martial,${data._max ?? 350},${formatPct(data._rate ?? 1)},CombatStat.intention*]`
    });
  },

  B_Stat_029: (_data, ctx) => {
    ctx.addNode('Passive', { form: 'effect', type: 'Defence', text: '[*EffectText.IgnoreTalkDebuff*]' });
  },

  B_Stat_030: (_data, ctx) => {
    ctx.addNode('Passive', { form: 'effect', type: 'Damage', text: '[*EffectText.IgnoreDamageAbsorb*]' });
  },

  // === B_Talk_Stat ===
  B_Talk_Stat_001: (data, ctx) => {
    const target = charTerm(data._target ?? '我方');
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Damage',
      text: `${target}[*CombatStat.talk-damage*]${formatSigned(data._rate ?? 0)}%`
    });
  },

  // === B_Weapon_Stat ===
  B_Weapon_Stat_001: (data, ctx) => {
    const target = charTerm(data._target ?? '我方');
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Stat',
      text: `${target}[*CombatStat.weapon-hit*]${formatPct(data._rate, true)}`
    });
  },

  B_Weapon_Stat_002: (data, ctx) => {
    const target = charTerm(data._target ?? '我方');
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Damage',
      text: `${target}[*CombatStat.weapon-damage*]${formatPct(data._rate, true)}`
    });
  },

  B_Weapon_Stat_003: (data, ctx) => {
    const target = charTerm(data._target ?? '我方');
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Damage',
      text: `${target}[*CombatStat.weapon-dice*]${formatSigned(data._dice ?? 0)}`
    });
  }
};
