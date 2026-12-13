import { CACHE, CACHE_FULFILL } from '../core/state.js';
import { getJsonList, getDataJson, getGameJson, isValidJson, removeUid, mapWithConcurrency, sortKeys, exportJson, writeLog } from '../core/io.js';

// 解析旗標資料
export async function parseFlag() {
  // 讀取資料
  const [custom, files] = await Promise.all([getDataJson('flagCustom'), getJsonList('FlagData')]);
  if (files.length === 0) return;

  // 初始化
  let result = {};
  const regexNewLine = /[\r\n]+/g;
  const createEmptyFlagItem = () => ({ script: [], name: '', value: { 0: '[*Custom.False*]', 1: '[*Custom.True*]' }, desc: '' });

  // 主要處理流程
  const process = async (file) => {
    try {
      // 讀取資料
      const data = await getGameJson(file, 'FlagData');
      if (!isValidJson(data, file)) return;

      // 記錄資料
      const id = removeUid(file);
      const note = (data._devNote || '').trim();
      result[id] = { data: [], init: data._default };
      custom[id] = { ori: note.split(regexNewLine)[0] || id, ref: note.replace(regexNewLine, '｜'), data: custom?.[id]?.data ?? [createEmptyFlagItem()] };

      // 嘗試載入客製化資料
      (custom?.[id]?.data ?? []).forEach((flagItem, index) => {
        const valueName = {};
        for (const key in flagItem.value ?? {}) {
          valueName[key] = `[*Flag.${id}.${index}.${key}*]`;
        }
        const item = { script: flagItem.script, value: valueName, type: flagItem.type };
        if (flagItem.effect?.length) item.effect = flagItem.effect;
        result[id].data.push(item);
      });

      // 無客製化則使用基本資料
      if (result[id].data.length === 0) {
        result[id].data.push({ script: [], value: { 0: `[*Flag.${id}.0.0*]`, 1: `[*Flag.${id}.0.1*]` } });
      }
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err);
    }
  };

  // 並行處理所有檔案
  await mapWithConcurrency(files, process);
  result = sortKeys(result);
  writeLog('log', '"FlagData" parsed successfully!');

  // 並行輸出結果
  await Promise.all([exportJson(result, 'flag'), exportJson(custom, 'flagCustom')]);
  CACHE.FLAG = result;
  CACHE_FULFILL.FLAG = true;
}

