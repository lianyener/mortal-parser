import { CACHE, CACHE_FULFILL } from '../core/state.js';
import { getJsonList, getDataJson, getGameJson, isValidJson, removeUid, mapWithConcurrency, sortKeys, exportJson, updateNameDraftItem, writeLog } from '../core/io.js';
import { loadCache } from '../core/cacheLoader.js';
import { mergeRelation } from '../core/relation.js';
import { getCondition, handleStatement, getStatGroup } from '../core/expression.js';

// 解析地點隨機事件資料
export async function parsePosition() {
  // 常用變數及常數
  const infoMap = {
    Back_02: { index: 110, period: '001', position: 'BackMountain', action: 'before-pickwood' },
    Back_03: { index: 111, period: '001', position: 'BackMountain', action: 'before-training' },
    Back_Work_001: { index: 112, period: '001', position: 'BackMountain', action: 'pickwood' },
    Back_Free_001: { index: 113, period: '001', position: 'BackMountain', action: 'training' },
    Mall_Work_001: { index: 121, period: '001', position: 'Mall', action: 'incense' },
    Mall_Free_001: { index: 122, period: '001', position: 'Mall', action: 'meditate' },
    Study_Work_001: { index: 131, period: '001', position: 'Study', action: 'book' },
    Alchemy_Work_001: { index: 141, period: '001', position: 'Alchemy', action: 'alchemy' },
    Forge_01: { index: 150, period: '001', position: 'Forge', action: 'before-forge' },
    Forge_Work_001: { index: 151, period: '001', position: 'Forge', action: 'forge' },
    Center_Work_001: { index: 161, period: '001', position: 'Center', action: 'sweep' },
    Center_Free_001: { index: 162, period: '001', position: 'Center', action: 'practice' },
    Kitchen_Work_001: { index: 171, period: '001', position: 'Kitchen', action: 'cook' },
    GirlRoom_Free_001: { index: 181, period: '001', position: 'Room2', action: 'origami' },
    GirlRoom_Work_001: { index: 182, period: '001', position: 'Room2', action: 'voyeur' },
    Room_Work_001: { index: 191, period: '001', position: 'Room1', action: 'sleep' },
    Door_02: { index: 210, period: '001', position: 'Door', action: 'door' },
    Door_Work_001: { index: 211, period: '001', position: 'Door', action: 'transaction' },
    Door_Free_001: { index: 221, period: '001', position: 'Downtown', action: 'walk' },
    Door_Girl_05: { index: 225, period: '001', position: 'Door', action: 'girl6' },
    Fortress_02: { index: 230, period: '001', position: 'Fortress', action: 'fortress' },
    Fortress_Work_001: { index: 231, period: '001', position: 'Fortress', action: 'housekeeper' },
    Teashop_Work_001: { index: 241, period: '001', position: 'Teashop', action: 'teashop' },
    Pharmacy_Work_001: { index: 251, period: '001', position: 'Pharmacy', action: 'doctor' },
    Farm_Work_001: { index: 261, period: '001', position: 'Farm', action: 'farm' },
    Spa_Free_001: { index: 271, period: '001', position: 'Spa', action: 'spa' },
    Fish_01: { index: 301, period: '901', position: '', action: 'fish' },
    Walk_01: { index: 302, period: '901', position: '', action: 'walk2' },
    Casino_01: { index: 303, period: '901', position: '', action: 'casino2' },
    Section_01_00: { index: 310, period: '006', position: '', action: 'sleep2' },
    Section_01_06_01: { index: 321, period: '006', position: 'Section_01_06', action: 'walk' },
    Section_01_06_02: { index: 322, period: '006', position: 'Section_01_06', action: 'casino' },
    Section_01_06_02_01: { index: 323, period: '006', position: 'Section_01_06', action: 'robbed' },
    Section_01_01: { index: 331, period: '006', position: 'Section_01_01', action: 'immortal' },
    Section_01_02_Start: { index: 340, period: '006', position: 'Section_01_02', action: 'before-training' },
    Section_01_02: { index: 341, period: '006', position: 'Section_01_02', action: 'training2' },
    Section_01_03: { index: 351, period: '006', position: 'Section_01_03', action: 'forge2' },
    Craft_Work_001: { index: 352, period: '006', position: 'Section_01_03', action: 'craft1' },
    Section_01_04: { index: 361, period: '006', position: 'Section_01_04', action: 'write' },
    Chess_01: { index: 371, period: '006', position: 'Section_01_05', action: 'chess' },
    Chess_02: { index: 372, period: '006', position: 'Section_01_05', action: 'chess' },
    Chess_03: { index: 373, period: '006', position: 'Section_01_05', action: 'chess' },
    Section_01_07: { index: 381, period: '006', position: 'Run', action: 'run' },
    Section_01_07_01: { index: 382, period: '006', position: 'Run', action: 'rival' },
    Section_01_07_02: { index: 383, period: '006', position: 'Run', action: 'adventure' },
    Section_01_07_02_502: { index: 384, period: '006', position: 'Run', action: 'book' },
    Section_01_08_06: { index: 391, period: '006', position: 'Section_01_08', action: 'firebird1' },
    S2800_02_Break_01: { index: 399, period: '006', position: 'S2800_02', action: 'jail' },
    Section_02_00: { index: 410, period: '003', position: '', action: 'sleep3' },
    Section_02_01_01: { index: 421, period: '003', position: 'Section_02_01', action: 'training3' },
    Section_02_01_02: { index: 422, period: '003', position: 'Section_02_01', action: 'walk3' },
    Section_02_02_01: { index: 431, period: '003', position: 'Section_02_02', action: 'cultivate' },
    Section_02_02_02: { index: 432, period: '003', position: 'Section_02_02', action: 'out1' },
    Section_02_03_01: { index: 441, period: '003', position: 'Section_02_03', action: 'walk' },
    Section_02_03_02: { index: 442, period: '003', position: 'Section_02_03', action: 'forge3' },
    Section_02_03_03: { index: 443, period: '003', position: 'Section_02_03', action: 'doctor2' },
    Travel_001: { index: 501, period: '902', position: 'Map', action: 'travel' },
    Travel_002: { index: 501, period: '903', position: 'Map', action: 'travel' },
    Travel_S2901_02: { index: 521, period: '913', position: 'Map', action: 'travel' },
    Travel_S2901_05: { index: 522, period: '914', position: 'Map', action: 'travel' },
    Travel_302: { index: 601, period: '904', position: 'Map', action: 'travel' },
    Ch_3_6_1_01: { index: 602, period: '905', position: '', action: 'walk4' },
    S2321_04_03_02: { index: 603, period: '915', position: '', action: 'walk4' },
    S2321_04_03_03: { index: 604, period: '915', position: '', action: 'sleep4' },
    Travel_310: { index: 605, period: '906', position: 'Map', action: 'travel' },
    Ch_3_1_7_2_01: { index: 611, period: '907', position: '', action: 'night' },
    Travel_401: { index: 701, period: '908', position: 'Map', action: 'travel' },
    Travel_501: { index: 721, period: '916', position: 'Map', action: 'travel' },
    Travel_S2501_01: { index: 801, period: '909', position: 'Map', action: 'travel' },
    Travel_S2503_01: { index: 802, period: '016', position: '', action: 'training4' },
    Travel_601_01: { index: 811, period: '911', position: 'Map', action: 'travel2' },
    Travel_601_02: { index: 812, period: '911', position: 'Map', action: 'travel3' },
    Ch_6_4_3_2_01: { index: 821, period: '912', position: '', action: 'music' }
  };
  const classMap = { 正常: 0, 失敗: 1, 大失敗: 2, 成功: 3, 大成功: 4, 特殊: 5, 其他: 9 };

  // 讀取檔案清單、前置Cache
  const [files, custom, nameDraft] = await Promise.all([getJsonList('PositionResultData'), getDataJson('positionCustom'), getDataJson('scriptName'), loadCache(['GROUP', 'FLAG'])]);

  // 初始化
  let result = {};

  // 檢查檔案數量
  if (files.length !== Object.keys(infoMap).length) {
    writeLog('warn', '"PositionResultData" amount not matched.');
  }

  // 主流程
  const process = async (file) => {
    try {
      // 讀取資料
      const data = await getGameJson(file, 'PositionResultData');
      if (!isValidJson(data, file)) return;

      // 記錄資料
      const key = removeUid(file);
      const info = infoMap[key] ?? { index: 999, period: '', position: '', action: '' };
      const prefix = data._scriptPrefix;
      result[key] = {
        period: `[*MapPosition.Name.${info.period}*]`,
        position: info.position ? `[*Position.Name.${info.position}*]` : '',
        action: info.action ? `[*Position.title.${info.action}*]` : '',
        prefix: data._scriptPrefix,
        event: {},
        rel: { pre: {}, to: {} },
        orderKey: info.index
      };

      for (const item of data._list ?? []) {
        // 讀取對應劇本資料
        const eventData = await getGameJson(item._name, 'PositionEventData');
        if (!isValidJson(eventData, item._name)) continue;
        const mapName = eventData._config?._name;
        const mapData = mapName ? await getGameJson(mapName, 'StoryMappingItem') : null;
        if (!isValidJson(mapData, mapName ?? item._name)) continue;

        // 記錄對應劇本資訊
        const id = mapData.Value;
        const script = `${prefix}_${id}`;
        const keys = mapData.Key.split('_');
        const event = {
          name: mapData.Key,
          class: classMap[keys[0]] ?? 0,
          seq: keys[1] ?? '000',
          condition: [],
          rate: [`[#${eventData._defaultRate}#]`],
          script,
          remark: [],
          eventFlow: custom?.[key]?.event?.[id]?.eventFlow ?? undefined,
          stopFlow: custom?.[key]?.event?.[id]?.stopFlow ?? [],
          flowOrder: custom?.[key]?.event?.[id]?.flowOrder ?? undefined
        };
        mergeRelation(result[key].rel.to, { Script: [script] });
        updateNameDraftItem(nameDraft, script, (eventData._devNote ?? '').trim());

        // 記錄觸發條件
        if (eventData._toggleCondition) {
          for (const subItem of eventData._activeCondition?._items ?? []) {
            const var1 = await getStatGroup(subItem._value1._name);
            const var2 = await getStatGroup(subItem._value2._name);
            const statement = handleStatement(var1, subItem._compareOp, var2, script);
            event.condition.push(statement.text);
            mergeRelation(result[key].rel.pre, statement.rel);
          }
        }

        // 記錄權重
        for (const subItem of eventData._eventRateItem ?? []) {
          const rules = [];
          for (const infraItem of subItem._condition?._items ?? []) {
            const var1 = await getStatGroup(infraItem._value1._name);
            const var2 = await getStatGroup(infraItem._value2._name);
            const statement = handleStatement(var1, infraItem._compareOp, var2, script);
            rules.push(statement.text);
            mergeRelation(result[key].rel.pre, statement.rel);
          }
          event.rate.push(`${rules.join('[*Custom.And*]')}[#${subItem._rate >= 0 ? '+' : ''}${subItem._rate ?? '?'}#]`);
        }

        // 清單重複處理
        if (result[key].event[id]) {
          writeLog('warn', `"${key}"-"${id}" duplicated.`);
          event.remark.push('※[*Position.Remark.Common.0*]');
        }

        // 回存結果
        result[key].event[id] = event;
      }
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err.stack);
    }
  };

  // 並行處理主流程
  await mapWithConcurrency(files, process);
  result = sortKeys(result);
  writeLog('log', '"Position" parsed successfully!');

  // 並行輸出結果
  await Promise.all([exportJson(result, 'position'), exportJson(nameDraft, 'scriptName')]);
  CACHE.POSITION = result;
  CACHE_FULFILL.POSITION = true;
}
