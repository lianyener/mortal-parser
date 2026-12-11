import { CACHE, CACHE_FULFILL } from '../core/state.js';
import { getJsonList, getDataJson, removeUid, mapWithConcurrency, sortKeys, exportJson, writeLog } from '../core/io.js';
import { loadCache } from '../core/cacheLoader.js';
import { getStatGroup } from '../core/expression.js';

// 解析屬性值變數群組
export async function parseStatGroup() {
  // 確認前置Cache
  const [custom] = await Promise.all([getDataJson('groupCustom'), loadCache(['FLAG'])]);

  // 初始化參數
  const files = await getJsonList('StatGroupVariable');
  let result = {};
  let group = {};

  // 解析檔案流程
  const process = async (file) => {
    try {
      const id = removeUid(file);

      // 使用客製化資料
      if (custom[id]) {
        result[id] = { type: custom[id].type, rel: custom[id].rel, name: custom[id].name };

        // 檢查是否設定別名
        if (custom[id].id) {
          result[id].name = `[*Label.GroupStat,${custom[id].id},${custom[id].type}*]`;
          group[custom[id].id] = { content: custom[id].name };
        }
      }
      // 取得解析資料
      else {
        result[id] = await getStatGroup(file);

        // 群組額外回存客製化底稿
        if (result[id].type === 'Group') custom[id] = result[id];
      }
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err.stack);
    }
  };

  // 並行執行解析
  await mapWithConcurrency(files, process);
  result = sortKeys(result);
  group = sortKeys(group);
  writeLog('log', '"StatGroupVariable" parsed successfully!');

  // 並行輸出結果
  await Promise.all([exportJson(result, 'group'), exportJson(group, 'groupStat'), exportJson(custom, 'groupCustom'), exportJson(CACHE.TIME, 'time')]);
  CACHE.GROUP = result;
  CACHE.GROUPSTAT = group;
  CACHE_FULFILL.GROUP = true;
}

