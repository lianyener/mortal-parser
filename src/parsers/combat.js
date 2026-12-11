import { CACHE, CACHE_FULFILL, REF_MAP, REGEX_RELATIONSHIP } from '../core/state.js';
import { getJsonList, getDataJson, getGameJson, isValidJson, removeUid, mapWithConcurrency, sortKeys, exportJson, updateNameDraftItem, writeLog } from '../core/io.js';
import { loadCache } from '../core/cacheLoader.js';
import { mergeRelation, mergeCharacterRelation } from '../core/relation.js';
import { handleFlagStatement, handleStatement, convertComparison, convertLogic, queryItemId, getStat } from '../core/expression.js';
import { buildLogicView } from '../core/logicView.js';

// 解析戰鬥事件
export async function parseCombat() {
  // 讀取檔案清單、前置Cache
  const [files, custom, supportCustom, nameDraft] = await Promise.all([
    getJsonList('CombatLevel'),
    getDataJson('combatCustom'),
    getDataJson('supportCustom'),
    getDataJson('combatName'),
    loadCache(['GROUP', 'FLAG', 'TERM', 'COMBATCHARACTER'])
  ]);

  // 初始化
  const regexPct = /^(.+?)(百分比)?$/;
  let result = {};
  let logicResult = {};
  const termMap = {
    char: { 敵方: 'Enemy', 我方: 'Player' },
    stat: { 血量: 'hp', 氣力: 'sp', 血量值: 'hp', 氣力值: 'sp', 毒藥: 'poison-value', 麻痺: 'paralysis-value' },
    type: { 新增: 'Add', 移除: 'Remove', 無法動作: 'BanAction' },
    action: { 無動作: 'idle', 絕招: 'ultimate', 絕招1: 'ultimate', 絕招2: 'ultimate', 絕招3: 'ultimate', 備揍: 'block', 暗器: 'weapon', 捅人: 'attack', 嘴砲: 'curse', 指令: 'action' }
  };
  const cache = { action: {}, condition: {}, character: {}, effect: {} };

  // Helper: 轉換詞語
  const getTerm = (type, term, parent = 'Custom') => `[*${parent}.${termMap?.[type]?.[term] ?? 'Unknown'}*]`;

  // Helper: 輔助技能轉換角色
  const queryCharacterIds = (supportId) => {
    const supportName = CACHE.TERM.COMBAT_SKILL?.[supportId];
    const customIds = supportCustom?.[supportId]?.name ?? [];
    const charIds = customIds.length ? customIds : [REF_MAP.CHARACTER?.[supportName]];
    const result = [];
    for (const charId of charIds) {
      if (charId) result.push(charId);
      // 記錄給草稿用
      else supportCustom[supportId] = { name: [], support: supportName ?? '' };
    }
    return result;
  };

  // Helper: 取得決鬥效果
  const getCombatEffect = async (name) => {
    // 檢查Cache
    let effect = cache.effect?.[name];
    if (effect) return effect;

    // 讀取資料
    const data = await getGameJson(name, 'CombatStateEffectScriptable');
    if (!isValidJson(data, name)) effect = { key: '[*CombatSkill.Name.Unknown*]', type: '[*Custom.Unknown*]', show: false };
    else {
      const id = data._key;
      const type = data._stateType;
      effect = { key: `[*Label.${type},${id}*]`, type: `[*Custom.${type}*]`, show: data._show ? '' : '*', rel: { Effect: [id] } };
      if (type === 'Support') {
        const charIds = queryCharacterIds(id);
        if (charIds.length > 0) effect.rel.Character = charIds;
      }
    }

    // 寫入Cache並回傳
    return (cache.effect[name] = effect);
  };

  // 勝敗旗標處理流程
  const processResult = (results, rel, combatId) => {
    const content = [];
    for (const item of results ?? []) {
      const flagId = removeUid(item._flag._name);
      const state = item._state || 0;
      const stat = handleFlagStatement(flagId, state, combatId, undefined, true);
      mergeRelation(rel.post, { Flag: [flagId] });
      content.push({ form: 'effect', type: 'Flag', text: stat.text });
    }
    return content.length > 0 ? content : [{ form: 'effect', type: 'Remark', text: '※[*System.NA*]' }];
  };

  // 行動處理流程
  const processAction = async (action, enemyName, rel, combatId) => {
    // 取得鍵值
    const type = action._type;
    const key = action._name;
    const cacheId = `${combatId}:${type}:${key}`;

    // 取得Cache或解析內容
    const subResult =
      cache.action?.[cacheId] ??
      (await (async () => {
        try {
          // 載入行動
          const data = await getGameJson(key, type);
          if (!isValidJson(data, key)) {
            return { content: [{ form: 'effect', type: 'System', text: '※[*Custom.Unknown*]' }] };
          }

          // 解析行動
          switch (type) {
            // 強制指令
            case 'CombatEventActionCrazyMode': {
              const text = `${getTerm('char', data._character)}[*Custom.ForceAction*]:[*CombatAction.${data._mode.toLowerCase()}*]`;
              return { content: [{ form: 'effect', type: 'Action', text }] };
            }
            // 強制空過
            case 'CombatEventActionIdleRound': {
              const text = `[*Custom.Both*][*Custom.IdleRound,${data._rounds}*]`;
              return { content: [{ form: 'effect', type: 'Action', text }] };
            }
            // 事件對話
            case 'CombatEventActionDialog': {
              const content = [{ form: 'effect', type: 'Dialog', text: '◇[*Custom.EventDialog*]' }];
              for (const dialogItem of data._dialogs) {
                // 記錄資料
                const dialogChar = dialogItem._character;
                const dialog = { char: '', type: 'character', lines: `[*CombatTalking.${dialogItem._key}*]` };

                // 記錄說話角色
                if (dialogChar.startsWith('第三者', 2)) {
                  const charId = await queryItemId(dialogItem._characterKey._name, cache.character, 'StoryMappingItem');
                  dialog.char = `[*CombatCharacter.Name.${charId}*]`;
                } else if (dialogChar.startsWith('我方')) dialog.char = '[*CombatCharacter.Name.player*]';
                else if (dialogChar.startsWith('敵方')) dialog.char = enemyName;

                // 記錄說話類別
                if (dialogChar.endsWith('心想')) dialog.type = 'think';
                else if (dialogChar.endsWith('旁白')) dialog.type = 'narration';

                const text = `${dialog.char}[*DialogType.${dialog.type}*]「${dialog.lines}」`;
                content.push({ form: 'perform', type: 'Dialog', text });
              }
              return { content };
            }
            // 記錄回合數
            case 'CombatEventActionFlagRound': {
              const flagId = removeUid(data._flag._name);
              const flagLeft = handleFlagStatement(flagId, undefined, combatId, '=', true).left;
              const text = `${flagLeft}=[*Custom.Round*]+${data._add}`;
              return { content: [{ form: 'effect', type: 'Flag', text }], rel: { post: { Flag: [flagId] } } };
            }
            // 結束戰鬥
            case 'CombatEventActionLoadScene': {
              return { content: [{ form: 'effect', type: 'System', text: '◎[*Custom.EndCombat*]' }] };
            }
            // 設定旗標
            case 'CombatEventActionModifyFlag': {
              const flagId = removeUid(data._flag._name);
              const stat = handleFlagStatement(flagId, data._state, combatId, undefined, true);
              return { content: [{ form: 'effect', type: 'Flag', text: stat.text }], rel: { post: { Flag: [flagId] } } };
            }
            // 異動角色數值
            case 'CombatEventActionModifyStat':
            case 'CombatEventActionModifyWeaponValue': {
              const unit = data._valueType === '百分比' ? '%' : '';
              const vfx = data._useVFX ? '([*Custom.VFX*])' : '';
              const sign = data._value >= 0 ? '+' : '';
              const text = `${getTerm('char', data._character)}${getTerm('stat', data._type, 'PlayerStat')}${sign}${data._value}${unit}${vfx}`;
              return { content: [{ form: 'effect', type: 'Stat', text }] };
            }
            // 輔助角色被攻擊
            case 'CombatEventActionPunchSupport': {
              const effect = await getCombatEffect(data._support._name);
              const text = `${effect.key}[*Custom.Attacked*]`;
              return { content: [{ form: 'effect', type: 'Action', text }] };
            }
            // 依好感度攻擊
            case 'CombatEventActionRelationshipAttack': {
              const charId = data._relationshipData._name.toLowerCase().replace(REGEX_RELATIONSHIP, '$1');
              const vfx = data._useVFX ? '([*Custom.VFX*])' : '';
              const text = `[*Label.Character,${charId}*][*Custom.RelationshipAttack*]${vfx}`;
              return { content: [{ form: 'effect', type: 'Action', text }], rel: { intra: { Character: [charId] } } };
            }
            // 移除所有狀態
            case 'CombatEventActionRemoveAllStateEffect': {
              const text = `${getTerm('char', data._character)}[*Custom.RemoveAllState*]`;
              return { content: [{ form: 'effect', type: 'State', text }] };
            }
            // 移除所有輔助
            case 'CombatEventActionRemoveAllSupport': {
              const text = `${getTerm('char', data._character)}${data._removeAll ? '[*Custom.RemoveAllSupport*]' : `[*Custom.RemoveRandomSupport,${data._count ?? '1'}*]`}`;
              return { content: [{ form: 'effect', type: 'State', text }] };
            }
            // 設定戰鬥後接續劇本
            case 'CombatEventActionSetStoryScript': {
              return { content: [{ form: 'effect', type: 'System', text: `◎[*Custom.CombatNextScript*][*Label.Script,${data._name}*]` }], rel: { to: { Script: [data._name] } } };
            }
            // 異動角色狀態
            case 'CombatEventActionStateEffect': {
              const effect = await getCombatEffect(data._effect._name);
              const text = `${effect.show}${getTerm('char', data._character)}${getTerm('type', data._type)}${effect.key}`;
              return { content: [{ form: 'effect', type: 'State', text }], rel: data._type === '新增' ? { intra: effect.rel } : null };
            }
            case 'CombatEventActionReduceEffectCount': {
              const effect = await getCombatEffect(data._effect._name);
              const text = `${effect.show}${getTerm('char', data._character)}${effect.key}[*Custom.Reduce,${data._amount}*]`;
              return { content: [{ form: 'effect', type: 'State', text }] };
            }
            // 顯示特效
            case 'CombatEventActionShowImage': {
              return { content: [{ form: 'effect', type: 'Perform', text: '◇[*Custom.ShowImage*]' }] };
            }
            // 顯示特效
            case 'CombatEventActionVFX': {
              return { content: [{ form: 'effect', type: 'Perform', text: '◇[*Custom.VFX*]' }] };
            }
            // 計數事件
            case 'CombatEventActionCount': {
              const branches = [];
              for (const item of data._items ?? []) {
                const actions = [];
                for (const action of item.Actions ?? []) {
                  actions.push(await processAction(action, enemyName, rel, combatId));
                }
                branches.push({ index: 0, text: `[*Custom.Count*]=${item.Count}`, content: actions.flat() });
              }
              return { content: [{ form: 'branch', type: 'Count', text: '', branches }] };
            }
            // 無對應
            default:
              writeLog('error', `Parsing combat action "${cacheId}" failed.`);
              return { content: [] };
          }
        } catch (err) {
          writeLog('error', `Parsing combat action "${cacheId}" failed.`, err);
          return { content: [] };
        }
      })());

    // 寫入Cache並回傳
    cache.action[cacheId] ??= subResult;
    if (subResult?.rel?.intra) mergeRelation(rel.intra, subResult.rel.intra);
    if (subResult?.rel?.post) mergeRelation(rel.post, subResult.rel.post);
    if (subResult?.rel?.to) mergeRelation(rel.to, subResult.rel.to);
    return subResult.content;
  };

  // 條件式處理
  const processCondition = async (condition, rel, combatId) => {
    // 取得鍵值
    const type = condition._type;
    const key = condition._name;
    const cacheId = `${combatId}:${type}:${key}`;

    // 取得Cache或解析內容
    const subResult =
      cache.condition?.[cacheId] ??
      (await (async () => {
        try {
          // 讀取檔案
          const data = await getGameJson(key, type);
          if (!isValidJson(data, key)) return { text: `[*Custom.InvalidCondition,${key}*]` };

          switch (type) {
            // 檢定行動結果
            case 'CombatEventConditionActionResult': {
              const text = `[%${getTerm('char', data._character)}${getTerm('type', data._type)}%]`;
              return { text };
            }
            // 檢定行動種類
            case 'CombatEventConditionActionType': {
              const typesText = [...new Set(data._typeList.map((a) => getTerm('action', a, 'CombatAction')))].join('[*Custom.Or*]');
              const actionResult = data._checkHit ? (data._hit ? '[*Custom.Hit*]' : '[*Custom.NotHit*]') : data._checkSuccess ? (data._success ? '[*Custom.Success*]' : '[*Custom.Failed*]') : '';
              const text = `[%${getTerm('char', data._character)}[*Custom.Use*]${typesText}${actionResult}%]`;
              return { text };
            }
            // 檢定狀態
            case 'CombatEventConditionEffectState': {
              const effect = await getCombatEffect(data._effectState._name);
              const text = `[%${getTerm('char', data._character)}[*Custom.Have*]${effect.key}%]`;
              return { text };
            }
            // 檢定數值
            case 'CombatEventConditionPlayerStat': {
              const var1 = await getStat(data._stat);
              const statement = handleStatement(var1, data._op, data._value, combatId);
              return { text: statement.text, rel: statement.rel };
            }
            // 檢定回合
            case 'CombatEventConditionRound': {
              const text = `[%[*Custom.Round*]${convertComparison(data._op)}${data._round}%]`;
              return { text };
            }
            // 檢定回合旗標
            case 'CombatEventConditionRoundFlag': {
              const flagId = removeUid(data._flagData._name);
              const flagLeft = handleFlagStatement(flagId, undefined, combatId).left;
              const text = `[%[*Custom.Round*]${convertComparison(data._op)}${flagLeft}%]`;
              return { text, rel: { Flag: [flagId] } };
            }
            // 檢定戰鬥數值
            case 'CombatEventConditionStat': {
              const match = data._type.match(regexPct);
              const stat = getTerm('stat', match[1], 'PlayerStat');
              const unit = match[2] ? '%' : '';
              const text = `[%${getTerm('char', data._character)}${stat}${convertComparison(data._op)}${data._value}${unit}%]`;
              return { text };
            }
            // 檢定防禦攻擊
            case 'CombatEventConditionBlockCounterAttack': {
              const typesText = [...new Set(data._attackActionType.map((a) => getTerm('action', a, 'CombatAction')))].join('[*Custom.Or*]');
              const actionResult = data._blockResult === '招架成功' ? '[*CombatInfo.parrySuccess*]' : '';
              const text = `[%${getTerm('char', data._character)}[*CombatAction.block*][*Custom.Counter*]${typesText}${actionResult}%]`;
              return { text };
            }
            // 無對應
            default:
              writeLog('error', `Parsing combat condition "${cacheId}" failed.`);
              return { text: 'Error' };
          }
        } catch (err) {
          writeLog('error', `Parsing combat condition "${cacheId}" failed.`, err);
          return { text: 'Error' };
        }
      })());

    // 寫入Cache並回傳
    cache.condition[cacheId] ??= subResult;
    if (subResult?.rel) mergeRelation(rel.pre, subResult.rel);
    return subResult.text;
  };

  // 主流程
  const process = async (file) => {
    try {
      // 讀取戰鬥資料
      const data = await getGameJson(file, 'CombatLevel');
      if (!isValidJson(data, file)) return;

      // 讀取敵人資料
      const enemyId = REF_MAP.COMBATCHARACTER?.[data._enemyStat?._name];
      const enemyData = CACHE.COMBATCHARACTER?.[enemyId];
      if (!isValidJson(enemyData, `${file}:${data._enemyStat?._name}`)) return;

      // 記錄資訊
      const id = removeUid(file);
      const enemyName = `[*CombatCharacter.Name.${enemyData.name}*]`;
      const branch = { form: 'branch', type: 'Combat', text: '', branches: [] };
      const combat = {
        enemy: enemyName,
        enemyId,
        content: [branch],
        rel: { pre: {}, post: {}, intra: {}, to: {} },
        remark: Array.from(custom?.[id]?.remark ?? [], (_, i) => `[*Combat.Remark.${id}.${i}*]`)
      };
      mergeRelation(combat.rel.intra, { CombatCharacter: [enemyId] });
      mergeCharacterRelation(combat.rel.intra, enemyData.name);
      updateNameDraftItem(nameDraft, id, `${data._desc} 戰${CACHE.TERM.CHARACTER?.[enemyData.name]}`, `[*System.Combat*]-${enemyName}`);

      // 解析戰鬥中事件
      for (const item of data.Events ?? []) {
        // 讀取事件資料
        const eventData = await getGameJson(item._name, 'CombatEventData');
        if (!isValidJson(eventData, item._name)) continue;

        // 解析初始事件
        const initActions = [];
        for (const subItem of eventData._initAction ?? []) {
          initActions.push(...(await processAction(subItem, enemyName, combat.rel, id)));
        }
        if (initActions.length > 0) branch.branches.push({ index: 0, text: '[*Custom.Init*]', content: initActions });

        // 解析條件觸發事件
        for (const subItem of eventData._conditionAction ?? []) {
          const subData = await getGameJson(subItem._name, 'CombatEventConditionAction');
          if (!isValidJson(subData, subItem._name)) continue;

          // 初始化變數
          const conditionPromises = (subData._conditions ?? []).map((c) => processCondition(c, combat.rel, id));
          const actionItems = [...(subData._actions ?? []), ...(subData._afterActions ?? []), ...(subData._afterResult ?? [])].filter((item) => item != null);
          const actionPromises = actionItems.map((a) => processAction(a, enemyName, combat.rel, id));

          // 並行等待結果
          const [conditions, actions] = await Promise.all([Promise.all(conditionPromises), Promise.all(actionPromises)]);

          // 記錄結果
          if (conditions.length > 0) {
            const text = conditions.join(convertLogic(subData._logic));
            branch.branches.push({ index: 0, text, content: actions.flat() });
          }
        }
      }

      // 解析條件結果
      for (const item of data._conditionResult ?? []) {
        const conditionResults = processResult(item._flags, combat.rel, id);
        const conditionPromises = (item._conditions ?? []).map((c) => processCondition(c, combat.rel, id));
        const conditions = await Promise.all(conditionPromises);

        // 記錄結果
        if (conditions.length > 0) {
          const text = conditions.join(convertLogic(item._logic ?? 'AND'));
          branch.branches.push({ index: 0, text, content: conditionResults });
        }
      }

      // 解析勝利影響
      const winResults = processResult(data._winResult, combat.rel, id);
      branch.branches.push({ index: 0, text: '[*Custom.Win*]', content: winResults });

      // 解析戰敗影響
      const loseResults = processResult(data._loseResult, combat.rel, id);
      if (data._deadEnd && data._deadLibrary) {
        const libraryId = removeUid(data._deadLibrary._name);
        const deadEndName = `[*Label.Dead,${libraryId}*]`;
        loseResults.push({ form: 'effect', type: 'Dead', text: deadEndName });
        mergeRelation(combat.rel.post, { Dead: [libraryId] });
      }
      branch.branches.push({ index: 0, text: '[*Custom.Lost*]', content: loseResults });

      const logic = buildLogicView(combat.content);
      result[id] = combat;
      logicResult[id] = { ...combat, content: logic.content, effects: logic.effects };
    } catch (err) {
      writeLog('error', `Parsing combat "${file}" failed.`, err.stack);
    }
  };

  // 並行處理主流程
  await mapWithConcurrency(files, process);
  result = sortKeys(result);
  logicResult = sortKeys(logicResult);
  writeLog('log', '"Combat" parsed successfully!');

  // 並行輸出結果
  await Promise.all([exportJson(logicResult, 'combat'), exportJson(result, 'combatFull'), exportJson(nameDraft, 'combatName'), exportJson(supportCustom, 'supportCustom')]);
  CACHE.COMBAT = logicResult;
  CACHE.COMBAT_FULL = result;
  CACHE_FULFILL.COMBAT = true;
}

