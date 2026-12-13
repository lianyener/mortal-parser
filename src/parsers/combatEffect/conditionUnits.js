import {
  TRIGGER_PHASE_MAP,
  charKey,
  charTerm,
  statTerm,
  actionKey,
  actionListTerm,
  attackFlagsTerm,
  damageTypeKey,
  formatNum,
  formatPct,
  formatPctVal,
  formatSigned,
  formatDice,
  formatSimpleDice,
  probPrefix,
  hasVfx,
  vfxNode,
  withEffectBase
} from './common.js';

export const CONDITION_UNIT_HANDLERS = {
  // === C_Attack ===
  C_Attack_001: (data, ctx) => {
    const prob = probPrefix(data._rate ?? 1);
    const count = (data._count ?? 1) > 1 ? `×[*EffectText.Times,${data._count}*]` : '';
    const dmg = formatSimpleDice(data._dice ?? 1, 6);
    const nodes = [
      {
        form: 'effect',
        type: 'Damage',
        text: `${prob}[*EffectText.DealDamage,Custom.Opponent,${dmg}*]${count}`
      }
    ];
    if ((data._poisonValue ?? 0) > 0) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Opponent*][*CombatStat.poison-value*]+${data._poisonValue}${count}` });
    }
    if ((data._paralyzedValue ?? 0) > 0) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Opponent*][*CombatStat.paralysis-value*]+${data._paralyzedValue}${count}` });
    }
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    ctx.addNode('AfterResult', nodes);
  },

  C_Attack_002: (data, ctx) => {
    const prob = probPrefix(data._rate ?? 1);
    const dmg = formatSimpleDice(data._dice ?? 1, 6);
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Damage',
      text: `${prob}[*EffectText.DealDamage,Custom.Opponent,${dmg}*]`
    });
  },

  C_Attack_003: (data, ctx) => {
    const prob = probPrefix(data._rate ?? 1);
    const dmg = formatDice(data._diceStat);
    const nodes = [
      {
        form: 'effect',
        type: 'Damage',
        text: `${prob}[*EffectText.DealStatDamage,Custom.Opponent,${dmg},PlayerStat.sp*]`
      }
    ];
    for (const item of data._stateItem ?? []) {
      nodes.push(...ctx.formatApplyState(item, { relDir: 'post' }));
    }
    for (const item of data._removeStateItem ?? []) {
      nodes.push(...ctx.formatApplyState(item, { relDir: 'pre', verb: '[*Custom.Remove*]' }));
    }
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    ctx.addNode('AfterResult', nodes);
  },

  C_Attack_004: (data, ctx) => {
    const dmg1 = formatDice(data._diceStat_1);
    const dmg2 = formatDice(data._diceStat_2);
    const rounds = data._rounds ?? 1;
    const branches = [
      {
        index: 0,
        text: `[%[*EffectText.EveryRounds,${rounds}*]%]`,
        content: [{ form: 'effect', type: 'Damage', text: `[*EffectText.DealDamage,Custom.Opponent,${dmg2}*]` }]
      },
      {
        index: 0,
        text: '[*EffectText.Other*]',
        content: [{ form: 'effect', type: 'Damage', text: `[*EffectText.DealDamage,Custom.Opponent,${dmg1}*]` }]
      }
    ];
    if (hasVfx(data._vfxItem_1)) branches[0].content.push(vfxNode());
    if (hasVfx(data._vfxItem_2)) branches[1].content.push(vfxNode());
    ctx.addNode('AfterResult', { form: 'branch', type: 'Condition', text: '', branches });
  },

  C_Attack_005: (data, ctx) => {
    const actions = attackFlagsTerm(data._attackAction ?? true, data._weaponAction ?? true, data._ultimateAction ?? true);
    const prob = probPrefix(data._triggerRate ?? 1);
    const nodes = [
      {
        form: 'effect',
        type: 'Damage',
        text: `${prob}[*EffectText.Reflect,${formatPctVal(data._damageRate ?? 0)}*]`
      }
    ];
    ctx.addBranch('Attacked', `[%[*Custom.Opponent*][*Custom.Use*]${actions}[*Custom.Hit*]%]`, nodes);
  },

  C_Attack_006: (data, ctx) => {
    const nodes = [];
    if (data._poison) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Opponent*][*CombatStat.poison-value*]${formatSigned(data._poison)}` });
    }
    if (data._paralyzed) {
      const dice = formatDice({ _base: data._paralyzed, _dice: data._dice_1 ?? 1, _sides: 6 });
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Opponent*][*CombatStat.paralysis-value*]+${dice}` });
    }
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    if (nodes.length === 0) return;
    if ((data._rounds ?? 1) > 1) {
      ctx.addBranch('AfterResult', `[%[*EffectText.EveryRounds,${data._rounds}*]%]`, nodes);
    } else {
      ctx.addNode('AfterResult', nodes);
    }
  },

  C_Attack_007: (data, ctx) => {
    const prob = probPrefix(data._rate ?? 1);
    const dmg = formatDice(data._diceStat);
    const nodes = [
      {
        form: 'effect',
        type: 'Damage',
        text: `${prob}[*EffectText.DealDamage,Custom.Opponent,${dmg}*]`
      },
      {
        form: 'effect',
        type: 'Action',
        text: '[*Custom.Hit*]:[*Custom.Opponent*][*EffectText.StopAction*]'
      }
    ];
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    ctx.addNode('AfterResult', nodes);
  },

  C_Attack_008: (data, ctx) => {
    const prob = probPrefix(data._rate ?? 1);
    const dmg = formatDice(data._diceStat);
    const nodes = [
      {
        form: 'effect',
        type: 'Damage',
        text: `${prob}[*EffectText.DealDamage,Custom.Opponent,${dmg}*]`
      }
    ];
    for (const item of data._stateItem ?? []) {
      nodes.push(...ctx.formatApplyState(item, { relDir: 'post' }));
    }
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    ctx.addNode('AfterResult', nodes);
  },

  C_Attack_009: (data, ctx) => {
    const prob = probPrefix(data._rate ?? 1);
    const dmg = formatDice(data._diceStat);
    let countText = '';
    if (data._castByCombo) {
      const addStr = (data._additionCombo ?? 0) > 0 ? `+${data._additionCombo}` : '';
      countText = `×([*CombatStat.combo*]${addStr})`;
    } else if ((data._count ?? 1) > 1) {
      countText = `×[*EffectText.Times,${data._count}*]`;
    }
    const extras = [];
    if (data._canDodge === false) extras.push('[*EffectText.CannotDodge*]');
    if ((data._useCount ?? 0) > 0) extras.push(`[*EffectText.UseCount,${data._useCount}*]`);
    const suffix = extras.length > 0 ? ` (${extras.join(' / ')})` : '';

    const nodes = [
      {
        form: 'effect',
        type: 'Damage',
        text: `${prob}[*EffectText.DealDamage,Custom.Opponent,${dmg}*]${countText}${suffix}`
      }
    ];
    if (data._checkTargetKarma && data._karmaDiceStat) {
      nodes.push({
        form: 'effect',
        type: 'Damage',
        text: `[*Custom.Opponent*][*EffectText.KarmaEvil*]:[*EffectText.AdditionalDamage,${formatDice(data._karmaDiceStat)}*]`
      });
    }
    if ((data._addCombo ?? 0) > 0) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*CombatStat.combo*]+${data._addCombo}` });
    }
    for (const item of data._stateItem ?? []) {
      nodes.push(...ctx.formatApplyState(item, { relDir: 'post' }));
    }
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());

    if ((data._rounds ?? 1) > 1) {
      ctx.addBranch('AfterResult', `[%[*EffectText.EveryRounds,${data._rounds}*]%]`, nodes);
    } else {
      ctx.addNode('AfterResult', nodes);
    }
  },

  C_Attack_010: (data, ctx) => {
    const actions = attackFlagsTerm(data._attackAction ?? true, data._weaponAction ?? true, data._ultimateAction ?? true);
    const prob = probPrefix(data._triggerRate ?? 1);
    const count = (data._count ?? 1) > 1 ? `×[*EffectText.Times,${data._count}*]` : '';
    const nodes = [];
    if (data._useDamage && data._damageDice) {
      nodes.push({
        form: 'effect',
        type: 'Damage',
        text: `${prob}[*EffectText.DealDamage,Custom.Opponent,${formatDice(data._damageDice, 6)}*]${count}`
      });
    }
    if (data._usePoisonValue && data._poisonDice) {
      nodes.push({
        form: 'effect',
        type: 'Stat',
        text: `[*Custom.Opponent*][*CombatStat.poison-value*]+${formatDice(data._poisonDice, 6)}`
      });
    }
    if (data._useParalyzedValue && data._paralyzedDice) {
      nodes.push({
        form: 'effect',
        type: 'Stat',
        text: `[*Custom.Opponent*][*CombatStat.paralysis-value*]+${formatDice(data._paralyzedDice, 6)}`
      });
    }
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    if (nodes.length > 0) {
      ctx.addBranch('Attacked', `[%[*Custom.Opponent*][*Custom.Use*]${actions}[*Custom.Hit*]%]`, nodes);
    }
  },

  C_Attack_011: async (data, ctx) => {
    // 行動後：使對方特定指令無效並可能追加狀態/台詞
    if (data._targetActionType?.length) {
      const actions = actionListTerm(data._targetActionType);
      const prob = probPrefix(data._invalidRate ?? 1);
      const nodes = [{ form: 'effect', type: 'Action', text: `${prob}[*Custom.Opponent*][*EffectText.InvalidateAction*]` }];
      if (data._shockEffect?._name) {
        const meta = ctx.resolveEffectRef(data._shockEffect);
        nodes.push({
          form: 'effect',
          type: 'State',
          text: `${ctx.hiddenMark(meta)}${probPrefix(data._shockRate ?? 1)}[*Custom.Opponent*][*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}`
        });
      }
      if (data._invalidDialogs?.length) nodes.push(...(await ctx.formatDialogs(data._invalidDialogs)));
      if (hasVfx(data._invalidVfxItem)) nodes.push(vfxNode());
      ctx.addBranch('AfterAction', `[%[*Custom.Opponent*][*Custom.Use*]${actions}%]`, nodes);
    }
    // 結算後：機率造成重擊傷害
    if ((data._damageRate ?? 0) > 0 && data._diceStat) {
      const nodes = [
        {
          form: 'effect',
          type: 'Damage',
          text: `${probPrefix(data._damageRate)}[*EffectText.DealDamage,Custom.Opponent,${formatDice(data._diceStat)}*]`
        }
      ];
      if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
      ctx.addNode('AfterResult', nodes);
    }
  },

  C_Attack_012: (data, ctx) => {
    const dmg = formatDice(data._diceStat);
    const dodge = data._canDodge ? '' : ' ([*EffectText.CannotDodge*])';
    const nodes = [
      {
        form: 'effect',
        type: 'Damage',
        text: `[*EffectText.DealDamage,Custom.Opponent,${dmg}*]${dodge}`
      }
    ];
    if (data._stateEffect?._name) {
      const meta = ctx.resolveEffectRef(data._stateEffect);
      const base = (data._baseRate ?? 0) > 0 ? `${formatPct(data._baseRate)}+` : '';
      const rateFormula = `${base}[*CombatStat.combo*]×${formatPct(data._comboRate ?? 0)}`;
      const cap = (data._maxRate ?? 1) < 1 ? ` ([*EffectText.Max,${formatPct(data._maxRate)}*])` : '';
      nodes.push({
        form: 'effect',
        type: 'State',
        text: `${ctx.hiddenMark(meta)}${rateFormula}[*Custom.Probability*]:[*Custom.Opponent*][*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}${cap}`
      });
    }
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    ctx.addNode('AfterResult', nodes);
  },

  C_Attack_013: (data, ctx) => {
    const target = charTerm(data._castType ?? '敵方');
    const prob = probPrefix(data._rate ?? 1);
    const isHp = (data._damageType ?? '血量') === '血量';
    const baseStatKey =
      data._percentageBase === '當前值'
        ? isHp
          ? 'CombatStat.cur-hp'
          : 'CombatStat.cur-sp'
        : isHp
          ? 'CombatStat.max-hp'
          : 'CombatStat.max-sp';
    const extras = [];
    if ((data._minDamage ?? 0) > 1) extras.push(`[*EffectText.Min,${data._minDamage}*]`);
    if (data._nonLethal) extras.push('[*EffectText.NonLethal*]');
    const suffix = extras.length > 0 ? ` (${extras.join(' / ')})` : '';
    const nodes = [
      {
        form: 'effect',
        type: 'Damage',
        text: `${prob}${target}[*EffectText.Lose,${formatPct(data._percentage)},${baseStatKey}*]${suffix}`
      }
    ];
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    ctx.addNode('AfterResult', nodes);
  },

  // === C_Effect (C_Effect_Base 子類使用 withEffectBase) ===
  C_Effect_001: withEffectBase((data, ctx) => {
    if (!data._effect?._name) return [];
    const meta = ctx.resolveEffectRef(data._effect);
    const prob = probPrefix(data._castRate ?? 1);
    const count = (data._castCount ?? 1) > 1 ? `×${data._castCount}` : '';
    const target = charTerm(data._castType ?? '我方');
    const nodes = [
      {
        form: 'effect',
        type: 'State',
        text: `${ctx.hiddenMark(meta)}${prob}${target}[*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}${count}`
      }
    ];
    if (data._castVFX && hasVfx(data._caseVFXItem)) nodes.push(vfxNode());
    return nodes;
  }),

  C_Effect_002: (data, ctx) => {
    if (!data._effect?._name) return;
    const conds = [];
    if ((data._rounds ?? 1) > 1) conds.push(`[%[*EffectText.EveryRounds,${data._rounds}*]%]`);
    const hpMin = data._hpPctMin ?? 0;
    const hpMax = data._hpPctMax ?? 100;
    if (hpMin > 0 && hpMax < 100) {
      conds.push(`[%[*PlayerStat.hp*]${formatNum(hpMin)}%～${formatNum(hpMax)}%%]`);
    } else if (hpMin > 0) {
      conds.push(`[%[*PlayerStat.hp*]≥${formatNum(hpMin)}%%]`);
    } else if (hpMax < 100) {
      conds.push(`[%[*PlayerStat.hp*]≤${formatNum(hpMax)}%%]`);
    }
    if ((data._stamina ?? 0) > 0) conds.push(`[%[*PlayerStat.sp*]≥${data._stamina}%]`);
    if ((data._staminaLevel ?? 0) > 0) conds.push(`[%[*CombatStat.stamina-level*]≥${data._staminaLevel}%]`);
    if ((data._attackCombo ?? 0) > 0) conds.push(`[%[*CombatStat.combo*]≥${data._attackCombo}%]`);
    if (data._lockCheck) conds.push('[%[*EffectText.NotLockUltimate*]%]');
    if (data._checkExistEffect && data._checkEffects?._name) {
      const cMeta = ctx.resolveEffectRef(data._checkEffects);
      const tag = ctx.formatEffectTag(cMeta, 'pre');
      if (data._checkIfExist) {
        conds.push(`[%[*Custom.Have*]${tag}%]`);
      } else {
        conds.push(`[%[*EffectText.NotExist,${cMeta.state},${cMeta.id}*]%]`);
      }
    }

    const meta = ctx.resolveEffectRef(data._effect);
    const repeatMark = data._repeat ? ' ([*EffectText.Repeat*])' : '';
    const node = {
      form: 'effect',
      type: 'State',
      text: `${ctx.hiddenMark(meta)}[*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}${repeatMark}`
    };

    if (conds.length > 0) {
      ctx.addBranch('BeforeAction', conds.join('[*Custom.And*]'), [node]);
    } else {
      ctx.addNode('BeforeAction', node);
    }
  },

  C_Effect_003: withEffectBase((data, ctx) => {
    if (!data._effect?._name) return [];
    const meta = ctx.resolveEffectRef(data._effect);
    ctx.formatEffectTag(meta, 'post');
    const target = charTerm(data._character ?? '我方');
    const triggers = (data._effectTrigger ?? [])
      .map((t) => `[*EffectPhase.${TRIGGER_PHASE_MAP[t] ?? 'AfterResult'}*]`)
      .join('、');
    const triggerText = triggers ? `(${triggers})` : '';
    const tpl = data._remove ? 'TriggerEffectAndRemove' : 'TriggerEffect';
    return [
      {
        form: 'effect',
        type: 'State',
        text: `${target}[*EffectText.${tpl},${meta.state},${meta.id}*]${triggerText}`
      }
    ];
  }),

  C_Effect_004: (data, ctx) => {
    if (!data._effect?._name) return;
    const checkChar = charTerm(data._character ?? '我方');
    const checkMetas = (data._existEffects ?? []).map((e) => ctx.resolveEffectRef(e)).filter(Boolean);
    const tags = checkMetas.map((m) => ctx.formatEffectTag(m, 'pre'));
    const targetMeta = ctx.resolveEffectRef(data._effect);
    const node = {
      form: 'effect',
      type: 'State',
      text: `${ctx.hiddenMark(targetMeta)}[*Custom.Add*]${ctx.formatEffectTag(targetMeta, 'post')}`
    };

    if (checkMetas.length === 0) {
      if (data._reverseCheck) ctx.addNode('InitAction', node);
      return;
    }

    if (data._reverseCheck) {
      const notExistCond = checkMetas.map((m) => `[%${checkChar}[*EffectText.NotExist,${m.state},${m.id}*]%]`).join('[*Custom.And*]');
      ctx.addBranch('InitAction', notExistCond, [node]);
    } else {
      ctx.addBranch('InitAction', `[%${checkChar}[*Custom.Have*]${tags.join('[*Custom.And*]')} %]`.replace(' %]', '%]'), [node]);
    }
  },

  C_Effect_005: (data, ctx) => {
    const conds = [];
    if (data._sourceActions?.length) {
      conds.push(`[%[*Custom.Use*]${actionListTerm(data._sourceActions)}%]`);
    }
    if (data._targetActions?.length) {
      conds.push(`[%[*Custom.Opponent*][*Custom.Use*]${actionListTerm(data._targetActions)}%]`);
    }
    const node = { form: 'effect', type: 'Action', text: '[*Custom.Opponent*][*EffectText.InvalidateAction*]' };
    if (conds.length > 0) ctx.addBranch('AfterAction', conds.join('[*Custom.And*]'), [node]);
    else ctx.addNode('AfterAction', node);
  },

  C_Effect_006: withEffectBase((data, ctx) => {
    const tKey = charKey(data._castType ?? '我方');
    const target = charTerm(data._castType ?? '我方');
    const dmgKey = damageTypeKey(data._damageType);
    const nodes = [];
    if (data._usePercentageDamage) {
      const curStatKey = (data._damageType ?? '血量') === '血量' ? 'CombatStat.cur-hp' : 'CombatStat.cur-sp';
      nodes.push({
        form: 'effect',
        type: 'Damage',
        text: `${target}[*EffectText.Lose,${formatPct(data._percentageDamage)},${curStatKey}*]`
      });
    } else {
      const dmg = formatDice(data._damage);
      let statBonus = '';
      if (data._useStatAddition) {
        statBonus = ` (+${statTerm(data._statType)}×${formatPct(data._rate ?? 1)})`;
      }
      nodes.push({
        form: 'effect',
        type: 'Damage',
        text: tKey
          ? `[*EffectText.DealStatDamage,${tKey},${dmg},${dmgKey}*]${statBonus}`
          : `[*EffectText.Lose,${dmg},${dmgKey}*]${statBonus}`
      });
    }
    if (data._castVFX && hasVfx(data._vfxItem)) nodes.push(vfxNode());
    return nodes;
  }),

  C_Effect_007: withEffectBase((data) => {
    const nodes = [];
    if (data._poison) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Opponent*][*CombatStat.poison-value*]${formatSigned(data._poison)}` });
    }
    if (data._paralyzed) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Opponent*][*CombatStat.paralysis-value*]${formatSigned(data._paralyzed)}` });
    }
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    return nodes;
  }),

  C_Effect_008: (data, ctx) => {
    const node = { form: 'effect', type: 'Action', text: '[*EffectText.InvalidateAction*]' };
    if (data._sourceActions?.length) {
      ctx.addBranch('AfterAction', `[%[*Custom.Use*]${actionListTerm(data._sourceActions)}%]`, [node]);
    } else {
      ctx.addNode('AfterAction', node);
    }
  },

  C_Effect_009: (data, ctx) => {
    if (!data._effect?._name) return;
    const meta = ctx.resolveEffectRef(data._effect);
    const prob = probPrefix(data._castRate ?? 1);
    const count = (data._castCount ?? 1) > 1 ? `×${data._castCount}` : '';
    const target = charTerm(data._castType ?? '我方');
    ctx.addBranch('AfterResult', '[%[*Custom.Use*][*CombatAction.block*][*Custom.Success*]%][*Custom.And*][%[*Custom.Opponent*][*Custom.Use*][*CombatAction.any-attack*][*Custom.Hit*]%]', [
      {
        form: 'effect',
        type: 'State',
        text: `${ctx.hiddenMark(meta)}${prob}${target}[*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}${count}`
      }
    ]);
  },

  C_Effect_010: (data, ctx) => {
    const items = data._item ?? [];
    for (const item of items) {
      const nodes = ctx.formatApplyState(item, { relDir: 'post', includeVfx: true });
      ctx.addNode('BeforeAction', nodes);
    }
  },

  C_Effect_011: withEffectBase((data) => {
    const prob = probPrefix(data._castRate ?? 1);
    const target = charTerm(data._castType ?? '我方');
    return [{ form: 'effect', type: 'Stat', text: `${prob}${target}[*CombatStat.combo*]${formatSigned(data._combo ?? 0)}` }];
  }),

  C_Effect_012: withEffectBase((data, ctx) => {
    if (!data._applyState?._effect) return [];
    const meta = ctx.resolveEffectRef(data._applyState._effect);
    const target = charTerm(data._applyState._castType ?? '我方');
    const subProb = (data._applyState._castRate ?? 1) < 1 ? `×${formatPct(data._applyState._castRate)}` : '';
    return [
      {
        form: 'effect',
        type: 'State',
        text: `${ctx.hiddenMark(meta)}[*CombatStat.combo*]×${formatPct(data._castRate ?? 1)}${subProb}[*Custom.Probability*]:${target}[*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}`
      }
    ];
  }),

  C_Effect_013: (data, ctx) => {
    const items = data._item ?? [];
    if (items.length === 0) return;
    const branches = items.map((item, idx) => ({
      index: idx,
      text: `${idx + 1}`,
      content: ctx.formatApplyState(item, { relDir: 'post', includeVfx: true })
    }));
    ctx.addNode('BeforeAction', { form: 'branch', type: 'Random', text: '[*EffectText.RandomPickOne*]', branches });
  },

  C_Effect_014: (data, ctx) => {
    if (!data._item?._effect) return;
    const checkChar = charTerm(data._castType ?? '我方');
    const nodes = ctx.formatApplyState(data._item, { relDir: 'post', includeVfx: true });
    ctx.addBranch('BeforeAction', `[%${checkChar}[*PlayerStat.hp*]≤${formatNum(data._thresold ?? 50)}%%]`, nodes);
  },

  C_Effect_015: withEffectBase((data, ctx) => {
    const flagRef = data._resultFlag?._flag;
    const node = ctx.formatFlagEffect(flagRef, data._resultFlag?._state ?? 0, '=');
    return node ? [node] : [];
  }),

  C_Effect_016: withEffectBase((data, ctx) => {
    const target = charTerm(data._characterType ?? '我方');
    const nodes = [];
    for (const eff of data._removeEffect ?? []) {
      const meta = ctx.resolveEffectRef(eff);
      nodes.push({
        form: 'effect',
        type: 'State',
        text: `${ctx.hiddenMark(meta)}${target}[*Custom.Remove*]${ctx.formatEffectTag(meta, 'pre')}`
      });
    }
    return nodes;
  }),

  C_Effect_100: (data, ctx) => {
    const origKey = actionKey(data._actionType);
    const newKey = data._name ? `CombatAction.${data._name}` : 'Custom.Unknown';
    const extras = [];
    if (data._consumeAllStamina) {
      extras.push('[*EffectText.ConsumeAllStamina*]');
    } else if (data._changeCost) {
      extras.push(`[*EffectText.CostStamina,${Math.abs(data._newCost ?? 0)}*]`);
    }
    if (data._exclusive) extras.push('[*EffectText.Exclusive*]');
    if ((data._priority ?? 0) !== 0) extras.push(`[*EffectText.Priority,${data._priority}*]`);
    const suffix = extras.length > 0 ? ` (${extras.join(' / ')})` : '';
    ctx.addNode('InitAction', {
      form: 'effect',
      type: 'Action',
      text: `[*EffectText.RenameAction,${origKey},${newKey}*]${suffix}`
    });
  },

  C_Effect_101: (data, ctx) => {
    const actions = actionListTerm(data._actionType);
    const nodes = [];
    if ((data._damageCount ?? 1) > 1) {
      nodes.push({ form: 'effect', type: 'Damage', text: `[*EffectText.DamageHits,${data._damageCount}*]` });
    }
    nodes.push({ form: 'perform', type: 'Perform', text: '◇[*EffectText.OverrideAnim*]' });
    ctx.addBranch('AfterAction', `[%[*Custom.Use*]${actions}%]`, nodes);
  },

  C_Effect_102: (data, ctx) => {
    const target = charTerm(data._castType ?? '我方');
    const effectKey = data._mode === 1 ? 'D005' : 'B001';
    const meta = ctx.resolveEffectByKey(effectKey);
    ctx.formatEffectTag(meta, 'post');
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'State',
      text: `${target}[*EffectText.CurseSideEffect,${meta.state},${meta.id}*]`
    });
  },

  C_Effect_103: (data, ctx) => {
    const nodes = [{ form: 'effect', type: 'Dialog', text: '[*EffectText.SequentialTalk*]' }];
    if (data._flag?._name) {
      const f = ctx.formatFlagEffect(data._flag, 1, '+');
      if (f) nodes.push(f);
    }
    if (data._talkKeys?.length) {
      for (const k of data._talkKeys) {
        nodes.push({ form: 'perform', type: 'Dialog', text: `[*DialogType.character*]「[*CombatTalking.${k}*]」` });
      }
    }
    ctx.addNode('Passive', nodes);
  },

  C_Effect_104: withEffectBase((data) => [
    { form: 'effect', type: 'Stat', text: `[*PlayerStat.sp*]${formatSigned(data._restoreStamina ?? 0)}` }
  ]),

  C_Effect_105: withEffectBase(async (data, ctx) => await ctx.formatDialogs(data._dialogs)),

  C_Effect_106: withEffectBase((data) => {
    const key = data._mode === '隱藏' ? 'OverlayHide' : 'OverlayShow';
    const nodes = [{ form: 'perform', type: 'Perform', text: `◇[*EffectText.${key}*]` }];
    if (data._castVFX && hasVfx(data._vfxItem)) nodes.push(vfxNode());
    return nodes;
  }),

  C_Effect_107: withEffectBase((data) => {
    const counterActions = attackFlagsTerm(data._counterAttack ?? true, data._counterWeapon ?? true, data._counterUltimate ?? true);
    let hitText = '';
    if (data._hitCondition === '對方命中') hitText = '[*Custom.Hit*]';
    else if (data._hitCondition === '對方未命中') hitText = '[*Custom.NotHit*]';

    const innerCond = `[%[*Custom.Use*][*CombatAction.block*]%][*Custom.And*][%[*Custom.Opponent*][*Custom.Use*]${counterActions}${hitText}%]`;
    const prob = probPrefix(data._rate ?? 1);
    const dodge = data._checkDodge === false ? ' ([*EffectText.CannotDodge*])' : '';
    const nodes = [];

    if (data._useDamage) {
      const dmgKey = damageTypeKey(data._damageType);
      if (data._damageMode === '反彈對方傷害') {
        nodes.push({
          form: 'effect',
          type: 'Damage',
          text: `${prob}[*EffectText.Reflect,${formatPctVal(data._reflectRate ?? 1)}*]${dodge}`
        });
      } else {
        nodes.push({
          form: 'effect',
          type: 'Damage',
          text: `${prob}[*EffectText.DealStatDamage,Custom.Opponent,${formatDice(data._damage)},${dmgKey}*]${dodge}`
        });
      }
    }
    if (data._usePoisonValue && data._poisonDice) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Opponent*][*CombatStat.poison-value*]+${formatDice(data._poisonDice)}` });
    }
    if (data._useParalyzedValue && data._paralyzedDice) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Opponent*][*CombatStat.paralysis-value*]+${formatDice(data._paralyzedDice)}` });
    }
    if (data._castVFX && hasVfx(data._vfxItem)) nodes.push(vfxNode());
    if (nodes.length === 0) return [];

    return [
      {
        form: 'branch',
        type: 'Condition',
        text: '',
        branches: [{ index: 0, text: innerCond, content: nodes }]
      }
    ];
  })
};
