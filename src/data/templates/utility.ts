import { createProject } from '../../core/project'
import { newUtility, type UtilityConfig, type UtilityField } from '../../core/engines/utility/schema'
import { themePreset } from '../themes'

function field(id: string, label: string, unit: string, value: string, min: number, max: number, description = ''): UtilityField {
  return { id, label, unit, description, kind: 'number', min, max, step: 1, required: true,
    defaultValue: value, placeholder: '', options: [] }
}

export function budgetProduct() {
  const project = createProject('utility')
  const config: UtilityConfig = {
    fields: [field('transport','交通','元','600',0,1000000), field('nightly','每晚住宿','元','300',0,1000000),
      field('nights','住宿晚数','晚','3',0,365), field('extras','餐饮与活动','元','450',0,1000000),
      field('target','目标预算','元','2500',0,1000000)],
    formulas: [
      { id: 'stay', label: '住宿小计', expression: 'nightly * nights' },
      { id: 'total', label: '总花费', expression: 'transport + stay + extras' },
      { id: 'left', label: '预算余额', expression: 'target - total' },
    ],
    output: { ...newUtility().output, title: '预算余额', value: 'left', unit: '元', digits: 0, live: true,
      description: '目标预算减去估算花费。', advice: '额外留出一些机动费用，应对交通或住宿调整。',
      chart: { enabled: true, min: -2500, max: 2500 }, categories: [
        { id: 'over', min: null, max: 0, label: '超出预算', description: '估算花费高于目标预算。', advice: '可优先比较住宿价格或调整活动清单。', color: '#a93a2f' },
        { id: 'room', min: 0, max: null, label: '预算内', description: '估算花费在目标预算内。', advice: '可保留余额作为机动费用。', color: '#404952' },
      ] },
  }
  return { ...project, config, info: { ...project.info, name: '周末旅行预算', subtitle: '把住宿、交通和活动算进同一笔账',
    description: '估算一次短途旅行的总花费，并查看目标余额。',
    instructions: '默认值是一组示例。替换为你的费用和住宿晚数后，点击计算结果。' } }
}

export function bmiProduct() {
  const project = createProject('utility', themePreset('botanical'))
  const activity: UtilityField = {
    id: 'activity', label: '日常活动强度', unit: '', description: '用于估算每日维持热量消耗。',
    kind: 'single', min: null, max: null, step: 1, required: true, defaultValue: 'light', placeholder: '',
    options: [
      { id: 'sedentary', label: '久坐办公（极少运动）', value: 28 },
      { id: 'light', label: '轻度活动（每周 1–3 次散步或运动）', value: 32 },
      { id: 'active', label: '中高频运动（每周 4 次以上训练）', value: 37 },
    ],
  }
  const config: UtilityConfig = {
    fields: [
      field('weight', '体重', 'kg', '65', 10, 350, '清晨空腹测量的体重更准确。'),
      field('height', '身高', 'cm', '175', 80, 250),
      activity,
    ],
    formulas: [
      { id: 'bmi', label: '体重指数', expression: 'weight / pow(height / 100, 2)' },
      { id: 'idealWeight', label: '理想参考体重 (kg)', expression: 'round(21.5 * pow(height / 100, 2))' },
      { id: 'dailyKcal', label: '日常参考消耗 (kcal)', expression: 'round(weight * activity)' },
    ],
    output: {
      ...newUtility().output,
      title: 'BMI 指数',
      value: 'bmi',
      digits: 1,
      chart: { enabled: true, min: 14, max: 35 },
      description: '体重（kg）除以身高（m）的平方，并结合活动强度估算日常能量参考。',
      advice: '数值仅反映身高体重比例，建议结合体脂率与日常精神状态综合评估。',
      categories: [
        { id: 'low', min: null, max: 18.5, label: '偏瘦区间', description: '当前体重低于常规标准区间。', advice: '建议适当增加优质蛋白与复合碳水摄入，配合力量训练。', color: '#8a6421' },
        { id: 'normal', min: 18.5, max: 24, label: '理想匀称', description: '身高与体重比例处于健康协调区间。', advice: '保持当前的均衡饮食、规律作息与运动习惯即可。', color: '#2f5d48' },
        { id: 'over', min: 24, max: 28, label: '超重提醒', description: '体重略高于标准参考值。', advice: '可适当控制精制糖与夜宵，每周增加 3 次有氧或抗阻训练。', color: '#b45309' },
        { id: 'high', min: 28, max: null, label: '高风险偏重', description: '体重明显超出标准区间，代谢负担较大。', advice: '建议制定循序渐进的饮食热量缺口与规律运动计划。', color: '#a6382c' },
      ],
    },
  }
  return {
    ...project,
    config,
    info: {
      ...project.info,
      name: 'BMI 与日常代谢健康看板',
      subtitle: '一站式测算身体质量指数、理想参考体重与每日能量消耗',
      description: '输入体重（kg）、身高（cm）与活动强度，查看 BMI 分级与日常代谢指标。',
      instructions: '填写你的当前身体数据，点击计算即可生成完整健康指标卡片。',
      disclaimer: '此工具演示身体质量指数与参考消耗测算。个人健康与医疗建议请咨询专业人士。',
    },
  }
}

