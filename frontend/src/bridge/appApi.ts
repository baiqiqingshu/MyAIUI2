import type {
  AppSettingsDTO,
  AssistantDTO,
  BootstrapDTO,
  ChatHistorySearchInputDTO,
  ChatHistorySearchResponseDTO,
  CloudTurnDTO,
  ConnectionResultDTO,
  CreateTopicDTO,
  EditMessageDTO,
  FinishTurnDTO,
  MarkdownExportDTO,
  MessageDTO,
  ModelDTO,
  ModelSyncResultDTO,
  MoveTopicDTO,
  MoveTopicFolderDTO,
  ProviderDTO,
  ProviderRequestDTO,
  ProxySettingsDTO,
  RelayStatusDTO,
  RequestHandleDTO,
  SaveAppSettingsDTO,
  SaveAssistantDTO,
  SaveMarkdownResultDTO,
  SaveMessageSnapshotDTO,
  SaveModelDTO,
  SaveProviderDTO,
  SaveProxySettingsDTO,
  SaveSearchSettingsDTO,
  SaveTopicFolderDTO,
  SearchRequestDTO,
  SearchResponseDTO,
  SearchSettingsDTO,
  StartAssistantMessageDTO,
  StartCloudTurnDTO,
  StartTurnDTO,
  TopicDTO,
  TopicFolderDTO,
  TopicTreeDTO,
  TurnDTO,
} from '../domain/dto'
import { webApi } from './web'

// 前端唯一允许触达后端的位置：桌面端走 Wails 进程内绑定，浏览器环境走 bridge/web
// 的 localStorage 实现（无 window.go 时自动落入，vite dev 也走这条路调试）。
// 这里手写薄包装（等价于 wails 生成的 bindings），好处是生成产物出现之前前端即可独立类型检查。
// 不要在本文件之外直接访问 window.go / window.runtime 的绑定方法。

function bindingFor(method: string) {
  const api = window.go?.api?.AppAPI
  const fn = api?.[method]
  if (typeof fn !== 'function') {
    throw new Error(`Wails 绑定不可用：${method}。请通过 wails dev 或已构建的桌面应用运行。`)
  }
  return fn.bind(api)
}

async function call<T>(method: string, ...args: unknown[]): Promise<T> {
  if (window.go?.api?.AppAPI) {
    const raw = await bindingFor(method)(...args)
    return raw as T
  }
  const fn = (webApi as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)[method]
  if (typeof fn !== 'function') {
    throw new Error(`浏览器后端未实现：${method}`)
  }
  const raw = await fn(...args)
  return raw as T
}

