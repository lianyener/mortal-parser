import { REGEX_RELATIONSHIP } from '../../core/state.js';
import { removeUid } from '../../core/io.js';
import { handleFlagStatement } from '../../core/expression.js';
import { charTerm, formatPct, formatPctVal, formatSigned } from './common.js';

// Factory: 封鎖特定指令 (D_Action_002/004/007/008/010)
function makeBlockActionHandler(actionKey) {
  return (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Action',
      text: `${charTerm(data._type ?? '我方')}[*EffectText.BlockAction*][*CombatAction.${actionKey}*]`
    });
  };
}

export const DEBUFF_UNIT_HANDLERS = {
  // === D_Action ===
  D_Action_001: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Action',
      text: `[*Custom.Player*][*EffectText.ActionFailure*]${formatPct(data._rate, true)}`
    });
  },

  D_Action_002: makeBlockActionHandler('attack'),
  D_Action_004: makeBlockActionHandler('ultimate'),

  D_Action_005: (data, ctx) => {
    const key = data._odd ? 'OddRoundCanAction' : 'EvenRoundCanAction';
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Action',
      text: `[*Custom.Player*][*EffectText.${key}*]`
    });
  },

  D_Action_007: makeBlockActionHandler('weapon'),
  D_Action_008: makeBlockActionHandler('curse'),

  D_Action_009: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Action',
      text: `${charTerm(data._type ?? '我方')}[*EffectText.StopAction*]`
    });
  },

  D_Action_010: makeBlockActionHandler('block'),

  // === D_Damage ===
  D_Damage_001: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Damage',
      text: `[*Custom.Player*][*EffectText.Damage*]-${formatPct(Math.abs(data._rate ?? 0))}`
    });
  },

  D_Damage_002: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Damage',
      text: `[*Custom.Enemy*][*EffectText.Damage*]-${formatPct(Math.abs(data._rate ?? 0))}`
    });
  },

  D_Damage_003: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Damage',
      text: `${charTerm(data._type ?? '我方')}[*CombatStat.attack-damage*]${formatPct(data._rate, true)}`
    });
  },

  D_Damage_004: (data, ctx) => {
    const relName = data._data?._name ?? '';
    const charId = relName.toLowerCase().replace(REGEX_RELATIONSHIP, '$1');
    if (charId) ctx.addRel('pre', { Character: [charId] });
    const relLabel = charId ? `[*Label.Relationship,${charId}*]` : '[*PlayerStat.relationship*]';
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Damage',
      text: `[*EffectText.AccordingTo*]${relLabel}×${formatPct(data._rate ?? 0)}[*EffectText.Decrease*][*Custom.Player*][*EffectText.Damage*]`
    });
  },

  // === D_Defence ===
  D_Defence_001: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Defence',
      text: `[*Custom.Player*][*EffectText.Damaged*]${formatPct(data._rate, true)}`
    });
  },

  // === D_Health ===
  D_Health_001: (data, ctx) => {
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Damage',
      text: `${charTerm(data._type ?? '我方')}[*EffectText.Lose*]${formatPct(data._rate)}[*CombatStat.cur-hp*]`
    });
  },

  // === D_Stamina ===
  D_Stamina_001: (data, ctx) => {
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Damage',
      text: `[*Custom.Player*][*EffectText.Lose*]${formatPct(data._rate)}[*CombatStat.cur-sp*]`
    });
  },

  D_Stamina_002: (_data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Stat',
      text: '[*Custom.Player*][*EffectText.StopRestoreStamina*]'
    });
  },

  D_Stamina_003: (data, ctx) => {
    ctx.addNode('Passive', {
      form: 'effect',
      type: 'Damage',
      text: `[*Custom.Player*][*EffectText.CostStaminaDamageHp,${formatPctVal(data._rate ?? 1)}*]`
    });
  },

  D_Stamina_004: (data, ctx) => {
    ctx.addNode('BeforeAction', {
      form: 'effect',
      type: 'Stat',
      text: `${charTerm(data._type ?? '我方')}[*PlayerStat.sp*]-${data._value ?? 1}`
    });
  },

  // === F (Flag) ===
  F_001: (data, ctx) => {
    const node = ctx.formatFlagEffect(data._flagData, 1, '+');
    if (node) ctx.addNode('Init', node);
  },

  F_002: (data, ctx) => {
    const node = ctx.formatFlagEffect(data._flagData, data._state ?? 0, '=');
    if (node) ctx.addNode('Remove', node);
  },

  F_003: (data, ctx) => {
    if (!data._flagData?._name) return;
    const flagId = removeUid(data._flagData._name);
    const flagLeft = handleFlagStatement(flagId, undefined, ctx.effectId, '=', true).left;
    ctx.addRel('post', { Flag: [flagId] });
    const addStr = data._add ? formatSigned(data._add) : '';
    ctx.addNode('Remove', {
      form: 'effect',
      type: 'Flag',
      text: `${flagLeft}=[*Custom.Round*]${addStr}`
    });
  }
};
