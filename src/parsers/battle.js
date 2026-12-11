import { CACHE, CACHE_FULFILL, REGEX_RELATIONSHIP } from '../core/state.js';
import { getJsonList, getDataJson, getGameJson, isValidJson, removeUid, mapWithConcurrency, sortKeys, exportJson, updateNameDraftItem, writeLog } from '../core/io.js';
import { loadCache } from '../core/cacheLoader.js';
import { mergeRelation } from '../core/relation.js';
import { handleFlagStatement, handleStatement, convertComparison, convertLogic, getStat, getCondition } from '../core/expression.js';
import { buildLogicView } from '../core/logicView.js';

// 解析戰役事件
export async function parseBattle() {
  // 讀取檔案清單、前置Cache
  const [files, nameDraft] = await Promise.all([getJsonList('BattleLevel'), getDataJson('battleName'), loadCache(['GROUP', 'FLAG', 'TERM'])]);

  // 初始化
  let result = {};
  const cache = { npc: {}, action: {}, condition: {} };

  // Helper: 取得NPC資訊
  const getNpcStat = async (name) => {
    // 檢查Cache
    let npc = cache.npc?.[name];
    if (npc) return npc;

    // 取得NPC設定
    const configData = await getGameJson(name, 'BattleNpcConfigData');
    if (!isValidJson(configData, name)) return { id: '', name: '[*Label.Enemy,Unknown*]', people: '0×0%' };

    // 取得NPC勢力別
    const statData = await getGameJson(configData._teamStat._name, 'BattleTeamStat');
    if (!isValidJson(statData, configData._teamStat._name)) return { id: '', name: '[*Label.Enemy,Unknown*]', people: '0×0%' };

    // 取得NPC門人數及向心值
    const peopleName = statData._people?._name;
    const teamName = statData._team?._name;
    const [peopleData, teamData] = await Promise.all([
      peopleName ? getGameJson(peopleName, 'GameStat') : null,
      teamName ? getGameJson(teamName, 'GameStat') : null
    ]);
    const people = peopleName && isValidJson(peopleData, peopleName) ? peopleData._default : 0;
    const team = teamName && isValidJson(teamData, teamName) ? teamData._default : 0;

    // 紀錄資訊
    const id = statData._id === '000' ? '500' : statData._id;
    npc = { id, name: `[*Label.Enemy,${id}*]`, people: `${people}×${team}%` };

    // 寫入Cache並回傳
    return (cache.npc[name] = npc);
  };

  // 行動處理流程
  const processAction = async (action, rel, battleId) => {
    // 取得鍵值
    const type = action._type;
    const key = action._name;
    const cacheId = `${battleId}:${type}:${key}`;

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
            // 援軍
            case 'BattleEventActionSpawnReinforcement': {
              const text = `[*Custom.${data._team}*][*Custom.Add*]${data._count}[*Custom.Reinforcement*]`;
              return { content: [{ form: 'effect', type: 'Action', text }] };
            }
            // 劇院
            case 'BattleEventActionCinematic': {
              return { content: [{ form: 'effect', type: 'Perform', text: '◇[*Custom.Cinematic*]' }] };
            }
            // 呼叫支援
            case 'BattleEventActionCallSupport': {
              return { content: [{ form: 'effect', type: 'Perform', text: '◇[*Custom.CallSupport*]' }] };
            }
            // 結束戰鬥
            case 'BattleEventActionFlashGameOver': {
              const text = data._result === 'FriendWin' ? '[*Label.Flag,BattleResult_001.0*]=[*Flag.BattleResult_001.0.1*]' : '[*Label.Flag,BattleResult_001.0*]=[*Flag.BattleResult_001.0.0*]';
              return {
                content: [
                  { form: 'effect', type: 'Flag', text },
                  { form: 'effect', type: 'System', text: '◎[*Custom.EndCombat*]' }
                ]
              };
            }
            // 無對應
            default:
              writeLog('error', `Parsing battle action "${cacheId}" failed.`);
              return { content: [] };
          }
        } catch (err) {
          writeLog('error', `Parsing battle action "${cacheId}" failed.`, err);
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
  const processCondition = async (condition, rel, battleId) => {
    // 取得鍵值
    const type = condition._type;
    const key = condition._name;
    const cacheId = `${battleId}:${type}:${key}`;

    // 取得Cache或解析內容
    const subResult =
      cache.condition?.[cacheId] ??
      (await (async () => {
        try {
          // 讀取檔案
          const data = await getGameJson(key, type);
          if (!isValidJson(data, key)) return { text: `[*Custom.InvalidCondition,${key}*]` };

          switch (type) {
            // 條件結果
            case 'ConditionResultData': {
              const condition = await getCondition(data, key);
              return { text: condition.name, rel: condition.rel };
            }
            // 無對應
            default:
              writeLog('error', `Parsing battle condition "${cacheId}" failed.`);
              return { text: 'Error' };
          }
        } catch (err) {
          writeLog('error', `Parsing battle condition "${cacheId}" failed.`, err);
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
      const data = await getGameJson(file, 'BattleLevel');
      if (!isValidJson(data, file)) return;

      // 記錄資訊
      const id = removeUid(file);
      const type = data._nameKey;
      result[id] = {
        type,
        friend: {},
        enemy: {},
        neutral: {},
        end: [
          { condition: '[%[*Custom.GiveUp*]%]', result: '[*Label.Flag,BattleResult_001.0*]=[*Flag.BattleResult_001.0.0*]' },
          { condition: '[%[*Custom.PlayerDie*]%]', result: '[*Custom.BattleDie*]' }
        ],
        content: [],
        effects: [],
        rel: { pre: {}, to: {} }
      };

      // 取得敵我中立方陣容資料
      const [friends, enemies, neutrals] = await Promise.all([
        Promise.all(data._friendConfig.map((c) => getNpcStat(c._name))),
        Promise.all(data._enemyConfig.map((c) => getNpcStat(c._name))),
        Promise.all(data._neutralConfig.map((c) => getNpcStat(c._name)))
      ]);

      // Helper: 記錄陣容與人數設定（我方/敵方/中立方共用）
      const assignTeamInfo = (target, npcs, { usePeople, peopleFlag, defaultPeople, allowEmpty = false, omitSoloPlayerInit = false }) => {
        target.name = npcs.map((c) => c.name);
        if (allowEmpty && npcs.length === 0) {
          target.people = '';
          return;
        }
        if (usePeople) {
          if (peopleFlag) {
            const flag = removeUid(peopleFlag._name);
            const statement = handleFlagStatement(flag, undefined, id);
            target.people = statement.left;
            mergeRelation(result[id].rel.pre, { Flag: [flag] });
          } else {
            target.people = defaultPeople;
          }
        } else {
          target.people = '[*Label.Stat,people*]×[*Label.Stat,team*]%';
          if (!omitSoloPlayerInit || npcs.length > 1 || npcs[0]?.name !== '[*Label.Enemy,500*]') {
            target.people += ` ([*Custom.Init*]:${npcs.map((f) => f.people).join('+')})`;
          }
        }
      };

      // 記錄我方、敵方、中立方陣容及人數
      assignTeamInfo(result[id].friend, friends, {
        usePeople: data._friendUsePeople,
        peopleFlag: data._friendPeopleFlag,
        defaultPeople: data._friendPeople,
        omitSoloPlayerInit: true
      });
      assignTeamInfo(result[id].enemy, enemies, {
        usePeople: data._enemyUsePeople,
        peopleFlag: data._enemyPeopleFlag,
        defaultPeople: data._enemyPeople
      });
      assignTeamInfo(result[id].neutral, neutrals, {
        usePeople: data._neutralUsePeople,
        peopleFlag: data._neutralPeopleFlag,
        defaultPeople: data._neutralPeople,
        allowEmpty: true
      });

      // 結束條件
      if (data._victoryDefeat) {
        result[id].end.unshift({ condition: '[%[*Custom.FriendDefeat*]%]', result: '[*Label.Flag,BattleResult_001.0*]=[*Flag.BattleResult_001.0.0*]' });
        result[id].end.unshift({ condition: '[%[*Custom.EnemyDefeat*]%]', result: '[*Label.Flag,BattleResult_001.0*]=[*Flag.BattleResult_001.0.1*]' });
      }
      if (data._victoryTimeout) {
        result[id].end.unshift({
          condition: `[%[*Custom.Timeout,${data._time}*]%][*Custom.And*][%[*Custom.Player*][*PlayerStat.npcs*]<[*Custom.Enemy*][*PlayerStat.npcs*]%]`,
          result: '[*Label.Flag,BattleResult_001.0*]=[*Flag.BattleResult_001.0.0*]'
        });
        result[id].end.unshift({
          condition: `[%[*Custom.Timeout,${data._time}*]%][*Custom.And*][%[*Custom.Player*][*PlayerStat.npcs*]≥[*Custom.Enemy*][*PlayerStat.npcs*]%]`,
          result: '[*Label.Flag,BattleResult_001.0*]=[*Flag.BattleResult_001.0.1*]'
        });
      }

      // 事件
      const branch = { form: 'branch', type: 'Battle', text: '', branches: [] };
      for (const item of data._events ?? []) {
        // 事件資料
        const eventData = await getGameJson(item._name, 'BattleEventData');
        if (!isValidJson(eventData, item._name)) continue;

        const conditions = [];
        if (eventData._checkTriggerSecond) conditions.push(`[%[*Custom.Time*]=${eventData._triggerSecond}[*Custom.Second*]%]`);
        if (eventData._checkCountThreshold) conditions.push(`[%[*Custom.${eventData._thresholdTeam}*][*PlayerStat.npcs*]≤${eventData._countThreshold}%]`);
        if (eventData._checkCondition) conditions.push(await processCondition(eventData._condition, result[id].rel, id));

        const actionPromises = (eventData._actions ?? []).map((a) => processAction(a, result[id].rel, id));
        const actions = await Promise.all(actionPromises);

        if (conditions.length > 0) {
          const text = conditions.join(convertLogic('AND'));
          branch.branches.push({ index: 0, text, content: actions.flat() });
        }
      }
      if (branch.branches.length > 0) {
        const logic = buildLogicView([branch]);
        result[id].content = logic.content;
        result[id].effects = logic.effects;
      }

      // 處理命名草稿
      const friendsName = friends.map((f) => CACHE.TERM.TEAM?.[f.id]).join('+');
      const enemiesName = enemies.map((f) => CACHE.TERM.TEAM?.[f.id]).join('+');
      updateNameDraftItem(nameDraft, id, `${friendsName} vs ${enemiesName}`, `[*System.Battle*]-[*EnemyTeam.${type}*]`);
    } catch (err) {
      writeLog('error', `Parsing battle "${file}" failed.`, err.stack);
    }
  };

  // 並行處理主流程
  await mapWithConcurrency(files, process);
  result = sortKeys(result);
  writeLog('log', '"Battle" parsed successfully!');

  // 並行輸出結果
  await Promise.all([exportJson(result, 'battle'), exportJson(nameDraft, 'battleName')]);
  CACHE.BATTLE = result;
  CACHE_FULFILL.BATTLE = true;
}
