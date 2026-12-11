import { CACHE, CACHE_FULFILL, STAGE_MAP } from '../core/state.js';
import { getJsonList, getDataJson, getGameJson, isValidJson, removeUid, mapWithConcurrency, sortKeys, exportJson, updateNameDraftItem, writeLog } from '../core/io.js';
import { loadCache } from '../core/cacheLoader.js';
import { mergeRelation } from '../core/relation.js';
import { getCondition, handleFlagStatement, handleStatement, getStatGroup, convertLogic, convertComparison } from '../core/expression.js';

export async function parseMission() {
  // 常數
  const regexTime = /\[\*Custom\.GameTime\*\]([=≥≤])\[\*Custom\.GameTimeText,(\d),(\d{1,2}),(\d)\*\]/;
  const regexMinTime = /[=≥]/;
  const regexMaxTime = /[=≤]/;
  const regexPrefix = /^.+?_/;
  const positionMap = {
    練功塔: 'Tower',
    溫泉: 'Spa',
    義田: 'Farm',
    藥鋪: 'Pharmacy',
    茶肆: 'Teashop',
    外堡: 'Fortress',
    鬧市: 'Downtown',
    神秘房子: 'Secret',
    講經堂: 'Study',
    後山: 'BackMountain',
    大門: 'Door',
    伙房: 'Kitchen',
    鍛冶場: 'Forge',
    煉丹房: 'Alchemy',
    女弟子房: 'Room2',
    弟子房: 'Room1',
    校場: 'Center',
    練武場: 'Center',
    正心堂: 'Mall'
  };

  // 讀取檔案清單、自訂資料、前置Cache
  const [missionFiles, freeFiles, triggerCustom, missionCustom, nameDraft] = await Promise.all([
    getJsonList('MissionData'),
    getJsonList('FreePositionData'),
    getDataJson('triggerCustom'),
    getDataJson('missionCustom'),
    getDataJson('missionName'),
    loadCache(['GROUP', 'FLAG'])
  ]);

  // 解析結果參數
  let trigger = {};
  let mission = {};
  nameDraft.mission ??= {};
  nameDraft.trigger ??= {};

  // 追加自訂任務及觸發
  for (const [id, item] of Object.entries(missionCustom) ?? []) {
    if (id.startsWith('CM_')) {
      mission[id] = { ...item, remark: Array.from(item?.remark ?? [], (_, i) => `[*Mission.Remark.${id}.${i}*]`), rel: { to: { Trigger: item?.trigger ?? [] } } };
      updateNameDraftItem(nameDraft.mission, id);
    }
  }
  for (const [id, item] of Object.entries(triggerCustom) ?? []) {
    if (id.startsWith('CT_')) {
      const tmpSheet = nameDraft?.trigger?.[id]?.sheet ?? '';
      trigger[id] = {
        ...item,
        remark: Array.from(item?.remark ?? [], (_, i) => `[*Trigger.Remark.${id}.${i}*]`),
        sheet: tmpSheet,
        rel: { to: { Script: item.script ? [item.script] : [] }, from: { Mission: [item.mission] } }
      };
      updateNameDraftItem(nameDraft.trigger, id);
      nameDraft.trigger[id].sheet = tmpSheet;
    }
  }

  // Helper: 生成時間字串
  const toTimeText = (timeObj) => {
    return `[*Custom.GameTimeText,${timeObj.Year},${timeObj.Month},${STAGE_MAP[timeObj.Stage] ?? '0'}*]`;
  };

  // 一般任務主流程
  const processMission = async (file) => {
    try {
      // 讀取任務資料
      const missionData = await getGameJson(file, 'MissionData');
      if (!isValidJson(missionData, file)) return;

      // 記錄任務資料
      const missionId = missionData._name;
      mission[missionId] = { trigger: [], init: missionData._initKey, remark: Array.from(missionCustom?.[missionId]?.remark ?? [], (_, i) => `[*Mission.Remark.${missionId}.${i}*]`) };
      updateNameDraftItem(nameDraft.mission, missionId, (missionData._desc ?? '').trim());

      for (const triggerItem of missionData._missions) {
        // 讀取觸發資料
        const triggerData = await getGameJson(triggerItem._name, 'MissionCheckData');
        if (!isValidJson(triggerData, triggerItem._name)) continue;

        // 記錄觸發資料
        const triggerId = triggerData._key;
        mission[missionId].trigger.push(triggerId);
        const tmpSheet = nameDraft?.trigger?.[triggerId]?.sheet ?? '';
        const triggerObj = {
          mission: missionId,
          active: triggerData._active,
          minTime: triggerCustom?.[triggerId]?.time ?? { year: '1', month: '4', stage: '1' },
          maxTime: { year: '', month: '', stage: '' },
          condition: [],
          script: triggerData._startScript,
          content: [],
          sheet: tmpSheet,
          remark: Array.from(triggerCustom?.[triggerId]?.remark ?? [], (_, i) => `[*Trigger.Remark.${triggerId}.${i}*]`),
          rel: { pre: {}, to: {}, from: { Mission: [missionId] } },
          eventFlow: triggerCustom?.[triggerId]?.eventFlow ?? undefined,
          stopFlow: triggerCustom?.[triggerId]?.stopFlow ?? [],
          flowOrder: triggerCustom?.[triggerId]?.flowOrder ?? undefined
        };
        if (triggerObj.script) mergeRelation(triggerObj.rel.to, { Script: [triggerObj.script] });
        if (!triggerObj.active) triggerObj.remark.unshift('※[*Custom.TriggerDisable*]');

        updateNameDraftItem(nameDraft.trigger, triggerId, (triggerData._desc ?? '').trim());
        nameDraft.trigger[triggerId].sheet = tmpSheet;

        // 判斷主支線
        const type = missionId === 'main' ? 'Main' : 'Sub';
        triggerObj.type = type;
        if (triggerId !== missionData._initKey) triggerObj.condition.push(`[*Custom.TriggerSet,${type}*]`);

        // 確認是否有特定時間條件
        if (triggerData._dayCheck) {
          // 條件為特定時間
          if (triggerData._timeCheckType === '特定') {
            const time = triggerData._specificTime;
            triggerObj.minTime = triggerObj.maxTime = { year: time.Year.toString(), month: time.Month.toString(), stage: STAGE_MAP[time.Stage] ?? '0' };
            triggerObj.condition.push(`[*Custom.SpecificTime*]: ${toTimeText(time)}`);
          }
          // 條件為時間區間
          else {
            const minTime = triggerData._minTime;
            const maxTime = triggerData._maxTime;
            triggerObj.minTime = { year: minTime.Year.toString(), month: minTime.Month.toString(), stage: STAGE_MAP[minTime.Stage] ?? '0' };
            triggerObj.maxTime = { year: maxTime.Year.toString(), month: maxTime.Month.toString(), stage: STAGE_MAP[maxTime.Stage] ?? '0' };
            triggerObj.condition.push(`[*Custom.SpecificPeriod*]: ${toTimeText(minTime)}~${toTimeText(maxTime)}`);
          }
        }

        // 確認其他觸發條件
        for (const condition of triggerData._conditions) {
          const rules = [];
          for (const item of condition._items) {
            // 處理變數及判斷式
            const var1 = await getStatGroup(item._value1._name);
            const var2 = await getStatGroup(item._value2._name);
            const statement = handleStatement(var1, item._compareOp, var2, triggerObj.script);
            rules.push(statement.text);
            mergeRelation(triggerObj.rel.pre, statement.rel);

            // 有時間條件則更新最早最晚觸發時間
            if (!triggerData._dayCheck || triggerData._timeCheckType !== '特定') {
              const match = statement.text.match(regexTime);
              if (match && regexMinTime.test(match[1])) triggerObj.minTime = { year: match[2], month: match[3], stage: match[4] };
              if (match && regexMaxTime.test(match[1])) triggerObj.maxTime = { year: match[2], month: match[3], stage: match[4] };
            }
          }

          // 加入條件
          if (rules.length > 0) {
            if (condition._logicOp === 'OR') triggerObj.condition.push(rules.join('[*Custom.Or*]'));
            else triggerObj.condition.push(...rules);
          }
        }

        // 確認是否為地點觸發並判斷非地點觸發之優先權
        const position = triggerData._position;
        let priority = type === 'Main' ? 1 : triggerData._beforeMainMission ? 0 : 2;
        if (position !== '無') {
          triggerObj.condition.push(`[*Custom.GoTo*][*Label.Place,${positionMap[position] ?? 'Unknown'}*]`);
          priority = 4;
        } else if (priority !== 1) {
          triggerObj.condition.push(`※[*Custom.TriggerPriority,${priority ? 'LowerThan' : 'HigherThan'}*]`);
        }

        // 是否有設定接續觸發
        const nextState = triggerData._nextStateName;
        if (nextState) {
          let text;
          if (nextState === 'clear') text = `◎[*Custom.SetClear*]:[*Label.Mission,${missionId}*]`;
          else {
            text = `◎[*Label.Mission,${missionId}*][*Custom.SetTrigger*]:[*Label.Trigger,${nextState}*]`;
            mergeRelation(triggerObj.rel.to, { Trigger: [nextState] });
          }
          triggerObj.content.push({ form: 'effect', type: 'System', text });
        }

        // 設定排序值
        triggerObj.orderKey = triggerCustom?.[triggerId]?.orderKey ?? `${triggerObj.minTime.year}-${triggerObj.minTime.month.padStart(2, '0')}-${triggerObj.minTime.stage}-${priority}-${triggerId}`;

        // 回存結果
        trigger[triggerId] = triggerObj;
      }
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err.stack);
    }
  };

  // 自由行動主流程
  const processFree = async (file) => {
    try {
      // 讀取任務資料
      const data = await getGameJson(file, 'FreePositionData');
      if (!isValidJson(data, file)) return;

      // 記錄資訊
      const name = removeUid(file).replace(regexPrefix, '');
      const id = positionMap[name] ?? name;
      mission['CM_Free']?.trigger?.push(id);
      const tmpSheet = nameDraft?.trigger?.[id]?.sheet ?? '';
      const triggerObj = {
        mission: 'CM_Free',
        active: true,
        script: data._defaultScript,
        content: [],
        remark: [],
        condition: [`[*Custom.GoTo*][*Label.Place,${id}*]`],
        rel: { pre: {}, post: {}, to: { Script: [data._defaultScript] }, from: { Mission: ['CM_Free'] } },
        type: 'SubFree',
        sheet: tmpSheet,
        minTime: { year: '1', month: '4', stage: '1' },
        maxTime: { year: '', month: '', stage: '' },
        orderKey: `1-04-1-3-${id}`,
        eventFlow: triggerCustom?.[id]?.eventFlow ?? undefined,
        stopFlow: triggerCustom?.[id]?.stopFlow ?? [],
        flowOrder: triggerCustom?.[id]?.flowOrder ?? undefined
      };
      updateNameDraftItem(nameDraft.trigger, id, name);
      nameDraft.trigger[id].sheet = tmpSheet;

      // 處理停用條件
      const disableKey = data?._disableCondition?._name;
      if (disableKey) {
        const disableData = await getGameJson(disableKey, 'ConditionResultData');
        if (isValidJson(disableData, disableKey)) {
          const disable = await getCondition(disableData, disableKey, true);
          triggerObj.condition.unshift(disable.name);
          mergeRelation(triggerObj.rel.pre, disable.rel);
        }
      }

      // 處理條件式
      for (const condition of data._conditionFlags ?? []) {
        // 初始化
        const branch = { form: 'branch', type: 'Switch', branches: [] };
        const rules = [];
        const trueSet = [];
        const falseSet = [];

        // 解析條件
        for (const item of condition._condition?._items ?? []) {
          const var1 = await getStatGroup(item._value1._name);
          const var2 = await getStatGroup(item._value2._name);
          const statement = handleStatement(var1, item._compareOp, var2);
          rules.push(statement.text);
          mergeRelation(triggerObj.rel.pre, statement.rel);
        }
        branch.text = `[*BranchType.Switch*]：${rules.join(convertLogic(condition._condition._logicOp))}`;

        // 解析影響旗標
        for (const item of condition._flagItem ?? []) {
          const flag = removeUid(item._flagData._name);
          const trueState = item._trueState;
          const falseState = item._falseState;
          mergeRelation(triggerObj.rel.post, { Flag: [flag] });
          if (trueState != null) trueSet.push({ form: 'effect', type: 'Flag', text: handleFlagStatement(flag, trueState, null, '=', true).text });
          if (falseState != null) falseSet.push({ form: 'effect', type: 'Flag', text: handleFlagStatement(flag, falseState, null, '=', true).text });
        }

        // 設定旗標內容
        if (trueSet.length > 0) branch.branches.push({ index: branch.branches.length + 1, text: '[*Custom.True*]', content: trueSet });
        if (falseSet.length > 0) branch.branches.push({ index: branch.branches.length + 1, text: '[*Custom.False*]', content: falseSet });

        triggerObj.content.push(branch);
      }

      // 回存結果
      trigger[id] = triggerObj;
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err.stack);
    }
  };

  // 並行處理主流程
  await Promise.all([mapWithConcurrency(freeFiles, processFree), mapWithConcurrency(missionFiles, processMission)]);
  mission['CM_Free']?.trigger?.sort();
  mission['main']?.trigger?.unshift('CT_M0000');
  trigger = sortKeys(trigger);
  mission = sortKeys(mission);

  writeLog('log', '"Mission" parsed successfully!');

  // 並行輸出結果
  await Promise.all([exportJson(trigger, 'trigger'), exportJson(mission, 'mission'), exportJson(nameDraft, 'missionName')]);
  CACHE.TRIGGER = trigger;
  CACHE.MISSION = mission;
  CACHE_FULFILL.MISSION = true;
  CACHE_FULFILL.TRIGGER = true;
}

