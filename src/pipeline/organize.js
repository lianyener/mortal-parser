import { writeFile } from 'fs/promises';
import path from 'path';
import { DATA_PATH, CACHE } from '../core/state.js';
import { getDataJson, createFolder, mapWithConcurrency, writeLog } from '../core/io.js';
import { loadCache } from '../core/cacheLoader.js';
import { mergeRelation } from '../core/relation.js';

// 整理最終資料，建立反向關聯並輸出
export async function organizeOutputData() {
  // 載入Cache
  const [free] = await Promise.all([
    getDataJson('scriptFree'),
    loadCache([
      'MISC',
      'SPECIAL',
      'EFFECT',
      'TALENT',
      'COMBATCHARACTER',
      'FLAG',
      'TERM',
      'BOOK',
      'EQUIP',
      'GROUP',
      'MISSION',
      'TRIGGER',
      'POSITION',
      'CONDITION',
      'SWITCH',
      'DICE',
      'COMBAT',
      'BATTLE',
      'SCRIPT'
    ])
  ]);

  // 初始化
  const regexTerm = /\[\*[\s\S]+?\*\]/g;
  const reverseType = { post: 'pre', pre: 'post', intra: 'inter', inter: 'intra', from: 'to', to: 'from' };

  // Helper: 類別名稱格式化
  const catNameMap = { COMBATCHARACTER: 'CombatCharacter', GROUPSTAT: 'GroupStat' };
  const capitalize = (str) => catNameMap[str] ?? `${str.charAt(0).toUpperCase()}${str.slice(1).toLowerCase()}`;

  // Helper: 加入反向關聯
  const addBackRelation = (sourceCat, sourceId, targetCat, targetId, type) => {
    targetCat = targetCat.toUpperCase();
    sourceCat = capitalize(sourceCat);
    const target = CACHE[targetCat]?.[targetId] ?? CACHE[targetCat]?.[targetId.toLowerCase()];
    if (target) {
      target.rel ??= {};
      target.rel[type] ??= {};
      mergeRelation(target.rel[type], { [sourceCat]: [sourceId] });

      // 一併更新完整版
      targetCat = `${targetCat}_FULL`;
      const targetFull = CACHE?.[targetCat]?.[targetId];
      if (targetFull) {
        targetFull.rel ??= {};
        targetFull.rel[type] ??= {};
        mergeRelation(targetFull.rel[type], { [sourceCat]: [sourceId] });
      }
    } else writeLog('warn', `${sourceCat} - ${sourceId} - ${targetCat} - ${targetId} not found.`);
  };

  // 遍歷各類資料
  const sourceCats = ['TALENT', 'EFFECT', 'BOOK', 'EQUIP', 'COMBATCHARACTER', 'MISSION', 'TRIGGER', 'POSITION', 'BATTLE', 'COMBAT', 'SCRIPT'];
  for (const sourceCat of sourceCats) {
    for (const [sourceId, data] of Object.entries(CACHE[sourceCat])) {
      // 遍歷各類關聯
      for (const type of ['pre', 'intra', 'post', 'inter', 'from', 'to']) {
        for (const [targetCat, targetIds] of Object.entries(data?.rel?.[type] ?? {})) {
          for (const targetId of targetIds) {
            // 跳過自由行動類
            if (free[targetId] && type === 'to') continue;

            // 加入反向關聯
            addBackRelation(sourceCat, sourceId, targetCat, targetId, reverseType[type]);
          }
        }
      }
    }
  }

  // 自訂排序 (無字 < 字母 < 數字)，預建 Collator 並快取拆解結果
  const termWeight = { start: 1, option: 2, break: 3, work: 4, exit: 5 };
  const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const regexDigits = /^\d+$/;
  const sortTokenCache = new Map();
  const getSortTokens = (str) => {
    let tokens = sortTokenCache.get(str);
    if (!tokens) {
      tokens = str
        .replace('_f_', '_01_00_')
        .split('_')
        .map((part) => {
          const isNum = regexDigits.test(part);
          return { part, isNum, weight: isNum ? 0 : (termWeight[part] ?? 99) };
        });
      sortTokenCache.set(str, tokens);
    }
    return tokens;
  };
  const customSort = (a, b) => {
    const partsA = getSortTokens(a);
    const partsB = getSortTokens(b);
    const len = Math.min(partsA.length, partsB.length);

    for (let i = 0; i < len; i++) {
      const tA = partsA[i];
      const tB = partsB[i];

      if (tA.part !== tB.part) {
        // 字母優先於數字
        if (tA.isNum !== tB.isNum) return tA.isNum ? 1 : -1;

        // 同為字母或字串，優先檢查特定關鍵字權重
        if (!tA.isNum && tA.weight !== tB.weight) {
          return tA.weight - tB.weight;
        }

        // 自然排序
        return naturalCollator.compare(tA.part, tB.part);
      }
    }
    // 長度短的排前面
    return partsA.length - partsB.length;
  };

  // Helper: 轉換時間物件為比較用數值 (如 2年11月2旬 -> 21102)
  const toTimestamp = (y, m, s) => {
    const year = parseInt(y, 10);
    const month = parseInt(m, 10);
    const stage = parseInt(s, 10);
    if (isNaN(year) || isNaN(month) || isNaN(stage)) return null;
    return year * 10000 + month * 100 + stage;
  };

  // Helper: 檢查腳本時間與 Trigger 觸發時間是否有交集
  const checkTimeOverlap = (triggerMin, triggerMax, timeCheck) => {
    if (!timeCheck || timeCheck.length === 0) return true;

    // Trigger 時間區間
    const trigMin = toTimestamp(triggerMin?.year, triggerMin?.month, triggerMin?.stage) ?? 0;
    const trigMax = toTimestamp(triggerMax?.year, triggerMax?.month, triggerMax?.stage) ?? Infinity;

    // Script 條件解析為區間
    let scriptMin = 0;
    let scriptMax = Infinity;
    const notEquals = [];

    for (const c of timeCheck) {
      const t = toTimestamp(c.year, c.month, c.stage);
      if (!t) continue;

      switch (c.logic) {
        case 'GreaterEqual':
          scriptMin = Math.max(scriptMin, t);
          break;
        case 'Greater':
          scriptMin = Math.max(scriptMin, t + 1);
          break;
        case 'LessEqual':
          scriptMax = Math.min(scriptMax, t);
          break;
        case 'Less':
          scriptMax = Math.min(scriptMax, t - 1);
          break;
        case 'Equal':
          scriptMin = Math.max(scriptMin, t);
          scriptMax = Math.min(scriptMax, t);
          break;
        case 'NotEqual':
          notEquals.push(t);
          break;
      }
    }

    if (scriptMin > scriptMax) return false;

    // 計算兩個時間區間是否有交集
    const overlapMin = Math.max(trigMin, scriptMin);
    const overlapMax = Math.min(trigMax, scriptMax);

    if (overlapMin > overlapMax) return false;

    // 排除特殊狀況：若交集剛好只有一個確切時間點，且該時間被 NotEqual 排除，則無交集
    if (overlapMin === overlapMax && notEquals.includes(overlapMin)) {
      return false;
    }

    return true;
  };

  // 劇本來源深度追溯
  const traceOrigin = (scriptId, origins, relVisited, flowVisited, scriptSet, subEventMap, canCollectFlow = true) => {
    const nodeData = CACHE.SCRIPT?.[scriptId];
    if (!nodeData) return;

    // 跳過自由行動類
    if (scriptId in free && origins?.type !== 'Free') return;

    // 跳過無時間交集的劇本
    if (nodeData.timeCheck && !checkTimeOverlap(origins.minTime, origins.maxTime, nodeData.timeCheck)) return;

    // DAG 訪問剪枝判斷
    const alreadyRel = relVisited.has(scriptId);
    const alreadyFlow = flowVisited.has(scriptId);

    if (!canCollectFlow && alreadyRel) return;
    if (canCollectFlow && alreadyFlow) return;

    // 建立反向關聯
    if (!alreadyRel) {
      relVisited.add(scriptId);
      if (origins.triggerId) addBackRelation('TRIGGER', origins.triggerId, 'Script', scriptId, 'from');
      if (origins.missionId) addBackRelation('MISSION', origins.missionId, 'Script', scriptId, 'from');
      if (origins.positionId) addBackRelation('POSITION', origins.positionId, 'Script', scriptId, 'from');
    }

    // 判斷終止節點與 Flow 收集
    const isTerminated = origins.stopFlow?.has(scriptId);
    const nextCanCollect = canCollectFlow && !isTerminated;

    if (canCollectFlow) {
      flowVisited.add(scriptId);
      if (!isTerminated) {
        scriptSet.add(scriptId);

        // 由當前 Script 收集其直接觸發的 Combat 與 Battle，並建立單向反向關聯
        const toCombats = nodeData.rel?.to?.Combat ?? [];
        for (const combatId of toCombats) {
          if (!origins.stopFlow?.has(combatId)) {
            subEventMap.set(combatId, { id: combatId, type: 'Combat' });
          }
          if (origins.triggerId) addBackRelation('TRIGGER', origins.triggerId, 'Combat', combatId, 'from');
          if (origins.missionId) addBackRelation('MISSION', origins.missionId, 'Combat', combatId, 'from');
          if (origins.positionId) addBackRelation('POSITION', origins.positionId, 'Combat', combatId, 'from');
        }

        const toBattles = nodeData.rel?.to?.Battle ?? [];
        for (const battleId of toBattles) {
          if (!origins.stopFlow?.has(battleId)) {
            subEventMap.set(battleId, { id: battleId, type: 'Battle' });
          }
          if (origins.triggerId) addBackRelation('TRIGGER', origins.triggerId, 'Battle', battleId, 'from');
          if (origins.missionId) addBackRelation('MISSION', origins.missionId, 'Battle', battleId, 'from');
          if (origins.positionId) addBackRelation('POSITION', origins.positionId, 'Battle', battleId, 'from');
        }
      }
    }

    // 遞迴後續 Script
    const toScripts = nodeData.rel?.to?.Script ?? [];
    for (const nextScript of toScripts) {
      traceOrigin(nextScript, origins, relVisited, flowVisited, scriptSet, subEventMap, nextCanCollect);
    }
  };

  const regexScriptPrefix = /\w+?(?=_(?:start|option|break|work|exit)|$)/;
  const regexScriptSubPrefix = /\w+?(?=_|$)/;

  // Helper: 建立事件流
  const buildEventFlow = (initScript, scriptSet, subEventMap, flowOrder = {}) => {
    if (!initScript) return [];

    const initScriptPrefix = initScript.match(regexScriptPrefix)?.[0] ?? initScript;
    const initScriptSubPrefix = initScript.match(regexScriptSubPrefix)?.[0] ?? initScript;

    // 全域分流
    const nearestScripts = [];
    const nearScripts = [];
    const otherScripts = [];
    for (const s of scriptSet) {
      if (s === initScript) continue;
      if (s in flowOrder) continue;

      if (initScriptPrefix && s.startsWith(initScriptPrefix)) nearestScripts.push(s);
      else if (initScriptSubPrefix && s.startsWith(initScriptSubPrefix)) nearScripts.push(s);
      else otherScripts.push(s);
    }

    // 基礎 Script 骨幹排序
    const sortedScripts = [initScript, ...nearestScripts.sort(customSort), ...nearScripts.sort(customSort), ...otherScripts.sort(customSort)].filter(Boolean);

    // 循序檢查並插入自訂 flowOrder 腳本
    for (const [scriptId, rule] of Object.entries(flowOrder)) {
      if (!scriptSet.has(scriptId)) continue;

      const anchor = rule.after ?? rule.before;
      const isAfter = 'after' in rule;

      // 防呆：先移除避免重複存在
      const existIdx = sortedScripts.indexOf(scriptId);
      if (existIdx !== -1) sortedScripts.splice(existIdx, 1);

      const anchorIdx = sortedScripts.indexOf(anchor);
      if (anchorIdx !== -1) {
        sortedScripts.splice(isAfter ? anchorIdx + 1 : anchorIdx, 0, scriptId);
      } else {
        // 找不到錨點時安全追加至末尾
        sortedScripts.push(scriptId);
      }
    }

    // 生成純 Script 的事件流基礎陣列 (過濾 skip 腳本)
    const eventFlow = [];
    for (const s of sortedScripts) {
      const nodeData = CACHE.SCRIPT[s];
      if (!nodeData || !nodeData.skip) {
        eventFlow.push({ id: s, type: 'Script' });
      }
    }

    // 將 Combat / Battle 插入至接續 Script 前面
    const subEvents = Array.from(subEventMap.values()).sort((a, b) => customSort(a.id, b.id));
    for (const ev of subEvents) {
      const cat = ev.type.toUpperCase();
      const node = CACHE[cat]?.[ev.id];

      // 優先從自身 rel.to 尋找屬於當前事件流的接續腳本
      const nextScripts = node?.rel?.to?.Script ?? [];
      let targetScript = nextScripts.find((s) => scriptSet.has(s));

      // 若自身未記錄，退回從觸發的前置腳本 rel.to 尋找
      const fromScriptId = node?.rel?.from?.Script?.[0];
      if (!targetScript && fromScriptId) {
        const fromNextScripts = CACHE.SCRIPT[fromScriptId]?.rel?.to?.Script ?? [];
        targetScript = fromNextScripts.find((s) => scriptSet.has(s));
      }

      const targetIdx = targetScript ? eventFlow.findIndex((item) => item.id === targetScript && item.type === 'Script') : -1;

      if (targetIdx !== -1) {
        // 插在接續 Script 前面
        eventFlow.splice(targetIdx, 0, ev);
      } else {
        // 安全插在觸發該戰鬥的前置腳本後面
        const fromIdx = fromScriptId ? eventFlow.findIndex((item) => item.id === fromScriptId && item.type === 'Script') : -1;
        if (fromIdx !== -1) {
          eventFlow.splice(fromIdx + 1, 0, ev);
        } else {
          eventFlow.push(ev);
        }
      }
    }

    return eventFlow;
  };

  // 遍歷任務觸發呼叫來源深度追溯，並建立 eventFlow
  for (const [triggerId, triggerData] of Object.entries(CACHE.TRIGGER ?? {})) {
    const initScript = triggerData?.script ?? null;
    const origins = {
      triggerId: triggerId,
      missionId: triggerData.mission,
      minTime: triggerData.minTime,
      maxTime: triggerData.maxTime,
      type: triggerData.type,
      stopFlow: new Set(triggerData.stopFlow ?? [])
    };

    const scriptSet = new Set();
    const subEventMap = new Map();
    const relVisited = new Set();
    const flowVisited = new Set();

    if (initScript) traceOrigin(initScript, origins, relVisited, flowVisited, scriptSet, subEventMap, true);
    const eventFlow = triggerData?.eventFlow ?? buildEventFlow(initScript, scriptSet, subEventMap, triggerData?.flowOrder ?? {});
    if (eventFlow.length > 0) triggerData.eventFlow = eventFlow;
  }

  // 遍歷隨機地點事件呼叫來源深度追溯，並建立 eventFlow
  for (const [positionId, positionData] of Object.entries(CACHE.POSITION ?? {})) {
    for (const [eventId, eventData] of Object.entries(positionData.event ?? {})) {
      const initScript = eventData.script ?? null;
      const origins = { positionId: positionId, stopFlow: new Set(eventData?.stopFlow ?? []) };

      const scriptSet = new Set();
      const subEventMap = new Map();
      const relVisited = new Set();
      const flowVisited = new Set();

      if (initScript) traceOrigin(initScript, origins, relVisited, flowVisited, scriptSet, subEventMap, true);

      const eventFlow = eventData?.eventFlow ?? buildEventFlow(initScript, scriptSet, subEventMap, eventData?.flowOrder ?? {});
      if (eventFlow.length > 0) eventData.eventFlow = eventFlow;
    }
  }

  // 製作搜尋/索引
  const searchCats = ['SCRIPT', 'TRIGGER', 'POSITION', 'COMBAT', 'BATTLE'];
  for (const cat of searchCats) {
    for (const [sourceId, data] of Object.entries(CACHE[cat])) {
      const keywords = new Set();

      // 擷取內容關鍵字
      const contents = ['content', 'friend', 'enemy', 'neutral', 'condition'];
      for (const content of contents) {
        if (data[content]) {
          const contentStr = JSON.stringify(data[content]);
          const contentTerms = contentStr.match(regexTerm);
          for (const term of contentTerms ?? []) keywords.add(term);
        }
      }

      // 擷取事件關鍵字
      if (data.mission) {
        keywords.add(`[*Mission.Name.${data.mission}*]`);
      }
      if (data.script) {
        keywords.add(`[*Script.Name.${data.script}*]`);
      }
      if (data.event) {
        for (const eventData of Object.values(data.event) ?? []) {
          keywords.add(eventData.script);
          keywords.add(`[*Script.Name.${eventData.script}*]`);
        }

        const contentStr = JSON.stringify(data.event);
        const contentTerms = contentStr.match(regexTerm);
        for (const term of contentTerms ?? []) keywords.add(term);
      }

      // 擷取登場角色關鍵字
      for (const characterId of data?.rel?.intra?.Character ?? []) {
        keywords.add(`[*Label.Character,${characterId}*]`);
      }

      // 回存檢索用字串
      const searchText = Array.from(keywords).join(',');
      if (cat === 'SCRIPT') {
        CACHE.SCRIPT_INDEX[sourceId] = { searchText };
        if (free[sourceId]) CACHE.SCRIPT_FREE[sourceId] = { searchText };
      } else CACHE[cat][sourceId].searchText = searchText;
    }
  }

  // 更新json檔案
  const exportCats = [
    'MISC',
    'SPECIAL',
    'EFFECT',
    'TALENT',
    'COMBATCHARACTER',
    'FLAG',
    'CHARACTER',
    'END',
    'ACHIEVEMENT',
    'DEAD',
    'BOOK',
    'EQUIP',
    'GROUPSTAT',
    'TIME',
    'MISSION',
    'TRIGGER',
    'POSITION',
    'COMBAT',
    'BATTLE',
    'SCRIPT'
  ];
  const writeTasks = [];
  const folderSet = new Set();
  for (const category of exportCats) {
    const catName = category.toLowerCase();
    const normalData = CACHE[category] ?? {};
    const categoryFull = `${category}_FULL`;
    const fullData = CACHE[categoryFull] ?? normalData;
    const normalDir = `public/data/${catName}`;
    const fullDir = `public/full/data/${catName}`;
    folderSet.add(normalDir);
    folderSet.add(fullDir);

    if (fullData === normalData) {
      // 一般版與完整版相同時僅序列化一次，寫入兩處目錄
      writeTasks.push({ data: normalData, fileName: 'all', dirs: [normalDir, fullDir] });
      for (const [itemId, itemData] of Object.entries(normalData)) {
        writeTasks.push({ data: itemData, fileName: itemId, dirs: [normalDir, fullDir] });
      }
    } else {
      // 輸出一般版 (public/data/{catName}/)
      writeTasks.push({ data: normalData, fileName: 'all', dirs: [normalDir] });
      for (const [itemId, itemData] of Object.entries(normalData)) {
        writeTasks.push({ data: itemData, fileName: itemId, dirs: [normalDir] });
      }

      // 輸出完整版 (public/full/data/{catName}/)
      writeTasks.push({ data: fullData, fileName: 'all', dirs: [fullDir] });
      for (const [itemId, itemData] of Object.entries(fullData)) {
        writeTasks.push({ data: itemData, fileName: itemId, dirs: [fullDir] });
      }
    }

    // 劇本索引額外處理 (一般版與完整版一併產出)
    if (category === 'SCRIPT') {
      writeTasks.push({ data: CACHE.SCRIPT_INDEX, fileName: 'index', dirs: [normalDir, fullDir] });
      writeTasks.push({ data: CACHE.SCRIPT_FREE, fileName: 'index_free', dirs: [normalDir, fullDir] });
    }
  }

  // 預先建立所有目標目錄，再以受控並發寫出檔案
  await Promise.all([...folderSet].map((dir) => createFolder(dir)));
  await mapWithConcurrency(writeTasks, async ({ data, fileName, dirs }) => {
    const content = JSON.stringify(data);
    for (const dir of dirs) {
      const filePath = path.join(DATA_PATH, dir, `${fileName}.json`);
      try {
        await writeFile(filePath, content);
      } catch (err) {
        writeLog('error', `"${fileName}" exported failed.`, err.message);
      }
    }
  });
  writeLog('log', '"Data" organized successfully!');
}
