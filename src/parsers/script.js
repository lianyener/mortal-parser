import { readdir, readFile } from 'fs/promises';
import path from 'path';
import luaparse from 'luaparse';
import { GAME_PATH, CACHE, CACHE_FULFILL, REF_MAP, STAT_MAP, LOVER_MAP } from '../core/state.js';
import { getDataJson, removeExt, mapWithConcurrency, sortKeys, exportJson, updateNameDraftItem, writeLog } from '../core/io.js';
import { loadCache } from '../core/cacheLoader.js';
import { mergeRelation, mergeCharacterRelation } from '../core/relation.js';
import { handleFlagStatement, handleStatement, convertLogic, toKebab } from '../core/expression.js';
import { buildLogicView } from '../core/logicView.js';

// 解析劇本資料 (Lua)
export async function parseScript() {
  // Helper: 讀取Lua清單
  async function getLuaList(dir) {
    try {
      // 遊戲lua檔案無附檔名，不做filter
      const luas = await readdir(dir);

      if (luas.length === 0) {
        writeLog('warn', `No lua files found with the lua script folder.`);
        return [];
      }
      return luas;
    } catch (err) {
      writeLog('error', `Reading files from lua script folder failed.`, err.message);
      return [];
    }
  }

  // 讀取檔案清單、前置Cache
  const folder = path.join(GAME_PATH, 'TextAsset', 'story', 'chinesetraditional');
  const [files, custom, free, nameDraft, fullCustom] = await Promise.all([
    getLuaList(folder),
    getDataJson('scriptCustom'),
    getDataJson('scriptFree'),
    getDataJson('scriptName'),
    getDataJson('scriptFullCustom'),
    loadCache(['GROUP', 'SKILL', 'FLAG', 'TERM', 'SWITCH', 'CONDITION', 'DICE', 'COMBAT', 'BATTLE'])
  ]);

  // 常數
  const regexScriptLabel = /^\[\*Label\.Script,(.*?)\*\]$/;
  const regexQuote = /^"(.+)"$/;
  const regexDice = /^"(\w+)\|([=><]+)?(\d+)"$/;
  const regexGE = /^>=$/;
  const regexLE = /^<=$/;
  const regexFlagCheck = /^\[%\[\*Label\.Flag,(\w+)\.(\d+)\*\]%\]$/;
  const regexFlagValue = /^\[\*Flag\.(\w+)\.(\d+)\.(-?\d+)\*\]$/;
  const regexXFull = /\[%\[\*Flag\.(\w+)\.X\*\]([<>=≤≥≠])\[\*Flag\.\w+\.X\.(-?\d+)\*\]%\]/g;
  const regexXName = /\[\*Flag\.(\w+)\.X\*\]/g;
  const regexXValue = /\[\*Flag\.(\w+)\.X\.(-?\d+)\*\]/g;
  const regexTempScript = /^\[\*Custom\.(TravelScript|TempScript)\*\]/;
  const positionList = ['Alchemy', 'Center', 'Back', 'Mall', 'Study', 'Forge', 'Kitchen', 'GirlRoom', 'Room', 'Door', 'Downtown', 'Fortress', 'Teashop', 'Pharmacy', 'Farm', 'Spa'];

  // 初始化
  let result = {};
  let logicResult = {};

  // 加入額外自訂
  for (const [id, item] of Object.entries(custom) ?? []) {
    if (id.startsWith('CS_')) {
      result[id] = { ...item, remark: Array.from(item?.remark ?? [], (_, i) => `[*Script.Remark.${id}.${i}*]`) };
      const tmpLogic = buildLogicView(result[id].content);
      logicResult[id] = { ...result[id], content: tmpLogic.content, effects: tmpLogic.effects };
      updateNameDraftItem(nameDraft, id);
    }
  }

  // Helper: 去除雙引號
  const removeQuote = (raw) => raw.replace(regexQuote, '$1');

  // Helper: 加入標籤
  const addLabel = (text) => (text ? `[*Label.Script,${text}*]` : null);

  // Helper: 檢查標籤
  const checkLabel = (text) => {
    const match = text.match(regexScriptLabel);

    if (match) return match[1];
    return null;
  };

  // Helper: 取得參數值
  const getArgumentValue = (argument, cache) => {
    if (!argument) return undefined;
    if (argument.type === 'Identifier') return cache?.var?.[argument.name] ?? argument.name;
    return argument.value ?? argument.argument.value * -1;
  };

  // Helper: 轉換未確認X旗標
  const convertXFlag = (ori, script, type) => {
    // 檢查特殊情況
    const checkFlag = (flagData, index, id, val, symbol) => {
      // 處理資料
      const name = `[*Label.Flag,${id}.${index}*]`;
      const value = val && flagData?.value?.[val] ? `[*Flag.${id}.${index}.${val}*]` : val;

      // 僅旗標名稱
      if (!val) return name;

      // 僅旗標值
      if (!symbol) return value;

      // 完整式子
      return `[%${name}${symbol}${value}%]`;
    };

    // 查找對應劇本的旗標設定（無特殊設定則回傳第 0 筆）
    const resolveFlagItem = (id) => {
      const flagItems = CACHE.FLAG?.[id]?.data;
      if (!flagItems || flagItems.length === 0) return null;
      const idx = flagItems.findIndex((item) => item.script.includes(script));
      return idx !== -1 ? { item: flagItems[idx], index: idx } : { item: flagItems[0], index: 0 };
    };

    // 取代X旗標值(完整式子)
    const replaceFull = (text) =>
      text.replace(regexXFull, (match, id, symbol, val) => {
        const resolved = resolveFlagItem(id);
        return resolved ? checkFlag(resolved.item, resolved.index, id, val, symbol) : match;
      });

    // 取代X旗標值(旗標名稱)
    const replaceName = (text) =>
      text.replace(regexXName, (match, id) => {
        const resolved = resolveFlagItem(id);
        return resolved ? checkFlag(resolved.item, resolved.index, id) : match;
      });

    // 取代X旗標值(旗標值)
    const replaceValue = (text) =>
      text.replace(regexXValue, (match, id, val) => {
        const resolved = resolveFlagItem(id);
        return resolved ? checkFlag(resolved.item, resolved.index, id, val) : match;
      });

    // 依類別處理
    switch (type) {
      case 'check':
        return replaceName(replaceFull(ori));
      case 'switch':
        return replaceValue(replaceFull(ori));
      default:
        return replaceFull(ori);
    }
  };

  // Helper: 檢查是否有Switch潛在旗標名稱
  const getPotentialBranchLabel = (check, labels, index) => {
    const cleanLabels = labels.filter(Boolean);

    // 檢查是否為旗標
    const match = check.match(regexFlagCheck);
    if (match) {
      const flagId = match[1];
      const flagIndex = match[2];
      const flagValue = CACHE.FLAG?.[flagId]?.data?.[flagIndex]?.value;
      if (!flagValue) return null;
      const flagKeys = Object.keys(flagValue);

      // 至少設定2個值才繼續
      if (flagKeys.length < 2) return null;

      // 標籤轉成旗標值索引
      const labelIndex = cleanLabels.map((label) => {
        const matchVal = label.match(regexFlagValue);
        if (matchVal) return matchVal[3];
        return '';
      });
      const unusedKeys = [];

      // 找出未設定值
      for (const key of flagKeys) {
        if (!labelIndex.includes(key)) {
          unusedKeys.push(key);
        }
      }

      // 確認潛在旗標名稱
      if (unusedKeys.length === 1) return `[*Flag.${flagId}.${flagIndex}.${unusedKeys[0]}*]`;
    } else if (cleanLabels.length === 0) {
      return index === 1 ? '[*Custom.True*]' : index === 2 ? '[*Custom.False*]' : null;
    }
    return null;
  };

  // 處理函數呼叫
  const handleCallExpression = (node, content, rel, cache, script) => {
    // 根據函數名稱進行不同處理
    const funcName = node.base.name ?? `${node.base.base?.name ?? node.base.base?.base?.name}.${node.base.identifier.name}`;
    switch (funcName) {
      // 切換場景
      case 'luamanager.ChangeScene': {
        switch (removeQuote(node.arguments[0].raw)) {
          // 預設自由行動
          case 'Free': {
            mergeRelation(rel.to, { Script: ['CS_free'] });
            content.push({ form: 'effect', type: 'Free', text: '◎[*Custom.Free*]:[*Label.Free,CS_free*]' });
            break;
          }
          // 特定自由行動
          case 'Story': {
            const script = cache?.temp?.story ?? 'Unknown';
            mergeRelation(rel.to, { Script: [script] });

            // 檢查跳轉劇本
            const skip = custom[script]?.skip;
            if (skip) {
              mergeRelation(rel.to, { Script: [skip] });
              content.push({ form: 'effect', type: 'Free', text: `◎[*Custom.Free*]:[*Label.Free,${skip}*]` });
            } else content.push({ form: 'effect', type: 'Free', text: `◎[*Custom.Free*]:[*Label.Free,${script}*]` });
            break;
          }
          // 戰役
          case 'Battle': {
            const name = `BL_${removeQuote(node.arguments[1].raw)}`;
            const script = cache?.temp?.story ?? 'Unknown';
            mergeRelation(rel.to, { Script: [script], Battle: [name] });
            if (script && script !== 'Unknown' && CACHE.BATTLE?.[name]) {
              CACHE.BATTLE[name].rel ??= {};
              CACHE.BATTLE[name].rel.to ??= {};
              mergeRelation(CACHE.BATTLE?.[name]?.rel.to, { Script: [script] });
            }
            content.push({ form: 'effect', type: 'Battle', text: `★[*System.Battle*][*Label.Battle,${name}*]` });
            content.push({ form: 'effect', type: 'Script', text: `◎[*Custom.CombatNextScript*][*Label.Script,${script}*]` });
            break;
          }
          // 決鬥
          case 'Combat': {
            const name = `CL_${removeQuote(node.arguments[1].raw)}`;
            const script = cache?.temp?.story ?? 'Unknown';
            mergeRelation(rel.to, { Script: [script], Combat: [name] });
            if (script && script !== 'Unknown') {
              if (CACHE.COMBAT?.[name]) {
                CACHE.COMBAT[name].rel ??= {};
                CACHE.COMBAT[name].rel.to ??= {};
                mergeRelation(CACHE.COMBAT[name].rel.to, { Script: [script] });
              }
              if (CACHE.COMBAT_FULL?.[name]) {
                CACHE.COMBAT_FULL[name].rel ??= {};
                CACHE.COMBAT_FULL[name].rel.to ??= {};
                mergeRelation(CACHE.COMBAT_FULL[name].rel.to, { Script: [script] });
              }
            }
            content.push({ form: 'effect', type: 'Combat', text: `★[*System.Combat*][*Label.Combat,${name}*]` });
            content.push({ form: 'effect', type: 'Script', text: `◎[*Custom.CombatNextScript*][*Label.Script,${script}*]` });
            break;
          }
          // 彈珠台
          case 'Pinball': {
            const script = cache?.temp?.story ?? 'Unknown';
            content.push({ form: 'effect', type: 'System', text: '◎[*Custom.Pinball*]' });
            content.push({ form: 'effect', type: 'Script', text: `◎[*Custom.GameNextScript*][*Label.Script,${script}*]` });
            break;
          }
          // 生死簿結局
          case 'GameOver': {
            const libraryId = removeQuote(node.arguments[1].raw);
            const name = `[*Label.Dead,${libraryId}*]`;
            mergeRelation(rel.post, { Dead: [libraryId] });
            content.push({ form: 'effect', type: 'Dead', text: name });
            break;
          }
          // 試玩版結局
          case 'DemoEnd':
            content.push({ form: 'effect', type: 'System', text: '◎[*Custom.DemoEnd*]' });
            break;
          // 忽略場景
          case 'Title':
            break;
          // 未確認場景
          default:
            writeLog('warn', `luamanager.ChangeScene - scene ${node.arguments[0].raw} skipped.`);
        }
        break;
      }
      // 設定接續劇本
      case 'luamanager.SetNextScript': {
        const pushNextScript = (targetId) => {
          mergeRelation(rel.to, { Script: [targetId] });

          // 檢查跳轉劇本
          const skip = custom[targetId]?.skip;
          if (skip) {
            mergeRelation(rel.to, { Script: [skip] });
            if (free[skip]) content.push({ form: 'effect', type: 'Free', text: `◎[*Custom.Free*]:[*Label.Free,${skip}*]` });
            else content.push({ form: 'effect', type: 'Script', text: `◎[*Custom.NextScript*][*Label.Script,${skip}*]` });
          } else content.push({ form: 'effect', type: 'Script', text: `◎[*Custom.NextScript*][*Label.Script,${targetId}*]` });
        };

        // 指定劇本
        if (node.arguments[0].type === 'StringLiteral') {
          pushNextScript(removeQuote(node.arguments[0].raw));
        }
        // 使用變數
        else {
          const varName = node.arguments[0].name;
          const cached = cache?.var?.[varName];
          const name = !cached || regexTempScript.test(cached) ? (custom[script]?.var?.[varName] ?? cached ?? varName) : cached;

          const scriptId = checkLabel(name);
          if (scriptId) pushNextScript(scriptId);
          else content.push({ form: 'effect', type: 'Script', text: `◎[*Custom.NextScript*]${name}` });
        }
        break;
      }
      // 預存臨時劇本變數
      case 'luamanager.SetTempScript': {
        const name = removeQuote(node.arguments[1].raw);
        const index = node.arguments[0].value;
        cache.temp[index] = name;
        mergeRelation(rel.to, { Script: [name] });
        content.push({ form: 'effect', type: 'Script', text: `◎[*Custom.TempScript*]${index}:[*Label.Script,${name}*]` });
        break;
      }
      // 預存地圖移動變數
      case 'luamanager.SetCurrentTravelScript': {
        const name = removeQuote(node.arguments[0].raw);
        cache.temp.travel = name;
        mergeRelation(rel.to, { Script: [name] });
        content.push({ form: 'effect', type: 'Script', text: `◎[*Custom.TravelScript*]:[*Label.Script,${name}*]` });
        break;
      }
      // 預存接續劇本變數 (不輸出)
      case 'luamanager.SetCurrentStoryScript': {
        const name = removeQuote(node.arguments[0].raw);
        cache.temp.story = name;
        mergeRelation(rel.to, { Script: [name] });
        break;
      }
      // 設定遊戲時間
      case 'luamanager.SetGameTime': {
        const time = `[*Custom.GameTimeText,${node.arguments[0].value},${node.arguments[1].value},${node.arguments[2].value}*]`;
        content.push({ form: 'effect', type: 'System', text: `◎[*Custom.SetTime*]:${time}` });
        break;
      }
      // 設定遊戲時間增加一個月
      case 'luamanager.NextMonth': {
        content.push({ form: 'effect', type: 'System', text: `◎[*Custom.SetTime*]:[*Custom.After,System.Number_1,Custom.Month*]` });
        break;
      }
      // 設定遊戲時間增加一旬
      case 'luamanager.NextRound': {
        content.push({ form: 'effect', type: 'System', text: `◎[*Custom.SetTime*]:[*Custom.After,System.Number_1,Custom.Stage*]` });
        break;
      }
      // 設定任務觸發時間
      case 'luamanager.SetMissionTime': {
        const timeId = removeQuote(node.arguments[0].raw);
        const year = node.arguments[1].value ? node.arguments[1].value : '';
        const month = node.arguments[2].value ? node.arguments[2].value : '';
        const round = node.arguments[3].value ? node.arguments[3].value : '';
        let time = `[*Custom.AfterTime,${year},${year ? 'Custom.Year' : ''},${month},${month ? 'Custom.Month' : ''},${round},${round ? 'Custom.Stage' : ''}*]`;
        if (time === '[*Custom.AfterTime,,,,,,*]') time = '[*Custom.Now*]';
        const text = `◎[*Label.Time,${timeId}*][*Custom.SetTriggerTime*]:${time}`;
        content.push({ form: 'effect', type: 'Trigger', text });
        mergeRelation(rel.post, { Time: [timeId] });
        break;
      }
      // 設定戰役技能 (同分岐重複設定只輸出一次)
      case 'luamanager.SetBattleSkillActive':
      case 'luamanager.SetPlayerBattleSkill': {
        const id = removeQuote(node.arguments[0].raw);
        const charId = CACHE.SKILL[id].character;
        const text = `◎[*Custom.SetBattleSkill*][*Label.BattleSkill,${id},${charId}*]`;
        if (content.every((c) => c.text !== text)) {
          content.push({ form: 'effect', type: 'BattleSkill', text });
          mergeCharacterRelation(rel.post, charId);
        }
        break;
      }
      // 設定標題畫面人物
      case 'luamanager.SetTitlePartner': {
        content.push({ form: 'effect', type: 'System', text: '◎[*Custom.SetTitlePartner*]' });
        break;
      }
      // 增減玩家屬性
      case 'statmodifymanager.Player': {
        // 記錄資訊
        const val = getArgumentValue(node.arguments[1], cache);
        const hide = node.arguments[3]?.value ? '' : '*';
        const name = `[*Label.Stat,${removeQuote(node.arguments[0].raw)}*]`;
        const extra = node.arguments[2]?.raw;
        const sign = extra === '"center"' ? '±' : !Number.isNaN(val) && val < 0 ? '' : '+';
        const mental = extra === '"mental"' ? `(☹︎${val - 1})` : '';

        // 回存內容
        content.push({ form: 'effect', type: 'Stat', text: `${hide}${name}${sign}${val}${mental}` });
        break;
      }
      // 設定玩家屬性
      case 'statmodifymanager.SetPlayer': {
        // 記錄資訊
        let val = getArgumentValue(node.arguments[1], cache);
        const name = `[*Label.Stat,${removeQuote(node.arguments[0].raw)}*]`;

        // 屬性值心上人額外處理
        if (name === '[*Label.Stat,lover*]' && !Number.isNaN(val)) {
          // 增加關聯角色
          const loverId = LOVER_MAP[val];
          if (loverId) {
            val = `[*Label.Character,${loverId}*]`;
            mergeRelation(rel.post, { Character: [loverId] });
          } else {
            val = `[*PlayerInfo.Lover.${val}*]`;
          }
        }
        // 屬性值稱號額外處理
        else if (name === '[*Label.Stat,title*]' && !Number.isNaN(val)) {
          val = `[*PlayerInfo.Title.${val}*]`;
        }

        // 回存內容
        content.push({ form: 'effect', type: 'Stat', text: `${name}=${val}` });
        break;
      }
      // 增減好感度
      case 'statmodifymanager.Character': {
        // 記錄資訊
        const val = getArgumentValue(node.arguments[1], cache);
        const hide = node.arguments[2]?.value ? '' : '*';
        const character = removeQuote(node.arguments[0].raw);
        const name = `[*Label.Relationship,${character}*]`;
        const sign = val < 0 ? '' : '+';

        // 回存內容
        mergeRelation(rel.post, { Character: [character] });
        content.push({ form: 'effect', type: 'Relationship', text: `${hide}${name}${sign}${val}` });
        break;
      }
      // 設定好感度
      case 'statmodifymanager.SetCharacter': {
        // 記錄資訊
        const val = getArgumentValue(node.arguments[1], cache);
        const character = removeQuote(node.arguments[0].raw);
        const name = `[*Label.Relationship,${character}*]`;

        // 回存內容
        mergeRelation(rel.post, { Character: [character] });
        content.push({ form: 'effect', type: 'Relationship', text: `${name}=${val}` });
        break;
      }
      // 增減旗標
      case 'statmodifymanager.AddFlag': {
        // 記錄資訊
        const val = getArgumentValue(node.arguments[1], cache);
        const flag = removeQuote(node.arguments[0].raw);
        const sign = !Number.isNaN(val) && val < 0 ? '' : '+';
        const statement = handleFlagStatement(flag, val, script, sign, true);

        // 回存內容
        mergeRelation(rel.post, { Flag: [flag] });
        content.push({ form: 'effect', type: 'Flag', text: statement.text });
        break;
      }
      // 設定旗標
      case 'statmodifymanager.SetFlag': {
        // 記錄資訊
        const val = getArgumentValue(node.arguments[1], cache);
        const flag = removeQuote(node.arguments[0].raw);
        const statement = handleFlagStatement(flag, val, script, '=', true);

        // 回存內容
        mergeRelation(rel.post, { Flag: [flag] });
        content.push({ form: 'effect', type: 'Flag', text: statement.text });
        break;
      }
      // 重置對話旗標
      case 'statmodifymanager.ResetTalkFlag': {
        content.push({ form: 'effect', type: 'Flag', text: '◎[*Custom.ResetTalkFlag*]' });
        break;
      }
      // 獲得雜物 (只有正數)
      case 'statmodifymanager.AddMisc': {
        // 記錄資訊
        const val = node.arguments[1].value;
        const id = removeQuote(node.arguments[0].raw);

        // 回存內容
        mergeRelation(rel.post, { Misc: [id] });
        content.push({ form: 'effect', type: 'Misc', text: `[*Label.Misc,${id}*]+${val}` });
        break;
      }
      // 移除雜物 (固定1個)
      case 'statmodifymanager.RemoveMisc': {
        const id = removeQuote(node.arguments[0].raw);
        mergeRelation(rel.post, { Misc: [id] });
        content.push({ form: 'effect', type: 'Misc', text: `[*Label.Misc,${id}*]-1` });
        break;
      }
      // 獲得寶物
      case 'statmodifymanager.AddSpecial': {
        const id = removeQuote(node.arguments[0].raw);
        mergeRelation(rel.post, { Special: [id] });
        content.push({ form: 'effect', type: 'Special', text: `[*Custom.Get*][*Label.Special,${id}*]` });
        break;
      }
      // 失去寶物
      case 'statmodifymanager.RemoveSpecial': {
        const id = removeQuote(node.arguments[0].raw);
        mergeRelation(rel.post, { Special: [id] });
        content.push({ form: 'effect', type: 'Special', text: `[*Custom.Lose*][*Label.Special,${id}*]` });
        break;
      }
      // 獲得書籍
      case 'statmodifymanager.AddBook': {
        const id = removeQuote(node.arguments[0].raw);
        mergeRelation(rel.post, { Book: [id] });
        content.push({ form: 'effect', type: 'Book', text: `[*Custom.Get*][*Label.Book,${id}*]` });
        break;
      }
      // 失去書籍
      case 'statmodifymanager.RemoveBook': {
        const id = removeQuote(node.arguments[0].raw);
        mergeRelation(rel.post, { Book: [id] });
        content.push({ form: 'effect', type: 'Book', text: `[*Custom.Lose*][*Label.Book,${id}*]` });
        break;
      }
      // 增減技能
      case 'statmodifymanager.AddTalent': {
        // 記錄資訊
        const val = getArgumentValue(node.arguments[1], cache);
        const id = removeQuote(node.arguments[0].raw);
        const sign = val < 0 ? '' : '+';

        // 回存內容
        mergeRelation(rel.post, { Talent: [id] });
        content.push({ form: 'effect', type: 'Talent', text: `[*Label.Talent,${id}*]${sign}${val}` });
        break;
      }
      // 獲得成就
      case 'statmodifymanager.AddAchievementLib': {
        const id = removeQuote(node.arguments[0].raw);
        mergeRelation(rel.post, { Achievement: [id] });
        content.push({ form: 'effect', type: 'Achievement', text: `[*Label.Achievement,${id}*]` });
        break;
      }
      // 添加傳記
      case 'statmodifymanager.AddStory': {
        const text = `[*Custom.Story*]「[*LegendInfo.${removeQuote(node.arguments[0].raw)}*]」`;
        content.push({ form: 'effect', type: 'Story', text: '[*Label.Story*]' });
        content.push({ form: 'perform', type: 'Story', text });
        break;
      }
      // 設定任務觸發
      case 'statmodifymanager.Mission': {
        // 記錄並處理資訊
        let text;
        const mission = removeQuote(node.arguments[0].raw);
        const trigger = removeQuote(node.arguments[1].raw);
        const label = mission === 'Main' ? '[*Custom.MainMission*]' : `[*Label.Mission,${mission}*]`;
        if (trigger === 'M0000') text = `◎${label}[*Custom.SetTrigger*]:[*System.NA*]`;
        else if (trigger === 'clear') text = `◎${label}[*Custom.SetClear*]`;
        else {
          text = `◎${label}[*Custom.SetTrigger*]:[*Label.Trigger,${trigger}*]`;
          mergeRelation(rel.to, { Trigger: [trigger] });
        }

        // 回存內容
        content.push({ form: 'effect', type: 'Trigger', text });
        break;
      }
      // 增減其他陣營向心力
      case 'statmodifymanager.ModifyEnemyTeam': {
        // 記錄資訊
        const name = `[*Label.Enemy,${removeQuote(node.arguments[0].raw)}*][*PlayerStat.team*]`;
        const val = getArgumentValue(node.arguments[1], cache);
        const hide = node.arguments[2]?.value ? '' : '*';
        const sign = val < 0 ? '' : '+';

        // 回存內容
        content.push({ form: 'effect', type: 'Enemy', text: `${hide}${name}${sign}${val}` });
        break;
      }
      // 增減其他陣營人數
      case 'statmodifymanager.ModifyEnemyPeople': {
        // 記錄資訊
        const name = `[*Label.Enemy,${removeQuote(node.arguments[0].raw)}*][*PlayerStat.people*]`;
        const val = getArgumentValue(node.arguments[1], cache);
        const hide = node.arguments[2]?.value ? '' : '*';
        const sign = val < 0 ? '' : '+';

        // 回存內容
        content.push({ form: 'effect', type: 'Enemy', text: `${hide}${name}${sign}${val}` });
        break;
      }
      // 顯示圖片
      case 'mainui.ShowPicture': {
        content.push({ form: 'effect', type: 'Perform', text: '◇[*Custom.ShowPicture*]' });
        break;
      }
      // 顯示CG
      case 'mainui.ShowBigPicture': {
        content.push({ form: 'effect', type: 'Perform', text: '◇[*Custom.ShowCG*]' });
        break;
      }
      // 顯示系譜表
      case 'mainui.ShowFamilyTree': {
        content.push({ form: 'effect', type: 'Perform', text: '◇[*Custom.ShowTree*]' });
        break;
      }
      // 顯示大地圖移動
      case 'mainui.ShowMap': {
        content.push({ form: 'effect', type: 'Perform', text: '◇[*Custom.ShowMap*]' });
        break;
      }
      // 汗青書結局
      case 'endgamepanel.Open': {
        const id = removeQuote(node.arguments[0].raw);
        mergeRelation(rel.post, { End: [id] });
        content.push({ form: 'effect', type: 'End', text: `[*Label.End,${id}*]` });
        break;
      }
      // 顯示結局CG
      case 'cgpanel.Open': {
        content.push({ form: 'effect', type: 'Perform', text: '◇[*Custom.ShowEndCG*]' });
        break;
      }
      // 顯示動畫CG
      case 'cgvideopanel.Open': {
        content.push({ form: 'effect', type: 'Perform', text: '◇[*Custom.ShowVideoCG*]' });
        break;
      }
      // 顯示動畫
      case 'anim.Play': {
        content.push({ form: 'effect', type: 'Perform', text: '◇[*Custom.ShowVideo*]' });
        break;
      }
      // 顯示開發者名單
      case 'creditpanel.Open': {
        content.push({ form: 'effect', type: 'System', text: '◎[*Custom.ShowCredit*]' });
        break;
      }
      // 開啟繼承面板
      case 'fatebonuspanel.Open': {
        content.push({ form: 'effect', type: 'System', text: '◎[*Custom.BonusPanel*]' });
        break;
      }
      // 開啟商店面板
      case 'shoppanel.Open': {
        content.push({ form: 'effect', type: 'System', text: '◎[*Custom.ShopPanel*]' });
        break;
      }
      // 開啟修練面板
      case 'martialpanel.Open': {
        content.push({ form: 'effect', type: 'System', text: '◎[*Custom.MartialPanel*]' });
        break;
      }
      // 開啟鍛造面板
      case 'weaponupgradepanel.Open': {
        content.push({ form: 'effect', type: 'System', text: '◎[*Custom.WeaponPanel*]' });
        break;
      }
      // 開啟煉丹面板
      case 'poisonupgradepanel.Open': {
        content.push({ form: 'effect', type: 'System', text: '◎[*Custom.PoisonPanel*]' });
        break;
      }
      // 立繪調整
      case 'characters.UnloadCharacterAsset': {
        content.push({ form: 'effect', type: 'Info', text: '※[*Custom.ArtChange*]' });
        break;
      }
      // 解析子函式
      case 'runwait': {
        handleCallExpression(node.arguments[0], content, rel, cache, script);
        break;
      }
      // 對話輸出
      case 'say': {
        // 記錄資訊
        const id = removeQuote(node.arguments[0]?.arguments?.[0]?.raw ?? node.arguments[0]?.raw ?? '');
        const type = cache?.say?.type ?? 'unknown';
        const character = cache?.say?.character ?? '[*Character.unknown*]';
        const text = `${character}[*DialogType.${type}*]「[*Story.${id}*]」`;

        // 回存內容
        content.push({ form: 'perform', type: 'Say', text });
        cache.say = {};
        break;
      }
      // 記錄對話分類 (不輸出)
      case 'setsaydialog': {
        cache.say.type = node.arguments[0].identifier.name;
        break;
      }
      // 記錄對話角色 (不輸出)
      case 'setcharacter': {
        const id = node.arguments[0].name ?? node.arguments[0].arguments[0].raw;
        if (id === 'narrative') cache.say.character = '';
        else {
          const character = removeQuote(id);
          cache.say.character = `[*Character.${character}*]`;
          mergeCharacterRelation(rel.intra, character);
        }
        break;
      }
      // 記錄選單標題 (不輸出)
      case 'setmenudialog': {
        cache.branch = { text: '', label: [], condition: [] };
        const type = node.arguments[0].identifier.name;
        if (type === 'Options') {
          cache.branch.type = 'Option';
        } else if (type === 'Dice') {
          cache.branch.type = 'Dice';
        } else if (type === 'Talk' || type === 'Meet') {
          cache.branch.type = 'Talk';
        } else if (positionList.includes(type) || type.startsWith('Section')) {
          cache.branch.type = 'Position';
        } else {
          cache.branch.type = 'Unknown';
          writeLog('warn', `Function "setmenudialog" - type "${type}" skipped.`);
        }
        break;
      }
      // 顯示/移動角色
      case 'stage.show': {
        // 記錄資訊
        let name = 'unknown';
        let fromPosition, toPosition, text;
        for (const field of node.arguments.fields) {
          if (field.key.name === 'character') name = removeQuote(field.value.arguments[0].raw);
          else if (field.key.name === 'fromPosition') fromPosition = field.value.raw;
          else if (field.key.name === 'toPosition') toPosition = field.value.raw;
        }

        // 回存內容
        if (toPosition) {
          mergeCharacterRelation(rel.intra, name);
          name = `[*Character.${name}*]`;
          if (fromPosition === toPosition) text = `※[*Custom.ShowCharacter*]:${name}`;
          else text = `※[*Custom.MoveCharacter*]:${name}`;
          content.push({ form: 'perform', type: 'Character', text });
        } else {
          content.push({ form: 'perform', type: 'Character', text: `※[*Custom.AdjustCharacter*]:${name}` });
        }
        break;
      }
      // 隱藏角色
      case 'stage.hide': {
        let name = 'unknown';
        for (const field of node.arguments.fields) {
          if (field.key.name === 'character') {
            name = removeQuote(field.value.arguments[0].raw);
            break;
          }
        }
        content.push({ form: 'perform', type: 'Character', text: `※[*Custom.HideCharacter*]:[*Character.${name}*]` });
        break;
      }
      case 'effects.SetupEffect': {
        content.push({ form: 'perform', type: 'Effect', text: `※[*Custom.SetupEffect*]` });
        break;
      }
      case 'flowcharts.LoadView': {
        content.push({ form: 'perform', type: 'Effect', text: `※[*Custom.LoadView*]` });
        break;
      }
      // 忽略函式
      case 'luamanager.PlayMusic':
      case 'luamanager.StopMusic':
      case 'luamanager.FadeOutMusic':
      case 'luamanager.PlaySound':
      case 'luamanager.PlayEnvSound':
      case 'luamanager.FadeOutEnvSound':
      case 'luamanager.SetGameDayEnvironment':
      case 'luamanager.ToggleSaveButton':
      case 'luamanager.PrologueSave':
      case 'luamanager.AutoSave':
      case 'luamanager.AutoFreeSave':
      case 'luamanager.ResetBattleSkill':
      case 'luamanager.SetEnableActions':
      case 'luamanager.SwapUpgradeItem':
      case 'luamanager.CloseDialog':
      case 'luamanager.Init':
      case 'statmodifymanager.IsTriggerSubMission':
      case 'statmodifymanager.UpdateSetPlayerStat':
      case 'statmodifymanager.UpdateShopFlag':
      case 'statmodifymanager.ModifyEnemyId':
      case 'statmodifymanager.ModifyEnemyLevel':
      case 'mainui.DisplayMessage':
      case 'mainui.DisplayTitle':
      case 'mainui.HideBigPicture':
      case 'mainui.HideFamilyTree':
      case 'mainui.HideItemPicture':
      case 'mainui.HideMap':
      case 'mainui.HidePicture':
      case 'mainui.ShowItemPicture':
      case 'mainui.DisplayItemMessage':
      case 'anim.Stop':
      case 'shoppanel.NewShop':
      case 'characters.LoadCharacterAsset':
      case 'characters.LoadCharacterPortrait':
      case 'characters.Focus':
      case 'characters.MoveOffset':
      case 'characters.MoveOffsetCoroutine':
      case 'characters.Rotate':
      case 'characters.Shake':
      case 'characters.TestLoadCharacter':
      case 'characters.RestoreRotation':
      case 'characters.ResetRotation':
      case 'dicemenudialog.SetRandom':
      case 'dicemenudialog.Setup':
      case 'dicemenudialog.ExecuteRoll':
      case 'flowcharts.SetViewScrollSpeed':
      case 'intropanel.Show':
      case 'maincamera.ActiveVolume':
      case 'maincamera.FadeVolume':
      case 'menudialogs.SetActive':
      case 'movieblack.FadeIn':
      case 'movieblack.FadeOut':
      case 'os_mask.SetLastPosition':
      case 'os_mask.Show':
      case 'stage.showPortrait':
      case 'topmaskgradient.Show':
      case 'transitionblack.TransitionIn':
      case 'transitionblack.TransitionOut':
      case 'runblock':
      case 'wait':
        break;
      // 未確認函式
      default:
        writeLog('warn', `Function "${funcName}" skipped.`);
    }
  };

  // 處理賦值
  const handleAssignmentStatement = (node, rel, cache, script) => {
    const varType = node.variables[0].type;
    const varName = node.variables[0].name;
    const initNode = node.init[0];

    switch (varType) {
      case 'Identifier': {
        switch (initNode.type) {
          case 'CallExpression':
          case 'MemberExpression': {
            // 根據函數名稱進行不同處理
            const funcName = initNode.base?.name ?? `${initNode.base?.base?.name}.${initNode.base?.identifier?.name}`;
            switch (funcName) {
              // 記錄取得屬性值
              case 'luamanager.GetStatData': {
                const name = removeQuote(initNode.arguments[0].raw);
                if (name === 'faction-contribution') {
                  cache.var[varName] = 50 * (initNode.arguments[1].value ?? initNode.arguments[1].argument.value * -1);
                } else cache.var[varName] = `[*Label.Stat,${name}*]`;
                break;
              }
              // 記錄取得預存事件
              case 'luamanager.GetTempScript': {
                const index = initNode.arguments[0].value;
                cache.var[varName] = addLabel(cache.temp?.[index]) ?? `[*Custom.TempScript*]${index}`;
                break;
              }
              // 記錄取得地圖預存事件
              case 'luamanager.GetCurrentTravelScript': {
                cache.var[varName] = addLabel(cache.temp?.travel) ?? `[*Custom.TravelScript*]`;
                break;
              }
              // 記錄選項有效條件
              case 'checkpointmanager.Condition': {
                const id = removeQuote(initNode.arguments[0].raw);
                if (id === 'XXX') {
                  cache.condition[varName] = '[*Custom.InvalidOption*]';
                } else {
                  const obj = CACHE.CONDITION?.[id] ?? { name: `[*Custom.InvalidCondition,${id}*]` };
                  mergeRelation(rel.pre, obj?.rel?.pre ?? {});
                  cache.condition[varName] = convertXFlag(obj.name, script);
                }
                break;
              }
              // 記錄骰子資訊
              case 'checkpointmanager.Dice': {
                const id = removeQuote(initNode.arguments[0].raw);
                const obj = CACHE.DICE?.[id] ?? { bonus: [] };
                mergeRelation(rel.pre, obj?.rel?.pre ?? {});
                cache.branch.text = [`D${cache.branch.diceMax}`, ...obj.bonus].join(' / ');
                break;
              }
              // 記錄分岐資訊
              case 'checkpointmanager.Switch': {
                const id = removeQuote(initNode.arguments[0].raw);
                const obj = CACHE.SWITCH?.[id] ?? { check: `[*Custom.InvalidCheck,${id}*]`, switch: [] };
                mergeRelation(rel.pre, obj?.rel?.pre ?? {});
                cache.branch = { type: 'Switch', text: convertXFlag(obj.check, script, 'check'), label: obj.switch.map((s) => convertXFlag(s, script, 'switch')), condition: [] };
                cache.branch.label.unshift(null);
                break;
              }
              // 記錄隨機地點資訊
              case 'checkpointmanager.Position': {
                const id = removeQuote(initNode.arguments[0].raw);
                mergeRelation(rel.to, { Position: [id] });
                cache.var[varName] = `[*Custom.Random*][*Label.Position,${id}*][*System.StoryEvent*]`;
                break;
              }
              // 記錄隨機值
              case 'math.random': {
                // 記錄骰子上限
                if (varName.includes('dice')) cache.branch.diceMax = initNode.arguments[0].value;
                // 記錄通用變數
                else if (varName.includes('var')) cache.var[varName] = `[*Custom.Random*]1~${initNode.arguments[0].value}`;
                break;
              }
              // 忽略函式
              case 'choose':
              case 'dicemenudialog':
                break;
              default:
                writeLog('warn', `AssignmentStatement - Function "${funcName}" skipped.`);
            }
            break;
          }
          case 'StringLiteral': {
            // 記錄劇本ID
            cache.var[varName] = addLabel(removeQuote(initNode.raw));
            break;
          }
          // 忽略分類
          case 'TableConstructorExpression':
            break;
          // 未確認分類
          default:
            writeLog('warn', `AssignmentStatement - "${initNode.type}" skipped.`);
        }
        break;
      }
      case 'IndexExpression': {
        const index = node.variables[0].index.value;
        const condition = initNode?.left?.left?.name ?? initNode?.left?.name;
        const raw = condition ? (initNode.left?.right?.raw ?? initNode?.right?.raw) : initNode.raw;

        // 記錄分歧標籤及額外條件
        switch (cache?.branch?.type) {
          case 'Option': {
            cache.branch.label[index] = `[*Story.${removeQuote(raw)}*]`;
            break;
          }
          case 'Dice': {
            const matched = raw.match(regexDice);
            if (matched) {
              const symbol = matched[2] ? matched[2].replace(regexGE, '≥').replace(regexLE, '≤') : '<';
              cache.branch.label[index] = `${symbol}${matched[3]} [*Story.${matched[1]}*]`;
            }
            break;
          }
          case 'Talk':
          case 'Position': {
            const term = removeQuote(raw).split('+');
            if (term.length === 4) {
              cache.branch.label[index] = `[*Middle.${term[0]}*]｜[*Story.${term[1]}*]`;
            } else {
              cache.branch.label[index] = `[*Position.type.${term[1]}*]｜[*Position.title.${term[2]}*]`;
            }
            break;
          }
          default:
            writeLog('warn', `AssignmentStatement - branch type "${cache?.branch?.type}" skipped.`);
        }
        cache.branch.condition[index] = condition ? (cache.condition?.[condition] ?? `[*Custom.InvalidCondition,${condition}*]`) : null;
        break;
      }
      case 'MemberExpression':
        // 均忽略
        break;
    }
  };

  // 處理分歧判斷
  const handleIfStatement = (node, content, cache, walk) => {
    // 記錄資訊
    const type = cache?.branch?.type ?? 'Unknown';
    const text = `[*BranchType.${type}*]：${cache?.branch?.text ?? ''}`;
    const branch = { form: 'branch', type, text, branches: [] };

    // 遍歷分歧項目
    node.clauses.forEach((clause) => {
      // 重置暫存，淺拷貝變數暫存
      const subContent = [];
      const subCache = { say: {}, branch: {}, condition: {}, temp: { ...cache.temp }, var: { ...cache.var } };

      // 記錄資訊
      const index = clause?.condition?.right?.value ?? 0;
      // const label = cache.branch.label[index] ?? (index == 1 ? '[*Custom.True*]' : index == 2 ? '[*Custom.False*]' : '[*Custom.Other*]');
      const label = cache.branch.label[index] ?? getPotentialBranchLabel(cache.branch?.text ?? '', cache.branch.label, index) ?? '[*Custom.Other*]';

      // 遞迴解析分歧
      walk(clause.body, subContent, subCache);

      // 回存
      const condition = cache.branch.condition[index];
      const branchObj = { index, text: label, content: subContent };
      if (condition) branchObj.condition = condition;
      branch.branches.push(branchObj);
    });

    // 回存結果
    content.push(branch);
    cache.branch = { label: [], condition: [] };
  };

  // 主流程
  const process = async (file) => {
    try {
      // 解析lua檔案為AST
      const luaCode = await readFile(path.join(folder, file), 'utf-8');
      const ast = luaparse.parse(luaCode, { comments: false });

      // FOR TEST
      // await exportJson(ast, removeExt(file), 'lua');

      // 紀錄資訊
      const id = removeExt(file);
      const script = {
        content: [],
        rel: { pre: custom?.[id]?.rel?.pre ?? {}, post: custom?.[id]?.rel?.post ?? {}, intra: custom?.[id]?.rel?.intra ?? {}, to: custom?.[id]?.rel?.to ?? {} },
        remark: Array.from(custom?.[id]?.remark ?? [], (_, i) => `[*Script.Remark.${id}.${i}*]`)
      };
      if (custom?.[id]?.timeCheck) script.timeCheck = custom?.[id]?.timeCheck;
      if (custom?.[id]?.skip) script.skip = custom?.[id]?.skip;
      updateNameDraftItem(nameDraft, id);

      // 變數暫存
      const initCache = { say: {}, branch: {}, condition: {}, temp: {}, var: {} };

      // AST 走訪器
      const walk = (node, content, cache) => {
        if (!node) return;

        // 遍歷陣列
        if (Array.isArray(node)) {
          node.forEach((n) => walk(n, content, cache));
          return;
        }

        switch (node.type) {
          case 'CallStatement':
            // 處理函式呼叫
            handleCallExpression(node.expression, content, script.rel, cache, id);
            break;
          case 'IfStatement':
            // 處理分歧判斷
            handleIfStatement(node, content, cache, walk);
            break;
          case 'AssignmentStatement':
          case 'LocalStatement':
            // 處理變數賦值
            handleAssignmentStatement(node, script.rel, cache, id);
            break;
          default:
            // 忽略節點
            break;
        }
      };

      // 啟動解析
      walk(ast.body, script.content, initCache);

      // Helper: 替換 Flag 序號並自動將語境套用至子分支
      function applyReplaceFlags(content, replaceFlags) {
        if (!content || !replaceFlags || Object.keys(replaceFlags).length === 0) return content;

        // 逐一處理各 FlagId 設定
        for (const [flagId, targetConfigs] of Object.entries(replaceFlags)) {
          // 建立出現次數對照表: count -> { newIndex, value }
          const occurrenceMap = new Map();
          for (const [newIndex, cfg] of Object.entries(targetConfigs)) {
            for (const occ of cfg.target ?? []) {
              occurrenceMap.set(occ, { newIndex, value: cfg.value ?? 'text' });
            }
          }

          let count = 0;
          const inlineRegex = new RegExp(`(\\[\\*Label\\.[\\w]*Flag,${flagId}\\.)(\\d+)(\\*\\])(?:([=+\\-≠≤≥<>]+)(?:\\[\\*Flag\\.${flagId}\\.\\d+\\.(-?\\d+)\\*\\]|(-?\\d+)))?`, 'g');
          const flagValRegex = new RegExp(`\\[\\*Flag\\.${flagId}\\.\\d+\\.(-?\\d+)\\*\\]`, 'g');
          const flagValTestRegex = new RegExp(`\\[\\*Flag\\.${flagId}\\.\\d+\\.(-?\\d+)\\*\\]`);
          const numRegex = /^([=≠≤≥<>]*)(-?\d+)$/;

          // 替換單一字串中相連的 Label 與 Value (如 Label=Value 或 [%Label=Value%])
          const replaceInlineText = (text, onMatch) => {
            if (!text || typeof text !== 'string') return text;

            return text.replace(inlineRegex, (match, prefix, oldIndex, labelSuffix, operator, textVal, numVal) => {
              count++;
              const target = occurrenceMap.get(count);
              if (!target) return match;

              if (onMatch) onMatch(target);

              let replaced = `${prefix}${target.newIndex}${labelSuffix}`;

              if (operator) {
                const val = textVal ?? numVal;
                if (val !== undefined) {
                  if (target.value === 'number') {
                    replaced += `${operator}${val}`;
                  } else {
                    const op = operator === '+' || operator === '-' ? '=' : operator;
                    replaced += `${op}[*Flag.${flagId}.${target.newIndex}.${val}*]`;
                  }
                }
              }
              return replaced;
            });
          };

          // 遞迴走訪節點
          const traverse = (nodes) => {
            if (!Array.isArray(nodes)) return;

            for (const node of nodes) {
              if (!node || typeof node !== 'object') continue;

              let matchedBranchTarget = null;

              // 替換當前節點文字 (Effect 或 Switch Header)
              if (node.text) {
                node.text = replaceInlineText(node.text, (target) => {
                  matchedBranchTarget = target;
                });
              }

              // 若為分歧節點且當前 Header 命中替換目標，連帶更新其子分支
              if (node.form === 'branch' && Array.isArray(node.branches)) {
                if (matchedBranchTarget) {
                  const { newIndex, value: valType } = matchedBranchTarget;

                  for (const b of node.branches) {
                    if (typeof b.text !== 'string') continue;

                    if (valType === 'text') {
                      // 原本已有 Flag 標籤 -> 替換為新序號
                      if (flagValTestRegex.test(b.text)) {
                        b.text = b.text.replace(flagValRegex, `[*Flag.${flagId}.${newIndex}.$1*]`);
                      } else {
                        // 原本為純數字或運算符+數字 -> 擴展為文字標籤
                        const numMatch = b.text.match(numRegex);
                        if (numMatch) {
                          const op = numMatch[1] === '=' || numMatch[1] === '' ? '' : numMatch[1];
                          b.text = `${op}[*Flag.${flagId}.${newIndex}.${numMatch[2]}*]`;
                        }
                      }
                    } else if (valType === 'number') {
                      // 壓平為數字
                      b.text = b.text.replace(flagValRegex, '$1');
                    }
                  }
                }

                // 對子分支內容繼續遞迴走訪
                for (const b of node.branches) {
                  if (b.condition) b.condition = replaceInlineText(b.condition);
                  if (Array.isArray(b.content)) traverse(b.content);
                }
              } else if (Array.isArray(node.content)) {
                // 一般節點內容遞迴
                traverse(node.content);
              }
            }
          };

          traverse(content);
        }

        return content;
      }

      // 自訂內容覆蓋 或 指定替代 Flag 序號
      if (fullCustom?.[id]?.content) script.content = fullCustom[id].content;
      else if (fullCustom?.[id]?.replaceFlags) {
        script.content = applyReplaceFlags(script.content, fullCustom[id].replaceFlags);
      }

      // 回存結果
      const logic = buildLogicView(script.content);
      result[id] = script;
      logicResult[id] = { ...script, content: logic.content, effects: logic.effects };
    } catch (err) {
      writeLog('error', `Parsing script "${file}" failed.`, err.stack);
    }
  };

  // 並行處理主流程
  await mapWithConcurrency(files, process);
  result = sortKeys(result);
  logicResult = sortKeys(logicResult);
  writeLog('log', '"Script" parsed successfully!');

  // 並行輸出結果
  const exportTasks = [exportJson(result, 'scriptFull'), exportJson(logicResult, 'script'), exportJson(nameDraft, 'scriptName')];
  if (CACHE.BATTLE) exportTasks.push(exportJson(CACHE.BATTLE, 'battle'));
  if (CACHE.COMBAT) exportTasks.push(exportJson(CACHE.COMBAT, 'combat'));
  if (CACHE.COMBAT_FULL) exportTasks.push(exportJson(CACHE.COMBAT_FULL, 'combatFull'));
  await Promise.all(exportTasks);
  CACHE.SCRIPT = logicResult;
  CACHE.SCRIPT_FULL = result;
  CACHE_FULFILL.SCRIPT = true;
}
