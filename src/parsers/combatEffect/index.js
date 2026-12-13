import { CACHE, CACHE_FULFILL } from '../../core/state.js';
import { getJsonList, getGameJson, isValidJson, removeExt, mapWithConcurrency, sortKeys, exportJson, writeLog } from '../../core/io.js';
import { loadCache } from '../../core/cacheLoader.js';
import { mergeRelation } from '../../core/relation.js';
import { buildLogicView } from '../../core/logicView.js';
import { PHASE_ORDER, createEffectContext } from './common.js';
import { buildEffectNameDraft } from './nameDraft.js';
import { BUFF_UNIT_HANDLERS } from './buffUnits.js';
import { DEBUFF_UNIT_HANDLERS } from './debuffUnits.js';
import { CONDITION_UNIT_HANDLERS } from './conditionUnits.js';
import { SPECIAL_UNIT_HANDLERS } from './specialUnits.js';

// 合併所有 Unit 解析器
const UNIT_HANDLERS = {
  ...BUFF_UNIT_HANDLERS,
  ...DEBUFF_UNIT_HANDLERS,
  ...CONDITION_UNIT_HANDLERS,
  ...SPECIAL_UNIT_HANDLERS
};

// 解析決鬥效果
export async function parseCombatEffect(doExport = true) {
  // 載入檔案清單與前置快取 (旗標、用詞)
  const [files] = await Promise.all([getJsonList('CombatStateEffectScriptable'), loadCache(['FLAG', 'TERM'])]);
  if (files.length === 0) return;

  const typeMap = { 常駐: 'Resident', 倒數效果: 'Countdown', 次數: 'Count', 倒數觸發: 'CountdownTrigger' };

  // Pass 1: 預載所有效果的基礎中繼資料，建立 byKey / byFile 索引供 Unit 交叉引用
  const rawList = [];
  const metaIndex = { byKey: new Map(), byFile: new Map() };

  await mapWithConcurrency(files, async (file) => {
    const data = await getGameJson(file, 'CombatStateEffectScriptable');
    if (!isValidJson(data, file)) return;

    const id = data._key;
    const state = data._stateType;
    const meta = {
      id,
      state,
      show: data._show,
      label: `[*Label.${state},${id}*]`
    };
    const fileKey = removeExt(file);
    metaIndex.byKey.set(id, meta);
    metaIndex.byFile.set(fileKey, meta);
    rawList.push({ file, data });
  });

  // Pass 2: 解析每個效果與其 _units
  let fullResult = {};
  let logicResult = {};
  const sharedCaches = { character: {} };

  const processEffect = async ({ file, data }) => {
    try {
      const id = data._key;
      const ctx = createEffectContext(id, metaIndex, sharedCaches);

      // 處理回合數覆寫 (_roundOverrides)
      for (const ov of data._roundOverrides ?? []) {
        if (!ov?._state) continue;
        const ovMeta = ctx.resolveEffectRef(ov._state);
        const tag = ctx.formatEffectTag(ovMeta, 'pre');
        ctx.addBranch('Condition', `[%[*Custom.Have*]${tag}%]`, [
          { form: 'effect', type: 'State', text: `[*EffectText.RoundOverride,${ov._rounds}*]` }
        ]);
      }

      // 依序解析所有 Unit
      for (const unit of data._units ?? []) {
        const unitData = await getGameJson(unit._name, 'CombatStateEffectUnitScriptable');
        if (!isValidJson(unitData, unit._name)) continue;

        const handler = UNIT_HANDLERS[unit._type];
        if (handler) {
          await handler(unitData, ctx);
        } else {
          writeLog('warn', `Unknown combat effect unit type "${unit._type}" in "${id}" (${unit._name}).`);
          ctx.addNode('Passive', { form: 'effect', type: 'System', text: `※[*EffectText.UnknownUnit,${unit._type}*]` });
        }
      }

      // 判斷一個節點樹是否完全只含演出 (form === 'perform')
      const hasLogicNode = (nodes) =>
        (nodes ?? []).some((n) => {
          if (n.form === 'effect') return true;
          if (n.form === 'branch') return (n.branches ?? []).some((b) => hasLogicNode(b.content));
          return false;
        });

      // 合併同一階段中條件完全相同的單分支 Condition 區塊
      const mergeSameCondBranches = (nodes) => {
        const merged = [];
        const condMap = new Map();
        for (const node of nodes) {
          if (node.form === 'branch' && node.type === 'Condition' && !node.text && node.branches?.length === 1) {
            const condText = node.branches[0].text;
            const existing = condMap.get(condText);
            if (existing) {
              existing.branches[0].content.push(...node.branches[0].content);
              continue;
            }
            const cloned = { ...node, branches: [{ ...node.branches[0], content: [...node.branches[0].content] }] };
            condMap.set(condText, cloned);
            merged.push(cloned);
          } else {
            merged.push(node);
          }
        }
        return merged;
      };

      // 彙整非空階段成統一的 content 分歧樹
      const phaseBranches = [];
      for (const phase of PHASE_ORDER) {
        if (ctx.phases[phase].length > 0) {
          phaseBranches.push({
            index: 0,
            text: `[*EffectPhase.${phase}*]`,
            content: mergeSameCondBranches(ctx.phases[phase])
          });
        }
      }
      const fullContent = phaseBranches.length > 0 ? [{ form: 'branch', type: 'Effect', text: '', branches: phaseBranches }] : [];

      // 一般版過濾掉僅含演出(如 S_VFX_900)的孤立階段，若全部階段皆為演出則保留以呈現「僅演出變化」
      const logicPhaseBranches = phaseBranches.filter((b) => hasLogicNode(b.content));
      const logicSourceBranches = logicPhaseBranches.length > 0 ? logicPhaseBranches : phaseBranches;
      const logicSourceContent = logicSourceBranches.length > 0 ? [{ form: 'branch', type: 'Effect', text: '', branches: logicSourceBranches }] : [];

      // 保留既有 rel.post.Effect 欄位（即使為空陣列，與既有格式相容）
      ctx.rel.post.Effect ??= [];

      const baseObj = {
        state: data._stateType,
        type: typeMap[data._type] ?? 'Unknown',
        plural: data._plural,
        noRepeat: data._noRepeat,
        round: data._rounds,
        show: data._show
      };

      const logic = logicSourceContent.length > 0 ? buildLogicView(logicSourceContent) : { content: [], effects: [] };
      fullResult[id] = { ...baseObj, content: fullContent, rel: ctx.rel };
      logicResult[id] = { ...baseObj, content: logic.content, effects: logic.effects, rel: structuredClone(ctx.rel) };
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err.stack ?? err);
    }
  };

  await mapWithConcurrency(rawList, processEffect);

  // Pass 3: 遞迴展開 rel.post.Effect 的傳遞鏈（確保 Talent.skills 維持既有完整子效果鏈，並防止循環）
  const directPostEffects = new Map();
  for (const [id, item] of Object.entries(fullResult)) {
    directPostEffects.set(id, [...(item.rel.post.Effect ?? [])]);
  }
  for (const [id, item] of Object.entries(fullResult)) {
    const visited = new Set([id]);
    const queue = [...(directPostEffects.get(id) ?? [])];
    const collected = [];
    while (queue.length > 0) {
      const nextId = queue.shift();
      if (!nextId || visited.has(nextId)) continue;
      visited.add(nextId);
      collected.push(nextId);
      for (const subId of directPostEffects.get(nextId) ?? []) {
        if (!visited.has(subId)) queue.push(subId);
      }
    }
    if (collected.length > 0) {
      mergeRelation(item.rel.post, { Effect: collected });
      mergeRelation(logicResult[id].rel.post, { Effect: collected });
    }
  }

  fullResult = sortKeys(fullResult);
  logicResult = sortKeys(logicResult);

  // 產出缺少 Name 或 Desc 的效果命名草稿
  const nameDraft = await buildEffectNameDraft({ rawList, logicResult, directPostEffects, metaIndex });
  writeLog('log', '"Combat Effect" parsed successfully!');

  // 輸出一般版、完整版與命名草稿
  if (doExport) {
    await Promise.all([exportJson(logicResult, 'effect'), exportJson(fullResult, 'effectFull'), exportJson(nameDraft, 'effectName')]);
  }
  CACHE.EFFECT = logicResult;
  CACHE.EFFECT_FULL = fullResult;
  CACHE_FULFILL.EFFECT = true;
}
