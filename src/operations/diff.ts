export type Difference = { field: string; before: string; after: string }
function display(raw: unknown) {
  if (raw === undefined || raw === null || raw === '') return '—'
  if (typeof raw === 'string') return raw.startsWith('data:image/') ? '内嵌图片 · ' + raw.length + ' 字符' : raw
  return String(raw)
}
const labels: Record<string,string> = {
  info:'基础信息', config:'引擎内容', theme:'主题', coverPrompt:'封面提示词', name:'名称', description:'说明',
  title:'标题', subtitle:'副标题', opening:'开场导语', instructions:'使用说明', duration:'预计用时', resultNote:'结果页说明',
  disclaimer:'补充说明', brand:'品牌标识', reportLabels:'报告字段名称', era:'背景/自定义字段 1', identity:'身份/自定义字段 2',
  occupation:'职业/自定义字段 3', traits:'特点/自定义字段 4', wish:'心愿/自定义字段 5', mapping:'关联/自定义字段 6',
  keywords:'关键词', needsImage:'是否需配图', storyComposer:'故事拼接器', enabled:'是否启用', fragments:'拼接片段',
  questions:'题目', options:'选项', text:'正文', story:'故事', dimensions:'评分维度',
  results:'结果', profile:'画像', weights:'权重', scores:'分数', image:'配图', cover:'封面', backgroundImage:'背景图', mobileBackgroundImage:'移动背景图',
  primary:'主色', secondary:'辅助色', background:'背景色', surface:'卡片底色', textColor:'文字颜色', buttonText:'按钮文字', border:'边框颜色',
  fontSize:'字号', font:'字体', card:'卡片样式', button:'按钮样式', resultCard:'结果卡样式', coverLayout:'封面布局', tokens:'视觉精细设置',
  nodes:'剧情节点', startId:'起始节点', variables:'状态变量', rules:'分支条件', next:'目标节点',
  output:'输出', fields:'输入字段', formulas:'公式', categories:'分级',
  minPlayers:'最少人数', maxPlayers:'最多人数', rounds:'回合数', turnSeconds:'单轮秒数', winMode:'胜负模式',
  allowSkip:'允许跳过', roles:'身份角色', prompts:'题卡', outcomes:'胜负结算', toolbox:'百宝箱',
}
export function differences(before: unknown, after: unknown): Difference[] {
  const changes: Difference[] = []
  function visit(a: unknown, b: unknown, path: string[]) {
    if (a === b || (a == null && b == null)) return
    if (Array.isArray(a) || Array.isArray(b)) {
      const left: unknown[] = Array.isArray(a) ? a : []
      const right: unknown[] = Array.isArray(b) ? b : []
      if (Math.max(left.length,right.length) === 0) return
      const byId = (item: unknown): string | undefined => item && typeof item === 'object' && 'id' in item ? String(item.id) : undefined
      const stable = [...left,...right].every(item => byId(item) !== undefined)
      if (stable) {
        const ids = [...new Set([...left,...right].map(byId))]
        for (const id of ids) {
          const x = left.find(item => byId(item) === id)
          const y = right.find(item => byId(item) === id)
          const title = (y ?? x) as { name?: string; title?: string; label?: string; text?: string }
          visit(x,y,[...path,title.name || title.title || title.label || title.text?.slice(0,45) || id || '项目'])
        }
        if (left.length === right.length && left.map(byId).join('/') !== right.map(byId).join('/')) {
          changes.push({ field:[...path,'顺序'].join(' / '), before:left.map(byId).join(' → '), after:right.map(byId).join(' → ') })
        }
      } else for (let i=0;i<Math.max(left.length,right.length);i++) visit(left[i],right[i],[...path,String(i+1)])
      return
    }
    if ([a,b].some(value => value !== null && typeof value === 'object')) {
      const left = (a ?? {}) as Record<string,unknown>
      const right = (b ?? {}) as Record<string,unknown>
      for (const key of new Set([...Object.keys(left),...Object.keys(right)])) visit(left[key],right[key],[...path,labels[key] || key])
      return
    }
    const old = display(a)
    const next = display(b)
    changes.push({ field:path.join(' / ') || '所选内容', before:old, after:old === next && a !== b ? next + '（内容有变化）' : next })
  }
  visit(before,after,[])
  return changes
}
