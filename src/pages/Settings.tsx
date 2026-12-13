import { Panel } from '../components/fields'
import { ModelSettings } from '../components/model-settings'
import type { ImageModel } from '../components/cover-tools'
import type { ApiSettings } from '../services/completion'
import { ServerCredentials } from '../components/server-credentials'
import { hostedStorage } from '../services/server-workspace'
import { WorkspacePassword } from '../components/workspace-password'

export function Settings({ api, change, imageModel, children, reloadModels }: { api: ApiSettings; change: (value: ApiSettings) => void; imageModel: ImageModel; children?: ReactNode; reloadModels: () => Promise<void> }) {
  return <main className="dashboard settings-screen">
    <header className="dash-header"><div><h1>设置</h1><p>{hostedStorage ? '管理工作台账号、AI 接口和数据。' : '配置可选的 AI 接口。'}</p></div></header>
    <div className="library-edit">
      <ServerCredentials onSaved={reloadModels} />
      {hostedStorage && <WorkspacePassword />}
      {!hostedStorage && <>
        <Panel title="文字模型" description="用于生成产品草稿和封面提示词。"><ModelSettings api={api} change={change} /></Panel>
        <Panel title="图片模型" description="用于在工作台生成并插入产品封面。"><ModelSettings {...imageModel} image /></Panel>
      </>}
      {children}
    </div>
  </main>
}
import type { ReactNode } from 'react'
