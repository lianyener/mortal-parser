import { CACHE, CACHE_FULFILL } from '../core/state.js';
import { getJsonList, getGameJson, isValidJson, removeUid, mapWithConcurrency, sortKeys, exportJson, writeLog } from '../core/io.js';
import { loadCache } from '../core/cacheLoader.js';
import { mergeRelation } from '../core/relation.js';
import { getCondition, getStatGroup, handleStatement, convertLogic, getStat } from '../core/expression.js';

// 解析條件資料
export async function parseCondition() {
  // 讀取檔案清單、前置Cache
  const [files] = await Promise.all([getJsonList('ConditionResultData'), loadCache(['GROUP', 'FLAG'])]);

  // 初始化
  let result = {};

  // 主流程
  const process = async (file) => {
    try {
      // 讀取資料
      const data = await getGameJson(file, 'ConditionResultData');
      if (!isValidJson(data, file)) return;

      // 記錄資訊
      const id = removeUid(file);
      const condition = await getCondition(data, id);
      result[id] = { name: condition.name, rel: { pre: condition.rel } };
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err.stack);
    }
  };

  // 並行處理主流程
  await mapWithConcurrency(files, process);
  result = sortKeys(result);
  writeLog('log', '"Condition" parsed successfully!');

  // 輸出結果
  await exportJson(result, 'condition');
  CACHE.CONDITION = result;
  CACHE_FULFILL.CONDITION = true;
}

// 解析分歧資料
export async function parseSwitch() {
  // 讀取檔案清單、前置Cache
  const [files] = await Promise.all([getJsonList('SwitchResultData'), loadCache(['GROUP', 'FLAG'])]);

  // 初始化參數
  const regexNumber = /^\d+$/;
  let result = {};

  // 主流程
  const process = async (file) => {
    try {
      // 讀取資料
      const data = await getGameJson(file, 'SwitchResultData');
      if (!isValidJson(data, file)) return;

      // 記錄資訊
      const id = removeUid(file);
      const switchObj = { check: '', switch: [], rel: { pre: {} } };

      // 以檢定次數分歧
      if (data._useCount) {
        switchObj.check = '[*Custom.CheckTimes*]';
        for (const item of data._countItems ?? []) {
          switchObj.switch.push(`=${item._value}`);
        }
      }
      // 一般分歧條件
      else {
        const rules = [];

        // 解析分歧條件
        for (const item of data._items ?? []) {
          const rule = [];
          for (const subItem of item._items ?? []) {
            const var1 = await getStatGroup(subItem._value1._name);
            const var2 = await getStatGroup(subItem._value2._name);
            const statement = handleStatement(var1, subItem._compareOp, var2);
            rule.push(statement);
            mergeRelation(switchObj.rel.pre, statement.rel);
          }
          rules.push({ rule, op: convertLogic(item._logicOp) });
        }

        // 調整表示格式
        if (rules.length === 0) switchObj.check = `[*Custom.InvalidCheck,${id}*]`;
        else {
          const firstRule = rules[0].rule[0];

          // 處理機率表示
          if (rules.length === 1 && rules[0].rule.length === 1 && firstRule.left === '[*Custom.Probability*]') {
            const probability = Number(firstRule.right.slice(0, -1));
            switchObj.check = '[%[*Custom.Probability*]%]';
            switchObj.switch = [`${probability}%`, `${100 - probability}%`];
          }
          // 如果式子左邊全部相同則簡化表示
          else if (firstRule && rules.every((g) => g.rule.every((r) => r.left === firstRule.left))) {
            switchObj.check = `[%${firstRule.left}%]`;
            switchObj.switch = rules.map((g) => g.rule.map((r) => `${r.symbol === '=' && !regexNumber.test(r.right) ? '' : r.symbol}${r.right}`).join(g.op));
          }
          // 單一複雜條件
          else if (rules.length === 1) {
            switchObj.check = rules[0].rule.map((r) => r.text).join(rules[0].op);
          }
          // 完整表示所有條件式
          else {
            switchObj.check = '[*Custom.MultiCheck*]';
            switchObj.switch = rules.map((g) => g.rule.map((r) => r.text).join(g.op));
          }
        }
      }

      // 回存結果
      result[id] = switchObj;
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err.stack);
    }
  };

  // 並行處理主流程
  await mapWithConcurrency(files, process);
  result = sortKeys(result);
  writeLog('log', '"Switch" parsed successfully!');

  // 輸出結果
  await exportJson(result, 'switch');
  CACHE.SWITCH = result;
  CACHE_FULFILL.SWITCH = true;
}

// 解析隨機分歧資料
export async function parseDice() {
  // 讀取檔案清單、前置Cache
  const [files] = await Promise.all([getJsonList('DiceResultData'), loadCache(['GROUP', 'FLAG'])]);

  // 初始化
  let result = {};

  // 主流程
  const process = async (file) => {
    try {
      // 讀取資料
      const data = await getGameJson(file, 'DiceResultData');
      if (!isValidJson(data, file)) return;

      // 記錄資訊
      const id = removeUid(file);
      result[id] = { bonus: [], rel: { pre: {} } };

      // 紀錄屬性加成
      for (const item of data._propertyItems ?? []) {
        const stat = await getStat(item);
        const rate = item._rate === 1.0 || item._rate == null ? '' : `×${item._rate}`;
        const op = item._negative ? '-' : '+';
        result[id].bonus.push(`[%${op}${stat.name}${rate}%]`);
        mergeRelation(result[id].rel.pre, stat.rel);
      }

      // 隨機門檻暫不紀錄
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err.stack);
    }
  };

  // 並行處理主流程
  await mapWithConcurrency(files, process);
  result = sortKeys(result);
  writeLog('log', '"Dice" parsed successfully!');

  // 輸出結果
  await exportJson(result, 'dice');
  CACHE.DICE = result;
  CACHE_FULFILL.DICE = true;
}

