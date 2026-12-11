import { removeUid } from '../../core/io.js';
import { handleFlagStatement } from '../../core/expression.js';
import {
  charTerm,
  statTerm,
  actionListTerm,
  attackFlagsTerm,
  formatNum,
  formatPct,
  formatPctVal,
  formatSigned,
  formatDice,
  formatSimpleDice,
  probPrefix,
  hasVfx,
  vfxNode,
  parseCombatEventAction
} from './common.js';

export const SPECIAL_UNIT_HANDLERS = {
  S_001: (_data, ctx) => {
    ctx.addNode('Attacked', { form: 'perform', type: 'Perform', text: '◇[*EffectText.Sound*]' });
  },

  S_003: (data, ctx) => {
    const dmg = formatSimpleDice(data._dice ?? 1, 6);
    const nodes = [{ form: 'effect', type: 'Damage', text: `[*EffectText.Deal*][*Custom.Enemy*]${dmg}[*EffectText.Damage*]` }];
    if (data._effect?._name) {
      const meta = ctx.resolveEffectRef(data._effect);
      nodes.push({
        form: 'branch',
        type: 'Condition',
        text: '',
        branches: [
          {
            index: 0,
            text: `[%[*EffectText.Damage*]≥${data._blockDamage ?? 1}%]`,
            content: [{ form: 'effect', type: 'State', text: `[*Custom.Enemy*][*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}` }]
          }
        ]
      });
    }
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    ctx.addNode('AfterResult', nodes);
  },

  S_004: (data, ctx) => {
    const blockNodes = [{ form: 'effect', type: 'Defence', text: '[*Custom.Player*][*EffectText.DamageAbsorb*]+100%' }];
    if (hasVfx(data._blockVFX_Item)) blockNodes.push(vfxNode());
    ctx.addBranch('AfterAction', '[%[*Custom.Enemy*][*Custom.Use*][*CombatAction.ultimate*][*Custom.Success*]%]', blockNodes);

    const atkNodes = [{ form: 'effect', type: 'Damage', text: `[*EffectText.Deal*][*Custom.Enemy*]${formatDice(data._diceStat)}[*EffectText.Damage*]` }];
    if (hasVfx(data._attackVFX_Item)) atkNodes.push(vfxNode());
    ctx.addBranch('AfterResult', '[%[*EffectText.Other*]%]', atkNodes);
  },

  S_005: (data, ctx) => {
    ctx.addNode('Condition', {
      form: 'effect',
      type: 'Stat',
      text: '[%[*Label.Stat,training*]40～59%][*Custom.And*][%[*Label.Stat,disposition*]40～59%][*Custom.And*][%[*Label.Stat,behaviour*]40～59%]'
    });
    if (data._damageMultiplier) {
      ctx.addNode('Passive', {
        form: 'effect',
        type: 'Damage',
        text: `[*Custom.Player*][*EffectText.Damage*]${formatPct(data._damageMultiplier, true)}`
      });
    }
    if (data._damageAbsort) {
      ctx.addNode('Passive', {
        form: 'effect',
        type: 'Defence',
        text: `[*Custom.Player*][*EffectText.DamageAbsorb*]${formatPct(data._damageAbsort, true)}`
      });
    }
  },

  S_006: (data, ctx) => {
    ctx.addBranch('BeforeAction', '[%[*Custom.Enemy*][*EffectText.HasDebuff*]%]', [
      { form: 'effect', type: 'Stat', text: `[*Custom.Enemy*][*CombatStat.angry-value*]${formatSigned(data._angryValue ?? 0)}` }
    ]);
  },

  S_007: (data, ctx) => {
    if (!data._effect?._name) return;
    const meta = ctx.resolveEffectRef(data._effect);
    ctx.addBranch('InitAction', '[%[*Custom.Player*][*PlayerStat.sp*]≥[*Custom.Enemy*][*PlayerStat.sp*]%]', [
      { form: 'effect', type: 'State', text: `[*Custom.Player*][*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}` }
    ]);
  },

  S_008: (data, ctx) => {
    const prob = probPrefix(data._rate ?? 1);
    const nodes = [{ form: 'effect', type: 'Defence', text: `${prob}[*EffectText.CatchWeapon*]` }];
    if (data._effect?._name) {
      const meta = ctx.resolveEffectRef(data._effect);
      nodes.push({ form: 'effect', type: 'State', text: `[*Custom.Enemy*][*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}` });
    }
    ctx.addBranch('AfterAction', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.block*]%][*Custom.And*][%[*Custom.Enemy*][*Custom.Use*][*CombatAction.weapon*]%]', nodes);
  },

  S_009: (data, ctx) => {
    ctx.addBranch('AfterResult', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.block*]%][*Custom.And*][%[*Custom.Player*][*CombatStat.combo*]>1%]', [
      { form: 'effect', type: 'Stat', text: `[*EffectText.PerCombo*]:[*Custom.Player*][*PlayerStat.sp*]${formatSigned(data._rate ?? 0)}` },
      { form: 'effect', type: 'Stat', text: '[*Custom.Player*][*EffectText.ClearCombo*]' }
    ]);
  },

  S_010: (data, ctx) => {
    const maxLv = data._maxLevel ?? 5;
    const prefix = data._prefx ?? 'B112';
    const tags = [];
    for (let i = 1; i <= maxLv; i++) {
      const meta = ctx.resolveEffectByKey(`${prefix}_${i}`);
      tags.push(ctx.formatEffectTag(meta, 'post'));
    }
    const rangeTag = tags.length > 1 ? `${tags[0]}～${tags[tags.length - 1]}` : tags[0] ?? '';
    ctx.addBranch('AfterAction', `[%[*Custom.Player*][*Custom.Use*][*CombatAction.block*]%][*Custom.And*][%[*Custom.Player*][*CombatStat.combo*]>${data._combo ?? 2}%]`, [
      { form: 'effect', type: 'State', text: `[*Custom.Player*][*Custom.Add*]${rangeTag}` }
    ]);
  },

  S_011: (data, ctx) => {
    const ratePct = formatPct(data._rate ?? 1);
    const dmgNodes = [
      {
        form: 'effect',
        type: 'Damage',
        text: `[*Custom.Player*][*EffectText.Damage*][*EffectText.Adjust*]([*CombatStat.combo*]×${ratePct}-100%)`
      }
    ];
    if ((data._statRate ?? 0) > 0) {
      dmgNodes.push({
        form: 'effect',
        type: 'Damage',
        text: `[*EffectText.AccordingTo*][*Custom.Player*]${statTerm(data._statType)}(${formatPct(data._statRate)})[*EffectText.Increase*][*EffectText.Damage*]`
      });
    }
    ctx.addBranch('AfterAction', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.ultimate*]%]', dmgNodes);

    if (data._clearCombo) {
      ctx.addBranch('AfterResult', `[%[*Custom.Player*][*Custom.Use*][*CombatAction.ultimate*]%][*Custom.And*][%[*Custom.Player*][*CombatStat.combo*]≥${data._comboThrshold ?? 0}%]`, [
        { form: 'effect', type: 'Stat', text: '[*Custom.Player*][*EffectText.ClearCombo*]' }
      ]);
    }
  },

  S_012: (data, ctx) => {
    const maxLv = data._maxLevel ?? 3;
    const prefix = data._prefx ?? '';
    const tags = [];
    for (let i = 1; i <= maxLv; i++) {
      const meta = ctx.resolveEffectByKey(`${prefix}_${i}`);
      tags.push(ctx.formatEffectTag(meta, 'post'));
    }
    const rangeTag = tags.length > 1 ? `${tags[0]}～${tags[tags.length - 1]}` : tags[0] ?? '';
    ctx.addBranch('BeforeAction', '[%[*Custom.Player*][*CombatStat.stamina-level*]>0%]', [
      { form: 'effect', type: 'State', text: `[*EffectText.AccordingTo*][*CombatStat.stamina-level*]:[*Custom.Player*][*Custom.Add*]${rangeTag}` }
    ]);
  },

  S_013: (data, ctx) => {
    const nodes = [];
    if (data._stamina) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Player*][*PlayerStat.sp*]${formatSigned(data._stamina)}` });
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Enemy*][*PlayerStat.sp*]${formatSigned(-data._stamina)}` });
    }
    if (data._dex) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Player*][*CombatStat.dexterity*]${formatPct(data._dex, true)}` });
    }
    if (data._defence) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Player*][*CombatStat.defence*]${formatPct(data._defence, true)}` });
    }
    ctx.addNode('BeforeAction', nodes);
  },

  S_014: (data, ctx) => {
    const nodes = [];
    if (data._sword) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Player*][*CombatStat.sword*]${formatPct(data._sword, true)}` });
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Enemy*][*CombatStat.sword*]-${formatPct(Math.abs(data._sword))}` });
    }
    nodes.push({
      form: 'effect',
      type: 'Stat',
      text: '[*EffectText.AccordingTo*][*EffectText.SwordDiff*][*EffectText.Increase*][*Custom.Player*][*CombatStat.attack-parry*]、[*CombatStat.block-parry*]'
    });
    ctx.addNode('BeforeAction', nodes);
  },

  S_015: (data, ctx) => {
    const th = data._threshold ?? 40;
    ctx.addNode('Condition', { form: 'effect', type: 'Stat', text: `[%[*Label.Stat,mental*]<${th}%]` });
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Damage',
      text: `[*EffectText.AccordingTo*](${th}-[*Label.Stat,mental*])×${formatNum(data._rate ?? 1)}%[*EffectText.Increase*][*Custom.Player*][*EffectText.Damage*]`
    });
  },

  S_016: (data, ctx) => {
    ctx.addBranch('AfterAction', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.attack*]%][*Custom.And*][%[*Custom.Enemy*][*Custom.Use*][*CombatAction.weapon*]%]', [
      { form: 'effect', type: 'Action', text: '[*Custom.Player*][*EffectText.ForceNoInterrupt*]' },
      { form: 'effect', type: 'Defence', text: `[*Custom.Player*][*EffectText.Damaged*]${formatPct(data._rate, true)}` }
    ]);
  },

  S_017: (data, ctx) => {
    const nodes = [
      { form: 'effect', type: 'Damage', text: `[*EffectText.Deal*][*Custom.Enemy*]${formatDice(data._damage)}[*EffectText.Damage*]` }
    ];
    if (data._paralyzed) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Enemy*][*CombatStat.paralysis-value*]${formatSigned(data._paralyzed)}` });
    }
    nodes.push({ form: 'effect', type: 'State', text: '[*Custom.Enemy*][*EffectText.RemoveFirstSupport*]' });
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    ctx.addNode('AfterResult', nodes);
  },

  S_018: (data, ctx) => {
    const nodes = [];
    if ((data._healthRate ?? 0) > 0) {
      nodes.push({
        form: 'effect',
        type: 'Stat',
        text: `[*Custom.Player*][*EffectText.Restore*]${formatPct(data._healthRate)}[*CombatStat.max-hp*]`
      });
    }
    if ((data._weaponValue ?? 0) > 0) {
      nodes.push({
        form: 'effect',
        type: 'Stat',
        text: `[*Custom.Player*][*CombatStat.poison-value*]、[*CombatStat.paralysis-value*]-${data._weaponValue}`
      });
    }
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    if (nodes.length > 0) {
      ctx.addBranch('AfterResult', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.block*]%]', nodes);
    }
  },

  S_019: (data, ctx) => {
    if (data._poisonValue) {
      ctx.addNode('Attacked', { form: 'effect', type: 'Stat', text: `[*Custom.Enemy*][*CombatStat.poison-value*]${formatSigned(data._poisonValue)}` });
    }
    if (data._paralyzedValue) {
      ctx.addNode('Attacked', { form: 'effect', type: 'Stat', text: `[*Custom.Enemy*][*CombatStat.paralysis-value*]${formatSigned(data._paralyzedValue)}` });
    }
  },

  S_020: (data, ctx) => {
    if (data._effect?._name) {
      const meta = ctx.resolveEffectRef(data._effect);
      ctx.addBranch(
        'AfterResult',
        '[%[*Custom.Enemy*][*Custom.Use*][*CombatAction.block*]%][*Custom.And*][%[*Custom.Player*][*Custom.Use*][*CombatAction.any-attack*][*Custom.Hit*]%]',
        [{ form: 'effect', type: 'State', text: `[*Custom.Enemy*][*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}` }]
      );
    }
    if (data._damageRate) {
      const nodes = [{ form: 'effect', type: 'Damage', text: `[*EffectText.Reflect,${formatPctVal(data._damageRate)}*]` }];
      if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
      ctx.addBranch(
        'AfterResult',
        '[%[*Custom.Player*][*Custom.Use*][*CombatAction.block*]%][*Custom.And*][%[*Custom.Enemy*][*Custom.Use*][*CombatAction.any-attack*]%]',
        nodes
      );
    }
    if (data._restoreStamina) {
      ctx.addBranch('AfterResult', '[%[*Custom.Enemy*][*Custom.Use*][*CombatAction.any-attack*][*Custom.Hit*]%]', [
        { form: 'effect', type: 'Stat', text: `[*Custom.Player*][*PlayerStat.sp*]${formatSigned(data._restoreStamina)}` }
      ]);
    }
  },

  S_021: (data, ctx) => {
    ctx.addNode('Condition', { form: 'effect', type: 'Stat', text: '[%[*Label.Stat,internal*]≥60%]' });
    const nodes = [];
    if (data._poisonValue) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Player*][*CombatStat.poison-value*]+${data._poisonValue}` });
    }
    if (data._restoreStamina) {
      const boosted = Math.round(data._restoreStamina * (data._addRate ?? 1));
      const detail = (data._addRate ?? 1) !== 1 ? ` (${data._restoreStamina}×${formatPct(data._addRate)})` : '';
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Player*][*PlayerStat.sp*]+${boosted}${detail}` });
    }
    ctx.addNode('BeforeAction', nodes);
  },

  S_022: (data, ctx) => {
    const base = data._restoreStamina ?? 0;
    const baseStr = base > 0 ? `${base}+` : '';
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Stat',
      text: `[*Custom.Player*][*PlayerStat.sp*]+(${baseStr}[*Label.Stat,training*]×${formatPct(data._rate ?? 0)})`
    });
  },

  S_023: (data, ctx) => {
    ctx.addBranch('AfterAction', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.ultimate*]%]', [
      { form: 'effect', type: 'Damage', text: `[*Custom.Player*][*CombatStat.all-damage*]${formatPct(data._rate ?? 1, true)}` }
    ]);
    const collapseMeta = ctx.resolveEffectByKey('D019');
    ctx.addBranch('AfterResult', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.ultimate*]%]', [
      { form: 'effect', type: 'Stat', text: '[*Custom.Player*][*EffectText.ClearStamina*]' },
      { form: 'effect', type: 'State', text: `[*Custom.Player*][*Custom.Add*]${ctx.formatEffectTag(collapseMeta, 'post')}` }
    ]);
  },

  S_024: (data, ctx) => {
    const checkMeta = ctx.resolveEffectRef(data._checkTargetEffect);
    const checkTag = ctx.formatEffectTag(checkMeta, 'pre');
    ctx.addBranch('AfterAction', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.attack*]%]', [
      {
        form: 'branch',
        type: 'Condition',
        text: '',
        branches: [
          {
            index: 0,
            text: `[%[*Custom.Enemy*][*Custom.Have*]${checkTag}%]`,
            content: [{ form: 'effect', type: 'Damage', text: `[*Custom.Player*][*EffectText.Damage*]${formatPct(data._rate ?? 1, true)}` }]
          },
          {
            index: 0,
            text: '[*EffectText.Other*]',
            content: [{ form: 'effect', type: 'Damage', text: `[*Custom.Player*][*EffectText.Damage*]-${formatPct(Math.abs(data._attackDamageAbsorb ?? 0))}` }]
          }
        ]
      }
    ]);
  },

  S_025: (data, ctx) => {
    const rate = data._rate ?? 0.5;
    ctx.addBranch('AfterAction', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.ultimate*]%]', [
      { form: 'effect', type: 'Damage', text: `[*Custom.Player*][*CombatStat.attack-dice*]${formatSigned(data._addDice ?? 1)}` },
      {
        form: 'branch',
        type: 'Condition',
        text: '',
        branches: [
          {
            index: 0,
            text: '[%[*Custom.Enemy*][*Custom.Use*][*CombatAction.any-attack*]%]',
            content: [{ form: 'effect', type: 'Damage', text: `[*Custom.Player*][*EffectText.Damage*]${formatPct(rate, true)}` }]
          },
          {
            index: 0,
            text: '[*EffectText.Other*]',
            content: [{ form: 'effect', type: 'Damage', text: `[*Custom.Player*][*EffectText.Damage*]-${formatPct(Math.abs(rate))}` }]
          }
        ]
      }
    ]);
    if (data._applyEffect?._effect) {
      ctx.addBranch('AfterResult', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.ultimate*]%]', ctx.formatApplyState(data._applyEffect, { relDir: 'post' }));
    }
  },

  S_026: (data, ctx) => {
    const d017Meta = ctx.resolveEffectByKey('D017');
    const d017Tag = ctx.formatEffectTag(d017Meta, 'pre');
    const atkNodes = [{ form: 'effect', type: 'Damage', text: `[*EffectText.Deal*][*Custom.Enemy*]${formatDice(data._damage)}[*EffectText.Damage*]` }];
    if (data._applyEffect?._effect) {
      const effMeta = ctx.resolveEffectRef(data._applyEffect._effect);
      atkNodes.push({
        form: 'effect',
        type: 'State',
        text: `${probPrefix(data._applyEffect._castRate ?? 1)}[*Custom.Enemy*][*Custom.Add*]${ctx.formatEffectTag(effMeta, 'post')}`
      });
    }
    if (hasVfx(data._vfxItem)) atkNodes.push(vfxNode());

    ctx.addNode('AfterResult', {
      form: 'branch',
      type: 'Condition',
      text: '',
      branches: [
        {
          index: 0,
          text: `[%[*Custom.Player*][*Custom.Have*]${d017Tag}%]`,
          content: [{ form: 'effect', type: 'State', text: `[*Custom.Player*][*Custom.Remove*]${d017Tag}` }]
        },
        {
          index: 0,
          text: '[*EffectText.Other*]',
          content: atkNodes
        }
      ]
    });
  },

  S_027: (data, ctx) => {
    const meta = ctx.resolveEffectRef(data._applyEffect?._effect);
    const tag = ctx.formatEffectTag(meta, 'post');
    const burstNodes = [
      { form: 'effect', type: 'State', text: `[*Custom.Player*][*Custom.Remove*]${tag}×3` },
      { form: 'effect', type: 'Damage', text: `[*EffectText.Deal*][*Custom.Enemy*]${formatSimpleDice(data._dice ?? 1, 6)}[*EffectText.Damage*]` }
    ];
    if (hasVfx(data._vfxItem)) burstNodes.push(vfxNode());

    ctx.addNode('BeforeAction', {
      form: 'branch',
      type: 'Condition',
      text: '',
      branches: [
        {
          index: 0,
          text: `[%[*Custom.Player*]${tag}<3%]`,
          content: [{ form: 'effect', type: 'State', text: `[*Custom.Player*][*Custom.Add*]${tag}` }]
        },
        {
          index: 0,
          text: `[%[*Custom.Player*]${tag}≥3%]`,
          content: burstNodes
        }
      ]
    });
  },

  S_028: (data, ctx) => {
    const stateTags = [data._applyEffect_1, data._applyEffect_2]
      .filter((x) => x?._effect)
      .map((x) => ctx.formatEffectTag(ctx.resolveEffectRef(x._effect), 'post'));
    if (stateTags.length > 0) {
      ctx.addBranch('AfterResult', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.any-attack*]%]', [
        {
          form: 'effect',
          type: 'State',
          text: `[*CombatStat.combo*]×${formatPct(data._effectRate ?? 0.1)}[*Custom.Probability*]:[*Custom.Enemy*][*Custom.Add*]${stateTags.join('、')}`
        }
      ]);
    }
    if (data._stamina) {
      ctx.addNode('AfterResult', {
        form: 'effect',
        type: 'Stat',
        text: `[*Custom.Player*][*PlayerStat.sp*]+(1+[*Custom.Enemy*][*EffectText.SupportCount*])×${data._stamina}`
      });
    }
  },

  S_029: (data, ctx) => {
    const conds = [];
    if ((data._rounds ?? 1) > 1) conds.push(`[%[*EffectText.EveryRounds,${data._rounds}*]%]`);
    if ((data._staminaLevel ?? 0) > 0) conds.push(`[%[*Custom.Player*][*CombatStat.stamina-level*]≥${data._staminaLevel}%]`);
    conds.push('[%[*Custom.Player*][*CombatStat.combo*]>0%]');

    const dmg = formatSimpleDice(data._dice ?? 1, 6);
    const nodes = [
      {
        form: 'effect',
        type: 'Damage',
        text: `[*EffectText.Deal*][*Custom.Enemy*]${dmg}×(1+[*CombatStat.combo*]×${formatPct(data._rate ?? 0.1)})[*EffectText.Damage*]`
      }
    ];
    for (const item of data._stateItem ?? []) {
      nodes.push(...ctx.formatApplyState(item, { relDir: 'post' }));
    }
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    ctx.addBranch('AfterResult', conds.join('[*Custom.And*]'), nodes);
  },

  S_030: (data, ctx) => {
    const nodes = [];
    if (data._parryRate) nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Player*][*CombatStat.block-parry*]${formatPct(data._parryRate, true)}` });
    if (data._dodgeRate) nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Player*][*CombatStat.dodge*]${formatPct(data._dodgeRate, true)}` });
    if (nodes.length > 0) {
      ctx.addBranch('AfterAction', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.block*]%]', nodes);
    }
    if (data._effect?._name) {
      const meta = ctx.resolveEffectRef(data._effect);
      ctx.addBranch('AfterResult', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.block*]%][*Custom.And*][%[*EffectText.TargetMissed*]%]', [
        { form: 'effect', type: 'State', text: `[*Custom.Player*][*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}` }
      ]);
    }
  },

  S_031: (data, ctx) => {
    const atkRate = data._attackRate ?? 0.5;
    const defRate = Math.max(0, 1 - atkRate);
    const atkNodes = [{ form: 'effect', type: 'Damage', text: `[*EffectText.Deal*][*Custom.Enemy*]${formatDice(data._dice)}[*EffectText.Damage*]` }];
    if (data._effect?._name) {
      const meta = ctx.resolveEffectRef(data._effect);
      atkNodes.push({ form: 'effect', type: 'State', text: `[*Custom.Enemy*][*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}` });
    }
    if (hasVfx(data._attackVfxItem)) atkNodes.push(vfxNode());

    const defNodes = [
      { form: 'effect', type: 'Defence', text: `[*Custom.Player*][*EffectText.DamageAbsorb*]${formatPct(data._absortRate ?? 0.2, true)}` },
      { form: 'effect', type: 'Stat', text: `[*Custom.Player*][*PlayerStat.sp*]${formatSigned(data._addStamina ?? 5)}` }
    ];
    if (hasVfx(data._defenseVfxItem)) defNodes.push(vfxNode());

    ctx.addNode('AfterResult', {
      form: 'branch',
      type: 'Random',
      text: '',
      branches: [
        { index: 0, text: `[*Custom.Probability*]:${formatPct(atkRate)}`, content: atkNodes },
        { index: 1, text: `[*Custom.Probability*]:${formatPct(defRate)}`, content: defNodes }
      ]
    });
  },

  S_032: (data, ctx) => {
    ctx.addBranch('AfterAction', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.any-attack*]%]', [
      { form: 'effect', type: 'Defence', text: `[*Custom.Player*][*EffectText.DamageAbsorb*]${formatPct(data._absortRate ?? 0.2, true)}` }
    ]);
    const nodes = [
      { form: 'effect', type: 'Damage', text: `[*EffectText.Deal*][*Custom.Enemy*]${formatSimpleDice(data._dice ?? 5, 6)}[*EffectText.Damage*]` }
    ];
    if (data._combo) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Player*][*CombatStat.combo*]${formatSigned(data._combo)}` });
    }
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    ctx.addBranch('AfterResult', '[%[*EffectText.Other*]%]', nodes);
  },

  S_033: (data, ctx) => {
    if (data._level_1_stamina) {
      ctx.addBranch('AfterResult', '[%[*Custom.Enemy*][*Custom.Use*][*CombatAction.attack*]%][*Custom.And*][%[*Custom.Player*][*Custom.Use*][*CombatAction.block*]%]', [
        { form: 'effect', type: 'Stat', text: `[*Custom.Enemy*][*PlayerStat.sp*]-${data._level_1_stamina}` }
      ]);
    }
    if (data._level_2_stamina) {
      ctx.addBranch('AfterResult', '[%[*Custom.Player*][*CombatStat.stamina-level*]≥2%][*Custom.And*][%[*Custom.Player*][*Custom.Use*][*CombatAction.any-attack*]%]', [
        { form: 'effect', type: 'Stat', text: `[*Custom.Enemy*][*PlayerStat.sp*]-${data._level_2_stamina}` }
      ]);
    }
    if (data._applyStateItem?._effect) {
      const meta = ctx.resolveEffectRef(data._applyStateItem._effect);
      const prob = probPrefix(data._applyStateItem._castRate ?? 1);
      ctx.addBranch(
        'AfterResult',
        '[%[*Custom.Player*][*CombatStat.stamina-level*]≥3%][*Custom.And*]([%[*Custom.Player*][*Custom.Use*][*CombatAction.any-attack*]%][*Custom.Or*][%[*Custom.Player*][*Custom.Use*][*CombatAction.block*]%])',
        [{ form: 'effect', type: 'State', text: `${prob}[*Custom.Enemy*][*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}` }]
      );
    }
  },

  S_034: (data, ctx) => {
    ctx.addBranch('BeforeAction', '[%[*Custom.Player*][*EffectText.NoDebuff*]%]', [
      { form: 'effect', type: 'Stat', text: `[*Custom.Player*][*PlayerStat.sp*]${formatSigned(data._addStamina ?? 1)}` }
    ]);
  },

  S_035: (data, ctx) => {
    if (data._applyItem?._effect) {
      const meta = ctx.resolveEffectRef(data._applyItem._effect);
      const tag = ctx.formatEffectTag(meta, 'post');
      ctx.addNode('BeforeAction', {
        form: 'branch',
        type: 'Condition',
        text: '',
        branches: [
          {
            index: 0,
            text: '[%[*Custom.Player*][*EffectText.HasDebuff*]%]',
            content: [{ form: 'effect', type: 'State', text: `[*Custom.Player*][*Custom.Remove*]${tag}` }]
          },
          {
            index: 0,
            text: '[%[*Custom.Player*][*EffectText.NoDebuff*]%]',
            content: [{ form: 'effect', type: 'State', text: `[*Custom.Player*][*Custom.Add*]${tag}` }]
          }
        ]
      });
    }
    const atkNodes = [{ form: 'effect', type: 'Damage', text: `[*EffectText.Deal*][*Custom.Enemy*]${formatDice(data._diceStat)}[*EffectText.Damage*]` }];
    if (hasVfx(data._attackVfxItem)) atkNodes.push(vfxNode());
    ctx.addBranch('AfterResult', '[%[*Custom.Player*][*EffectText.NoDebuff*]%]', atkNodes);
  },

  S_036: (data, ctx) => {
    ctx.addBranch('AfterResult', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.attack*][*Custom.Hit*]%]', [
      {
        form: 'effect',
        type: 'Stat',
        text: `[*EffectText.AccordingTo*][*Custom.Player*][*CombatStat.weapon*][*CombatStat.poison-value*]、[*CombatStat.paralysis-value*](${formatPct(data._rate ?? 0.1)})[*EffectText.Increase*][*Custom.Enemy*][*CombatStat.poison-value*]、[*CombatStat.paralysis-value*]`
      }
    ]);
  },

  S_037: (data, ctx) => {
    ctx.addBranch('AfterResult', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.attack*][*Custom.Hit*]%]', [
      { form: 'effect', type: 'Stat', text: `[*Custom.Player*][*CombatStat.combo*]+[*EffectText.RandomRange,1,${data._combo ?? 3}*]` }
    ]);
    const burstNodes = [
      { form: 'effect', type: 'Damage', text: `[*EffectText.Deal*][*Custom.Enemy*]${formatDice(data._diceStat)}[*EffectText.Damage*]` },
      { form: 'effect', type: 'State', text: '[*EffectText.RemoveAfterTrigger*]' }
    ];
    if (hasVfx(data._vfxItem)) burstNodes.push(vfxNode());
    ctx.addBranch('AfterResult', `[%[*Custom.Player*][*CombatStat.combo*]>${data._comboAttack ?? 10}%]`, burstNodes);

    ctx.addNode('Remove', { form: 'effect', type: 'Stat', text: '[*Custom.Player*][*EffectText.ClearStamina*]' });
  },

  S_038: (data, ctx) => {
    ctx.addBranch('AfterAction', '[%[*Custom.Player*][*CombatStat.stamina-level*]<1%]', [
      { form: 'effect', type: 'Defence', text: `[*Custom.Player*][*EffectText.DamageAbsorb*]+${data._damageAbsort ?? 10}%` }
    ]);
    ctx.addBranch('AfterAction', '[%[*Custom.Player*][*CombatStat.stamina-level*]≥1%][*Custom.And*][%[*Custom.Enemy*][*Custom.Use*][*CombatAction.ultimate*]%]', [
      { form: 'effect', type: 'Defence', text: '[*Custom.Player*][*CombatStat.dodge*]+100%' }
    ]);

    ctx.addBranch('AfterResult', '[%[*Custom.Player*][*CombatStat.stamina-level*]<1%][*Custom.And*][%[*Custom.Enemy*][*Custom.Use*][*CombatAction.any-attack*][*Custom.Hit*]%]', [
      { form: 'effect', type: 'Stat', text: `[*Custom.Player*][*PlayerStat.sp*]${formatSigned(data._stamina ?? -3)}` }
    ]);

    const ultCounterNodes = [{ form: 'effect', type: 'Stat', text: '[*Custom.Player*][*EffectText.ClearStamina*]' }];
    if (data._applyStateItem?._effect) {
      const meta = ctx.resolveEffectRef(data._applyStateItem._effect);
      ultCounterNodes.push({ form: 'effect', type: 'State', text: `[*Custom.Enemy*][*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}` });
    }
    ctx.addBranch('AfterResult', '[%[*Custom.Player*][*CombatStat.stamina-level*]≥1%][*Custom.And*][%[*Custom.Enemy*][*Custom.Use*][*CombatAction.ultimate*]%]', ultCounterNodes);
  },

  S_039: (_data, ctx) => {
    ctx.addNode('BeforeAction', { form: 'effect', type: 'State', text: '[*Custom.Enemy*][*EffectText.DisableAllSupport*]' });
  },

  S_040: (data, ctx) => {
    const beforeNodes = [];
    if (data._additionDamageRate) {
      beforeNodes.push({ form: 'effect', type: 'Damage', text: `[*EffectText.PerCombo*]:[*Custom.Player*][*EffectText.Damage*]${formatSigned(data._additionDamageRate)}%` });
    }
    if (data._defenceRate) {
      beforeNodes.push({ form: 'effect', type: 'Stat', text: `[*EffectText.PerCombo*]:[*Custom.Player*][*CombatStat.defence*]${formatSigned(data._defenceRate)}` });
    }
    if (data._addStaminaRate) {
      beforeNodes.push({ form: 'effect', type: 'Stat', text: `[*EffectText.PerCombo*]:[*Custom.Player*][*PlayerStat.sp*]${formatSigned(data._addStaminaRate)}` });
    }
    ctx.addNode('BeforeAction', beforeNodes);

    const hitNodes = [{ form: 'effect', type: 'Damage', text: `[*EffectText.Deal*][*Custom.Enemy*]${formatDice(data._damage_1)}[*EffectText.Damage*]` }];
    if (data._addCombo) {
      hitNodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Player*][*CombatStat.combo*]${formatSigned(data._addCombo)}` });
    }
    if (hasVfx(data._vfxItem_1)) hitNodes.push(vfxNode());
    ctx.addBranch('AfterResult', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.any-attack*][*Custom.Hit*]%]', hitNodes);

    const finisherNodes = [
      { form: 'effect', type: 'Damage', text: `[*EffectText.Deal*][*Custom.Enemy*]${formatDice(data._damage_2)}[*EffectText.Damage*]` },
      { form: 'effect', type: 'Stat', text: '[*Custom.Player*][*EffectText.ClearCombo*]' }
    ];
    if (hasVfx(data._vfxItem_2)) finisherNodes.push(vfxNode());

    const comboBranches = [
      { index: 0, text: `[%[*Custom.Player*][*CombatStat.combo*]>${data._combo_2 ?? 12}%]`, content: finisherNodes }
    ];
    if (data._applyStateItem?._effect) {
      const meta = ctx.resolveEffectRef(data._applyStateItem._effect);
      comboBranches.push({
        index: 0,
        text: `[%[*Custom.Player*][*CombatStat.combo*]>${data._combo_1 ?? 8}%]`,
        content: [{ form: 'effect', type: 'State', text: `[*Custom.Player*][*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}` }]
      });
    }
    ctx.addNode('AfterResult', { form: 'branch', type: 'Condition', text: '', branches: comboBranches });
  },

  S_041: (data, ctx) => {
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Stat',
      text: `${probPrefix(data._addDodgeRate ?? 0.5)}[*Custom.Player*][*CombatStat.dodge*]${formatSigned(data._addDodge ?? 50)}%`
    });

    const dodgeNodes = [
      {
        form: 'effect',
        type: 'Damage',
        text: `${probPrefix(data._dodgeAttackRate ?? 0.5)}[*EffectText.Deal*][*Custom.Enemy*]${formatDice(data._damage_1)}[*EffectText.Damage*]`
      }
    ];
    if (hasVfx(data._vfxItem_1)) dodgeNodes.push(vfxNode());
    ctx.addBranch('AfterResult', '[%[*CombatInfo.dodgeSuccess*]%]', dodgeNodes);

    const comboNodes = [
      {
        form: 'effect',
        type: 'Damage',
        text: `[*CombatStat.combo*]×${formatPct(data._comboAttackRate ?? 0.1)}[*Custom.Probability*]:[*EffectText.Deal*][*Custom.Enemy*]${formatDice(data._damage_2)}[*EffectText.Damage*]`
      }
    ];
    if (data._applyStateItem?._effect) {
      const meta = ctx.resolveEffectRef(data._applyStateItem._effect);
      comboNodes.push({ form: 'effect', type: 'State', text: `[*Custom.Enemy*][*Custom.Add*]${ctx.formatEffectTag(meta, 'post')}` });
    }
    if (hasVfx(data._vfxItem_2)) comboNodes.push(vfxNode());
    ctx.addNode('AfterResult', comboNodes);
  },

  S_042: (data, ctx) => {
    if (data._flagData?._name) {
      const initFlag = ctx.formatFlagEffect(data._flagData, 0, '=');
      if (initFlag) ctx.addNode('Init', initFlag);
    }
    const condParts = ['[%[*Custom.Player*][*CombatStat.combo*]=0%]'];
    if (data._existState?._name) {
      const eMeta = ctx.resolveEffectRef(data._existState);
      condParts.push(`[%[*Custom.Player*][*Custom.Have*]${ctx.formatEffectTag(eMeta, 'pre')}%]`);
    }
    const cond = condParts.join('[*Custom.Or*]');
    ctx.addBranch('BeforeAction', cond, [
      { form: 'effect', type: 'Action', text: '[*Custom.Player*][*EffectText.BlockAction*][*CombatAction.any-attack*]' }
    ]);

    const afterNodes = [];
    if (data._flagData?._name) {
      const incFlag = ctx.formatFlagEffect(data._flagData, 1, '+');
      if (incFlag) afterNodes.push(incFlag);
    }
    if (data._targetState?._name) {
      ctx.resolveEffectRef(data._targetState);
      const tMeta = ctx.resolveEffectRef(data._targetState);
      ctx.addRel('intra', { Effect: [tMeta.id] });
    }
    afterNodes.push({ form: 'effect', type: 'Stat', text: '[*Custom.Player*][*CombatStat.combo*]+1' });
    ctx.addBranch('AfterResult', cond, afterNodes);
  },

  S_043: (data, ctx) => {
    const rate = data._rate ?? 0.1;
    ctx.addNode('BeforeAction', {
      form: 'branch',
      type: 'Condition',
      text: '',
      branches: [
        {
          index: 0,
          text: '[%[*Custom.Player*][*PlayerStat.sp*]>[*Custom.Enemy*][*PlayerStat.sp*]%]',
          content: [{ form: 'effect', type: 'Stat', text: `[*Custom.Player*][*CombatStat.six-stats*]${formatPct(rate, true)}` }]
        },
        {
          index: 0,
          text: '[%[*Custom.Player*][*PlayerStat.sp*]<[*Custom.Enemy*][*PlayerStat.sp*]%]',
          content: [{ form: 'effect', type: 'Stat', text: `[*Custom.Player*][*CombatStat.six-stats*]-${formatPct(Math.abs(rate))}` }]
        }
      ]
    });
  },

  S_044: (data, ctx) => {
    const actions = attackFlagsTerm(data._attackAction ?? true, data._weaponAction ?? true, data._ultimateAction ?? true);
    const prob = probPrefix(data._rate ?? 1);
    const removeSuffix = data._remove ? ' ([*EffectText.RemoveAfterTrigger*])' : '';
    const blockNodes = [
      {
        form: 'effect',
        type: 'Defence',
        text: `${prob}[*Custom.Player*][*EffectText.DamageAbsorb*]${formatPct(data._damageAbsort ?? 1, true)}${removeSuffix}`
      }
    ];
    if (hasVfx(data._blockVFX)) blockNodes.push(vfxNode());
    ctx.addBranch('Attacked', `[%[*Custom.Enemy*][*Custom.Use*]${actions}%]`, blockNodes);

    const expireNodes = [
      {
        form: 'effect',
        type: 'Damage',
        text: `${prob}[*EffectText.Deal*][*Custom.Enemy*]${formatDice(data._diceStat)}[*EffectText.Damage*]`
      }
    ];
    if (hasVfx(data._vfxItem)) expireNodes.push(vfxNode());
    ctx.addBranch('Remove', '[%[*EffectText.OnExpire*]%]', expireNodes);
  },

  S_045: (data, ctx) => {
    ctx.addBranch('AfterAction', '[%[*Custom.Player*][*Custom.Use*][*CombatAction.ultimate*]%]', [
      {
        form: 'effect',
        type: 'Damage',
        text: `[*EffectText.PerLevel*][*CombatStat.xingyi*]:[*Custom.Player*][*EffectText.Damage*]${formatPct(data._rate ?? 1, true)}`
      }
    ]);
  },

  S_046: (data, ctx) => {
    ctx.addNode('Init', {
      form: 'effect',
      type: 'Stat',
      text: `[*EffectText.AccordingTo*][*Custom.Player*][*CombatStat.internal*](${formatPct(data._rate ?? 1)})[*EffectText.Increase*][*Custom.Player*][*CombatStat.max-sp*]`
    });
  },

  S_047: (data, ctx) => {
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Stat',
      text: `[*Custom.Player*][*EffectText.Restore*]${formatPct(data._rate ?? 1)}[*CombatStat.max-sp*]`
    });
  },

  S_048: (data, ctx) => {
    const th = data._thresold ?? 40;
    ctx.addNode('Condition', { form: 'effect', type: 'Stat', text: `[%[*Label.Stat,karma*]<${th}%]` });
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Damage',
      text: `[*EffectText.AccordingTo*](100-[*Label.Stat,karma*])×${formatPct(data._rate ?? 1)}[*EffectText.Increase*][*Custom.Player*][*EffectText.CritDice*]`
    });
  },

  S_049: (data, ctx) => {
    ctx.addNode('Condition', { form: 'effect', type: 'Stat', text: `[%[*Custom.Enemy*][*Label.Stat,disposition*]<${data._threshold ?? 20}%]` });
    if (data._applyState?._effect) {
      ctx.addNode('BeforeAction', ctx.formatApplyState(data._applyState, { relDir: 'post' }));
    }
  },

  S_050: (data, ctx) => {
    ctx.addNode('Condition', { form: 'effect', type: 'Stat', text: `[%[*Custom.Enemy*][*Label.Stat,disposition*]<${data._threshold ?? 20}%]` });
    if (data._applyState?._effect) {
      ctx.addNode('BeforeAction', ctx.formatApplyState(data._applyState, { relDir: 'post' }));
    }
  },

  S_051: (data, ctx) => {
    const cap = (data._max ?? 0) > 0 ? ` ([*EffectText.Max,${data._max}*])` : '';
    ctx.addBranch('AfterResult', '[%[*Custom.Enemy*][*Custom.Use*][*CombatAction.any-attack*][*Custom.Hit*]%]', [
      {
        form: 'effect',
        type: 'Stat',
        text: `[*EffectText.AccordingTo*][*EffectText.Damaged*](${formatPct(data._rate ?? 0.1)})[*EffectText.Restore*][*Custom.Player*][*PlayerStat.sp*]${cap}`
      }
    ]);
  },

  S_052: (data, ctx) => {
    const target = charTerm(data._characterType ?? '我方');
    const meta = ctx.resolveEffectRef(data._removeEffect);
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Damage',
      text: `${target}[*EffectText.RemoveDamageMod*]:${ctx.formatEffectTag(meta, 'pre')}`
    });
  },

  S_053: (_data, ctx) => {
    ctx.addNode('Init', { form: 'effect', type: 'Stat', text: '[*Custom.Player*][*EffectText.StatBalance*]' });
  },

  S_054: (data, ctx) => {
    let flagText = '';
    if (data._flagData?._name) {
      const flagId = removeUid(data._flagData._name);
      const left = handleFlagStatement(flagId, undefined, ctx.effectId, '=', true).left;
      ctx.addRel('pre', { Flag: [flagId] });
      flagText = ` (${left})`;
    }
    ctx.addNode('Init', { form: 'effect', type: 'Stat', text: `[*Custom.Player*][*EffectText.InheritStatBalance*]${flagText}` });
  },

  S_055: (data, ctx) => {
    const actions = actionListTerm(data._actionType);
    ctx.addBranch('AfterAction', `[%[*Custom.Enemy*][*Custom.Use*]${actions}%]`, [
      { form: 'effect', type: 'Action', text: '[*Custom.Player*][*EffectText.ForceNoInterrupt*]' }
    ]);
  },

  S_056: (data, ctx) => {
    ctx.addBranch('AfterResult', `[%[*Custom.Player*][*CombatStat.combo*]≥${data._comboThreshold ?? 1}%]`, [
      { form: 'effect', type: 'Stat', text: '[*Custom.Player*][*EffectText.ClearCombo*]' },
      { form: 'effect', type: 'Stat', text: `[*Custom.Player*][*PlayerStat.sp*]${formatSigned(data._addStamina ?? 10)}` }
    ]);
  },

  S_057: (data, ctx) => {
    const prob = probPrefix(data._rate ?? 1);
    const nodes = [
      {
        form: 'effect',
        type: 'Damage',
        text: `${prob}[*EffectText.Deal*][*Custom.Both*]${formatDice(data._damage)}[*EffectText.Damage*]`
      }
    ];
    const states = (data._stateEffects ?? []).map((s) => ctx.formatEffectTag(ctx.resolveEffectRef(s), 'post')).filter(Boolean);
    if (states.length > 0) {
      nodes.push({
        form: 'effect',
        type: 'State',
        text: `[*EffectText.RandomPickOne*]:[*Custom.Both*][*Custom.Add*]${states.join('、')}`
      });
    }
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    ctx.addNode('AfterResult', nodes);
  },

  S_058: async (data, ctx) => {
    const checkChar = charTerm(data._checkType ?? '我方');
    const nodes = [{ form: 'effect', type: 'State', text: '[*EffectText.RemoveAfterTrigger*]' }];
    if (data._applyState?._effect) {
      nodes.push(...ctx.formatApplyState(data._applyState, { relDir: 'post', includeVfx: true }));
    }
    if (data._dialogs?.length) {
      nodes.push(...(await ctx.formatDialogs(data._dialogs)));
    }
    ctx.addBranch('AfterResult', `[%${checkChar}[*PlayerStat.hp*]≤${formatNum(data._triggerHealthPct ?? 30)}%%]`, nodes);
  },

  S_059: async (data, ctx) => {
    for (const act of data._removeActions ?? []) {
      const nodes = await parseCombatEventAction(act, ctx);
      ctx.addNode('Remove', nodes);
    }
  },

  S_060: (data, ctx) => {
    const target = charTerm(data._castType ?? '敵方');
    const prob = probPrefix(data._rate ?? 1);
    const nodes = [{ form: 'effect', type: 'State', text: `${prob}${target}[*Custom.RemoveRandomSupport,${data._count ?? 1}*]` }];
    if (hasVfx(data._vfxItem)) nodes.push(vfxNode());
    ctx.addNode('BeforeAction', nodes);
  },

  // === S_Action ===
  S_Action_001: (data, ctx) => {
    const nodes = [];
    if (data._beforeDialogs?.length) nodes.push(...ctx.formatDialogKeys(data._beforeDialogs));
    nodes.push({ form: 'effect', type: 'Action', text: '[*Custom.Player*][*EffectText.Reenter*]' });
    if ((data._restoreRate ?? 0) > 0) {
      nodes.push({
        form: 'effect',
        type: 'Stat',
        text: `[*Custom.Player*][*EffectText.Restore*]${formatPct(data._restoreRate)}[*CombatStat.max-hp*]`
      });
    }
    nodes.push({ form: 'effect', type: 'Stat', text: '[*Custom.Player*][*EffectText.ClearPoisonParalyzed*]' });
    if (data._removeSupport) {
      nodes.push({ form: 'effect', type: 'State', text: '[*Custom.Player*][*EffectText.RemoveFirstSupport*]' });
    }
    if (data._afterDialogs?.length) nodes.push(...ctx.formatDialogKeys(data._afterDialogs));
    ctx.addBranch('Attacked', `[%[*Custom.Player*][*PlayerStat.hp*]≤${data._triggerHealthPct ?? 0}%%]`, nodes);

    const removeNodes = [];
    for (const item of data._removeStateItem ?? []) {
      removeNodes.push(...ctx.formatApplyState(item, { relDir: 'post' }));
    }
    if (removeNodes.length > 0) ctx.addNode('Remove', removeNodes);
  },

  S_Action_002: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Defence',
      text: `[*Custom.Player*][*EffectText.MinHealth,${data._minHealth ?? 10}*]`
    });
    const nodes = [];
    if ((data._restoreRate ?? 0) > 0) {
      nodes.push({
        form: 'effect',
        type: 'Stat',
        text: `[*Custom.Player*][*EffectText.Restore*]${formatPct(data._restoreRate)}[*CombatStat.max-hp*]`
      });
    }
    if ((data._restoreStamina ?? 0) > 0) {
      nodes.push({ form: 'effect', type: 'Stat', text: `[*Custom.Player*][*PlayerStat.sp*]${formatSigned(data._restoreStamina)}` });
    }
    if (nodes.length > 0) {
      ctx.addBranch('Attacked', '[%[*EffectText.BlockFatal*]%]', nodes);
    }
  },

  // === S_VFX ===
  S_VFX_900: (data, ctx) => {
    const phase = data._init ? 'Init' : 'BeforeAction';
    ctx.addNode(phase, vfxNode());
  }
};
