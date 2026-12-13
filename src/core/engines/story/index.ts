import { defineEngine } from '../definition'
import { storySchema, newStory } from './schema'
import { checkStory, storyImages } from './check'
import runtime from '../../runtime/story.entry.generated.js?raw'
import styles from '../../runtime/story.css?raw'

export const story = defineEngine({
  name: '互动剧情', description: '用节点、选择和状态变量编排多结局故事。', version: 1,
  schema: storySchema, defaults: newStory,
  validate: ({ config }) => checkStory(config), images: ({ config }) => storyImages(config),
  summary: config => `${config.nodes.length} 个节点 · ${config.nodes.filter(node => node.type === 'ending').length} 个结局`,
  runtime, styles,
})