export const appApi = {
  Bootstrap: () => call<BootstrapDTO>('Bootstrap'),

  ListProviders: () => call<ProviderDTO[]>('ListProviders'),
  SaveProvider: (input: SaveProviderDTO) => call<ProviderDTO>('SaveProvider', input),
  DeleteProvider: (id: string) => call<void>('DeleteProvider', id),
  TestProvider: (id: string) => call<ConnectionResultDTO>('TestProvider', id),
  SyncProviderModels: (id: string) => call<ModelSyncResultDTO>('SyncProviderModels', id),

  ListModels: (providerId: string) => call<ModelDTO[]>('ListModels', providerId),
  SaveManualModel: (input: SaveModelDTO) => call<ModelDTO>('SaveManualModel', input),
  SetModelEnabled: (id: string, enabled: boolean) => call<void>('SetModelEnabled', id, enabled),
  DeleteModel: (id: string) => call<void>('DeleteModel', id),
  // 清理「已失联」模型（远端已不存在）；返回删除数量。
  PurgeMissingModels: (providerId: string) => call<number>('PurgeMissingModels', providerId),
  // 复制密钥：明文只在本机 Go 进程内解密并直接写入系统剪贴板，前端拿不到密钥内容。
  CopyProviderAPIKey: (id: string) => call<void>('CopyProviderAPIKey', id),

  ListAssistants: () => call<AssistantDTO[]>('ListAssistants'),
  SaveAssistant: (input: SaveAssistantDTO) => call<AssistantDTO>('SaveAssistant', input),
  DeleteAssistant: (id: string) => call<void>('DeleteAssistant', id),

  ListTopics: (assistantId: string) => call<TopicDTO[]>('ListTopics', assistantId),
  CreateTopic: (input: CreateTopicDTO) => call<TopicDTO>('CreateTopic', input),
  RenameTopic: (id: string, title: string) => call<void>('RenameTopic', id, title),
  DeleteTopic: (id: string) => call<void>('DeleteTopic', id),
  // 复制为新会话：把当前分支的完整消息路径复制成一个新话题。
  DuplicateTopic: (id: string) => call<TopicDTO>('DuplicateTopic', id),
  // 导出/另存为 Markdown：Markdown 文本始终由 Go 生成，前端不提交任意文件内容。
  ExportTopicMarkdown: (topicId: string) => call<MarkdownExportDTO>('ExportTopicMarkdown', topicId),
  SaveTopicMarkdown: (topicId: string, fileName: string) =>
    call<SaveMarkdownResultDTO>('SaveTopicMarkdown', topicId, fileName),

  // 话题目录与移动：SortOrder 一律是目标容器内的插入下标。
  ListTopicFolders: (assistantId: string) => call<TopicFolderDTO[]>('ListTopicFolders', assistantId),
  SaveTopicFolder: (input: SaveTopicFolderDTO) => call<TopicFolderDTO>('SaveTopicFolder', input),
  DeleteTopicFolder: (id: string) => call<void>('DeleteTopicFolder', id),
  MoveTopic: (input: MoveTopicDTO) => call<void>('MoveTopic', input),
  MoveTopicFolder: (input: MoveTopicFolderDTO) => call<void>('MoveTopicFolder', input),

  ListMessages: (topicId: string, beforeOrder: number, limit: number) =>
    call<MessageDTO[]>('ListMessages', topicId, beforeOrder, limit),
  StartTurn: (input: StartTurnDTO) => call<TurnDTO>('StartTurn', input),
  // Web-only：不能通过 Wails 绑定或普通 StartTurn 落到本地模型。
  StartCloudTurn: (input: StartCloudTurnDTO): Promise<CloudTurnDTO> => {
    if (window.go) return Promise.reject(new Error('云端检索仅支持 Web 浏览器版'))
    return webApi.StartCloudTurn(input)
  },
  StartAssistantMessage: (input: StartAssistantMessageDTO) =>
    call<TurnDTO>('StartAssistantMessage', input),
  // 编辑用户消息并重新发送：新消息成为原消息的兄弟变体，并切换到该分支。
  EditAndResendUserMessage: (input: EditMessageDTO) =>
    call<TurnDTO>('EditAndResendUserMessage', input),
  SaveTurnSnapshot: (input: SaveMessageSnapshotDTO) => call<void>('SaveTurnSnapshot', input),
  FinishTurn: (input: FinishTurnDTO) => call<void>('FinishTurn', input),
  DeleteMessage: (id: string) => call<void>('DeleteMessage', id),
  DeleteMessages: (ids: string[]) => call<number>('DeleteMessages', ids),

  // 分支：精确设置活动节点（回退）或切到某个变体的最深层分支。
  SetActiveNode: (topicId: string, messageId: string) =>
    call<void>('SetActiveNode', topicId, messageId),
  SwitchToBranch: (topicId: string, messageId: string) =>
    call<void>('SwitchToBranch', topicId, messageId),
  GetTopicTree: (topicId: string) => call<TopicTreeDTO>('GetTopicTree', topicId),

  SaveAppSettings: (input: SaveAppSettingsDTO) => call<AppSettingsDTO>('SaveAppSettings', input),
  GetSearchSettings: () => call<SearchSettingsDTO>('GetSearchSettings'),
  SaveSearchSettings: (input: SaveSearchSettingsDTO) =>
    call<SearchSettingsDTO>('SaveSearchSettings', input),
  CopySearchAPIKey: () => call<void>('CopySearchAPIKey'),
  Search: (input: SearchRequestDTO) => call<SearchResponseDTO>('Search', input),
  SearchChatHistory: (input: ChatHistorySearchInputDTO) =>
    call<ChatHistorySearchResponseDTO>('SearchChatHistory', input),

  StartProviderRequest: (input: ProviderRequestDTO) =>
    call<RequestHandleDTO>('StartProviderRequest', input),
  CancelProviderRequest: (requestId: string) => call<void>('CancelProviderRequest', requestId),

  // 内置中转：内网环境下模型请求经本机 Python 进程转发。
  GetRelayStatus: () => call<RelayStatusDTO>('GetRelayStatus'),
  SetRelayEnabled: (enabled: boolean) => call<RelayStatusDTO>('SetRelayEnabled', enabled),

  GetProxySettings: () => call<ProxySettingsDTO>('GetProxySettings'),
  SaveProxySettings: (input: SaveProxySettingsDTO) =>
    call<ProxySettingsDTO>('SaveProxySettings', input),
  LoadRemoteImage: (messageId: string, imageURL: string) =>
    call<string>('LoadRemoteImage', messageId, imageURL),

  OpenExternalURL: (url: string) => call<void>('OpenExternalURL', url),
}

export type AppApi = typeof appApi
