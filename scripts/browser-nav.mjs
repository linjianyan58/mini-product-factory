const groups = {
  产品: ['产品管理', '产品系列', '产品模板', '视觉主题'],
  制作: ['灵感策划', '批量生产', 'AI 配置助手', '局部优化'],
  运营: ['QA 实验室', '营销素材', '经营数据'],
}

export async function workspacePage(page, name) {
  const top = page.getByRole('navigation', { name:'主导航', exact:true })
  const section = page.getByRole('navigation', { name:'工作区', exact:true })
  if (!await top.isVisible()) await page.getByRole('button', { name:/数字产品工厂/ }).click()
  if (name === '设置' || name === '工作台') {
    await top.getByRole('button', { name, exact:true }).click()
    return
  }
  const group = Object.keys(groups).find(label => groups[label].includes(name))
  if (!group) throw new Error('工作区入口不存在：' + name)
  const control = section.getByRole('button', { name, exact:true })
  if (!await control.isVisible()) await top.getByRole('button', { name:group, exact:true }).click()
  await control.click()
}
