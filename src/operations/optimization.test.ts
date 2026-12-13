import { it, expect } from 'vitest'
import { personalityProduct } from '../data/templates/quiz'
import { optimizationTargets, proposeOptimization } from './optimization'
import { differences } from './diff'

it('only replaces the selected quiz question and rejects fields outside the patch schema', async () => {
  const project = personalityProduct()
  if (project.engineId !== 'quiz') throw new Error('quiz fixture required')
  const target = optimizationTargets(project).find(item => item.key === 'config.questions.2')!
  const question = project.config.questions[2]
  const patch = { title:'仅此题更改', description:question.description, options:question.options.map(({ image:_,...option }) => option) }
  const proposal = await proposeOptimization(project,target,JSON.stringify({patch}))
  expect(proposal.revised).toMatchObject({ config:{ ...project.config,questions:project.config.questions.map((item,i) => i === 2 ? { ...item,title:patch.title } : item) } })
  expect(differences(proposal.before,proposal.after)).toEqual([{field:'标题',before:question.title,after:patch.title}])
  await expect(proposeOptimization(project,target,JSON.stringify({patch:{...patch, rules:[]}}))).rejects.toThrow()
})
