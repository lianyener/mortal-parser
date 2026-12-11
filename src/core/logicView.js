// Helper: 產生純邏輯內容
export function buildLogicView(content) {
  // 空白分歧
  if (!content || content.length === 0) {
    return { content: [{ form: 'effect', type: 'Info', text: '※[*System.NA*]' }], effects: ['Info'] };
  }

  // 初始化
  const result = [];
  const currentEffects = new Set();
  let effectBuffer = [];

  // Helper: 將當前收集到的 effect 合併推入 result
  const flushEffects = () => {
    if (effectBuffer.length > 0) {
      result.push({ form: 'effect', text: effectBuffer.join(' / ') });
      effectBuffer = [];
    }
  };

  for (const node of content) {
    if (node.form === 'effect') {
      effectBuffer.push(node.text);
      currentEffects.add(node.type);
    } else if (node.form === 'perform') {
      if (node.type === 'Say') flushEffects();
    } else if (node.form === 'branch') {
      flushEffects();

      // 遞迴處理子分支
      const newBranch = { ...node, branches: [], effects: [] };
      const branchEffects = new Set();

      for (const b of node.branches) {
        const sub = buildLogicView(b.content);

        newBranch.branches.push({ ...b, content: sub.content, effects: sub.effects });

        sub.effects.forEach((t) => {
          branchEffects.add(t);
          currentEffects.add(t);
        });
      }

      newBranch.effects = Array.from(branchEffects);
      result.push(newBranch);
    } else {
      // 其他未知類型
      flushEffects();
      result.push(node);
    }
  }

  // 處理剩餘effect
  flushEffects();

  // 處理僅演出變化分岐
  if (result.length === 0) {
    return { content: [{ form: 'effect', type: 'Info', text: '※[*Custom.OnlyPerform*]' }], effects: ['Info'] };
  }

  return { content: result, effects: Array.from(currentEffects) };
}