export function fireProduct() {
  const project = createProject('utility', themePreset('cyber'))
  const config: UtilityConfig = {
    fields: [
      field('monthlyExpense', '理想月均生活支出', '元', '8000', 1000, 500000, '按退休或躺平后期望维持的每月开销填写。'),
      field('currentAssets', '当前已攒投资本金', '元', '300000', 0, 100000000, '可用于长期理财的存款、基金或稳健资产。'),
      field('monthlySave', '每月新增储蓄定投', '元', '6000', 0, 1000000, '每月扣除开销后可稳定投入理财的金额。'),
      field('withdrawalRate', '安全提领率（通常为 4%）', '%', '4', 1, 15, '按 4% 法则，年支出除以 4% 即为 FIRE 目标资产。'),
    ],
    formulas: [
      { id: 'annualExpense', label: '年化生活总支出 (元)', expression: 'monthlyExpense * 12' },
      { id: 'fireTarget', label: 'FIRE 目标总资产 (元)', expression: 'round(annualExpense / (withdrawalRate / 100))' },
      { id: 'passiveMonthly', label: '当前月被动收入 (元)', expression: 'round(currentAssets * (withdrawalRate / 100) / 12)' },
      { id: 'yearsLeft', label: '不计复利大约还需 (年)', expression: 'round(max(0, fireTarget - currentAssets) / max(1, monthlySave * 12))' },
      { id: 'progress', label: '财务自由达成度', expression: 'min(200, (currentAssets / fireTarget) * 100)' },
    ],
    output: {
      ...newUtility().output,
      title: 'FIRE 目标资产达成率',
      value: 'progress',
      unit: '%',
      digits: 1,
      chart: { enabled: true, min: 0, max: 100 },
      description: '基于 4% 安全提领法则，评估当前本金距离「被动收入覆盖生活开销」的进度。',
      advice: '提高储蓄率或构建多元睡后收入，都能显著缩短抵达财务自由的时间。',
      categories: [
        { id: 'seed', min: null, max: 25, label: '原始积累期', description: '你已迈出强制储蓄与资产配置的第一步。', advice: '现阶段核心杠杆是提升主动收入与储蓄率，快速攒够第一桶金。', color: '#38bdf8' },
        { id: 'cruise', min: 25, max: 60, label: '复利加速期', description: '资产雪球已经具备一定规模，被动收益开始显现。', advice: '建议保持稳健定投节奏，可尝试开启 半FIRE（Barista FIRE）或副业创收。', color: '#0e9f88' },
        { id: 'near', min: 60, max: 100, label: '准自由冲刺期', description: '被动收入已能覆盖大部分基础生存开销，底气充足。', advice: '注意优化资产抗风险能力，做好现金流缓冲垫规划。', color: '#10b981' },
        { id: 'free', min: 100, max: null, label: '已达成 FIRE 自由', description: '当前资产按安全提领率产生的收益已可完全覆盖理想生活支出！', advice: '恭喜解锁人生主导权！可定期每年动态平衡一次资产配置。', color: '#f59e0b' },
      ],
    },
  }
  return {
    ...project,
    config,
    info: {
      ...project.info,
      name: 'FIRE 财务自由与躺平目标测算器',
      subtitle: '算清你需要攒够多少本金，才能靠被动收入覆盖理想生活',
      description: '结合经典 4% 安全提领法则，自动测算你的 FIRE 目标总资产、当前被动月收入、达成进度与预计年限。',
      instructions: '输入你期望的月支出、现有投资本金与每月储蓄额，点击计算查看完整财务自由路线图。',
      disclaimer: '本测算工具基于理想稳健提领模型，不构成具体投资建议。实际理财需考虑通胀与市场波动。',
    },
  }
}
