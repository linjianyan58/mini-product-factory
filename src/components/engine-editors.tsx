import type { ReactNode } from 'react'
import { Calculator, ChartNoAxesColumnIncreasing, Code2, Dices, Flag, GitBranch, Layers3, ListChecks, SlidersHorizontal, Users, type LucideIcon } from 'lucide-react'
import { asQuiz, type EngineId } from '../core/engines/registry'
import type { Project, ProjectEdit } from '../core/project'
import type { Product } from '../core/schema'
import { CustomHtmlEditor } from './custom/editor'
import type { CustomConfig } from '../core/engines/custom/schema'
import { DimensionsEditor, QuestionsEditor, ResultsEditor } from './lists'
import { PartyPrompts, PartyRoles, PartyRules, PartySimulation } from './party/editor'
import type { PartyConfig } from '../core/engines/party/schema'
import { QuizSimulation } from './quality'
import { StoryEditor, StoryEndings, StorySimulation, StoryVariables } from './story/editor'
import type { StoryConfig } from '../core/engines/story/schema'
import { UtilityFields, UtilityRules, UtilityOutput, UtilitySimulation } from './utility/editor'
import type { UtilityConfig } from '../core/engines/utility/schema'

export type EditorSection = { id: string; label: string; icon: LucideIcon; description: string; expanded?: boolean }
type EditorProps = { product: Project; edit: ProjectEdit; section: string; target?: string }
type EditorDefinition = {
  sections: EditorSection[]
  render: (props: EditorProps) => ReactNode
  simulation?: (product: Project) => ReactNode
}

export const engineEditors: Record<EngineId, EditorDefinition> = {
  quiz: {
    sections: [
      { id: 'questions', label: '测试题目', icon: ListChecks, description: '编辑单选题和选项分值。拖动题目前的把手可以调整顺序。' },
      { id: 'dimensions', label: '评分维度', icon: ChartNoAxesColumnIncreasing, description: '设置贯穿选项分值和结果画像的维度。' },
      { id: 'results', label: '结果类型', icon: Layers3, description: '编写结果报告，并配置各自的匹配画像。' },
    ],
    render: ({ product, edit, section, target }) => {
      if (product.engineId !== 'quiz') return null
      const args = { product: asQuiz(product), target, edit: (update: (current: Product) => Product) => edit(current => {
        if (current.engineId !== 'quiz') return current
        const { questions, dimensions, results, reportLabels, storyComposer } = update(asQuiz(current))
        return { ...current, config: { questions, dimensions, results, reportLabels, ...(storyComposer ? { storyComposer } : {}) } }
      }) }
      if (section === 'questions') return <QuestionsEditor {...args} />
      if (section === 'dimensions') return <DimensionsEditor {...args} />
      return <ResultsEditor {...args} />
    },
    simulation: product => product.engineId === 'quiz' && <QuizSimulation product={asQuiz(product)} />,
  },
  story: {
    sections: [
      { id: 'story-flow', label: '剧情流程', icon: GitBranch, description: '移动节点、连接出口，并在右侧编辑剧情。', expanded: true },
      { id: 'story-nodes', label: '节点编辑', icon: ListChecks, description: '逐个编辑节点、行动选项和条件去向。' },
      { id: 'story-vars', label: '状态变量', icon: SlidersHorizontal, description: '管理行动变化和条件判断使用的数值。' },
      { id: 'story-endings', label: '结局管理', icon: Flag, description: '编辑不同路线的结局报告。' },
    ],
    render: ({ product, edit, section, target }) => {
      if (product.engineId !== 'story') return null
      const args = { config: product.config, target, edit: (update: (config: StoryConfig) => StoryConfig) =>
        edit(current => current.engineId === 'story' ? { ...current, config: update(current.config) } : current) }
      if (section === 'story-vars') return <StoryVariables {...args} />
      if (section === 'story-endings') return <StoryEndings {...args} />
      return <StoryEditor {...args} canvas={section === 'story-flow'} />
    },
    simulation: product => product.engineId === 'story' && <StorySimulation config={product.config} />,
  },
  utility: {
    sections: [
      { id: 'utility-fields', label: '输入字段', icon: ListChecks, description: '配置用户输入、默认值和范围。' },
      { id: 'utility-rules', label: '计算规则', icon: Calculator, description: '用受限表达式定义多个计算步骤。' },
      { id: 'utility-output', label: '结果展示', icon: ChartNoAxesColumnIncreasing, description: '选择计算值，设置分级、说明和图表。' },
    ],
    render: ({ product, edit, section }) => {
      if (product.engineId !== 'utility') return null
      const args = { config: product.config, edit: (update: (config: UtilityConfig) => UtilityConfig) =>
        edit(current => current.engineId === 'utility' ? { ...current, config: update(current.config) } : current) }
      if (section === 'utility-fields') return <UtilityFields {...args} />
      if (section === 'utility-rules') return <UtilityRules {...args} />
      return <UtilityOutput {...args} />
    },
    simulation: product => product.engineId === 'utility' && <UtilitySimulation config={product.config} />,
  },
  party: {
    sections: [
      { id: 'party-rules', label: '局势规则', icon: Dices, description: '设置玩家人数、回合数、计时时长与胜负模式。' },
      { id: 'party-roles', label: '角色与身份', icon: Users, description: '配置隐藏身份卡、所属阵营、密词与提示。' },
      { id: 'party-prompts', label: '随机题库', icon: ListChecks, description: '编辑回合抽题卡片与单题计时。' },
    ],
    render: ({ product, edit, section }) => {
      if (product.engineId !== 'party') return null
      const args = { config: product.config, edit: (update: (config: PartyConfig) => PartyConfig) =>
        edit(current => current.engineId === 'party' ? { ...current, config: update(current.config) } : current) }
      if (section === 'party-roles') return <PartyRoles {...args} />
      if (section === 'party-prompts') return <PartyPrompts {...args} />
      return <PartyRules {...args} />
    },
    simulation: product => product.engineId === 'party' && <PartySimulation config={product.config} />,
  },
  custom: {
    sections: [
      { id: 'custom-code', label: 'HTML 代码', icon: Code2, description: '粘贴或上传单文件 HTML，并在右侧实时预览与切换页面状态。' },
    ],
    render: ({ product, edit }) => {
      if (product.engineId !== 'custom') return null
      return <CustomHtmlEditor
        config={product.config}
        edit={(update: (config: CustomConfig) => CustomConfig) =>
          edit(current => current.engineId === 'custom' ? { ...current, config: update(current.config) } : current)}
      />
    },
  },
}
