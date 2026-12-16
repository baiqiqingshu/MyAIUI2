import { appApi } from '../../bridge/appApi'
import { useUiStore } from '../../app/uiStore'
import type { ChatHistoryResultDTO, TopicTreeDTO, TreeNodeDTO } from '../../domain/dto'
import { useChatStore } from '../chat/chatStore'

/** 只使用 SearchChatHistory 的检索摘要，不读取其他助手的完整消息。 */
export type ChatSearchHit = ChatHistoryResultDTO

export interface ChatSearchFocus {
  topicId: string
  messageId: string
  sequence: number
}

let focus: ChatSearchFocus | null = null
let focusSequence = 0
let navigationGeneration = 0
const listeners = new Set<() => void>()

export function subscribeChatSearchFocus(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getChatSearchFocus(): ChatSearchFocus | null {
  return focus
}

function publishFocus(next: ChatSearchFocus | null): void {
  focus = next
  listeners.forEach((listener) => listener())
}

export function clearChatSearchFocus(expected: ChatSearchFocus): void {
  if (focus === expected) publishFocus(null)
}

/** SwitchToBranch 会沿每层 sort_order 最大的子节点下探；树 DTO 用 SiblingIndex 表示该顺序。 */
function branchLeaf(tree: TopicTreeDTO, startId: string): string | null {
  const children = new Map<string, TreeNodeDTO[]>()
  for (const node of tree.Nodes) {
    const siblings = children.get(node.ParentID) ?? []
    siblings.push(node)
    children.set(node.ParentID, siblings)
  }
  const visited = new Set<string>()
  let current = startId
  while (!visited.has(current)) {
    visited.add(current)
    const siblings = children.get(current) ?? []
    if (siblings.length === 0) return current
    const indexes = new Set(siblings.map((child) => child.SiblingIndex))
    if (indexes.size !== siblings.length ||
        siblings.some((child) => !Number.isSafeInteger(child.SiblingIndex) ||
          child.SiblingIndex < 1 || child.SiblingIndex > siblings.length)) {
      return null // 无法可靠预测写入的叶子时，不做补偿写入
    }
    current = siblings.find((child) => child.SiblingIndex === siblings.length)!.ID
  }
  return null
}

/** 用户明确选中命中后才允许改分支；异步预检期间不改变当前聊天。 */
export async function navigateToChatSearchHit(hit: ChatSearchHit): Promise<void> {
  if (!hit.AssistantID || !hit.TopicID || !hit.MessageID) throw new Error('搜索结果缺少定位信息')
  const generation = ++navigationGeneration
  const initial = useUiStore.getState()
  const originalLocation = `${initial.activeAssistantId}\0${initial.activeTopicId}\0${initial.mainView}`
  const targetLocation = `${hit.AssistantID}\0${hit.TopicID}\0chat`
  const locationOf = (ui: typeof initial) => `${ui.activeAssistantId}\0${ui.activeTopicId}\0${ui.mainView}`
  const sameLocation = () => locationOf(useUiStore.getState()) === originalLocation
  let laterSelection = false
  let ownUiWrite = false
  // 位置相同不足以证明没有「离开又回来」；重复选择当前项也会触发 store 更新。
  const unsubscribe = useUiStore.subscribe((next, previous) => {
    if (ownUiWrite) return
    if (locationOf(next) !== locationOf(previous) ||
        next.settings !== previous.settings ||
        Object.keys(previous).every((key) =>
          previous[key as keyof typeof previous] === next[key as keyof typeof next])) {
      laterSelection = true
    }
  })
  const isCurrent = () => generation === navigationGeneration && !laterSelection
  try {
    // ListTopics 只读取目录元数据，确认结果仍属于原助手；GetTopicTree 检查消息及其活动路径。
    const [topics, tree] = await Promise.all([
      appApi.ListTopics(hit.AssistantID),
      appApi.GetTopicTree(hit.TopicID),
    ])
    if (!isCurrent() || !sameLocation()) {
      throw new Error('聊天位置已改变，请重新选择搜索结果')
    }
    if (!topics.some((topic) => topic.ID === hit.TopicID && topic.AssistantID === hit.AssistantID) ||
        tree.TopicID !== hit.TopicID) {
      throw new Error('助手或话题已被删除，无法打开这条消息')
    }
    const node = tree.Nodes.find((item) => item.ID === hit.MessageID)
    if (!node) throw new Error('消息已被删除，无法打开搜索结果')

    const originalActiveNodeId = tree.ActiveNodeID
    const expectedActiveNodeId = node.OnActivePath ? null : branchLeaf(tree, hit.MessageID)
    const chat = useChatStore.getState()
    let switchAttempted = false
    let switched = false
    let locationWritten = false
    let originalChatTopicId = chat.activeTopicId
    try {
      if (!node.OnActivePath) {
        if (chat.sessions[hit.TopicID]?.generating || chat.runningTopicIds.includes(hit.TopicID)) {
          throw new Error('该话题正在生成回复，请稍后再切换分支')
        }
        if (!isCurrent() || !sameLocation()) throw new Error('聊天位置已改变，请重新选择搜索结果')
        switchAttempted = true
        await appApi.SwitchToBranch(hit.TopicID, hit.MessageID)
        switched = true
        if (!isCurrent() || !sameLocation()) throw new Error('聊天位置已改变，请重新选择搜索结果')
      }

      // 两项选择同步更新，避免 selectAssistant 的异步 loadTopics 把目标话题改成第一条。
      originalChatTopicId = useChatStore.getState().activeTopicId
      locationWritten = true
      ownUiWrite = true
      try {
        useUiStore.getState().selectChatLocation(hit.AssistantID, hit.TopicID)
      } finally {
        ownUiWrite = false
      }
      if (!isCurrent() || locationOf(useUiStore.getState()) !== targetLocation) {
        throw new Error('聊天位置已改变，请重新选择搜索结果')
      }
      chat.setTopic(hit.TopicID)
      const before = useChatStore.getState().sessions[hit.TopicID]?.messages
      if (useChatStore.getState().sessions[hit.TopicID]?.generating) {
        if (!before?.some((message) => message.ID === hit.MessageID)) {
          throw new Error('该话题正在生成回复，请稍后再定位此消息')
        }
      } else {
        await useChatStore.getState().refresh()
      }
      if (!isCurrent() || locationOf(useUiStore.getState()) !== targetLocation ||
          useChatStore.getState().activeTopicId !== hit.TopicID) {
        throw new Error('聊天位置已改变，请重新选择搜索结果')
      }
      const after = useChatStore.getState().sessions[hit.TopicID]?.messages
      if (!after?.some((message) => message.ID === hit.MessageID) ||
          (before === after && !useChatStore.getState().sessions[hit.TopicID]?.generating)) {
        throw new Error('消息已删除或加载失败，未能在当前分支中定位')
      }
    } catch (error) {
      if (!switchAttempted && !locationWritten) throw error
      const reason = error instanceof Error ? error.message : String(error)
      if (switchAttempted && !switched) throw new Error(`${reason}；目标话题分支可能已切换，请检查后重试`)

      let restored = false
      if (switched && isCurrent() && originalActiveNodeId && expectedActiveNodeId &&
          originalActiveNodeId !== expectedActiveNodeId) {
        try {
          const currentTree = await appApi.GetTopicTree(hit.TopicID)
          // 只在活动末端仍是本次预计写入的叶子、原节点也未删除时回滚，避免覆盖后来切换的分支。
          if (isCurrent() && currentTree.TopicID === hit.TopicID &&
              currentTree.ActiveNodeID === expectedActiveNodeId &&
              currentTree.Nodes.some((item) => item.ID === originalActiveNodeId) &&
              currentTree.Nodes.some((item) => item.ID === hit.MessageID && item.OnActivePath) &&
              !useChatStore.getState().sessions[hit.TopicID]?.generating &&
              !useChatStore.getState().runningTopicIds.includes(hit.TopicID)) {
            await appApi.SetActiveNode(hit.TopicID, originalActiveNodeId)
            restored = isCurrent()
          }
        } catch {
          // 读树或回滚失败时保留原始定位错误；不能假定活动分支已恢复。
        }
      }
      if (restored && isCurrent() && locationOf(useUiStore.getState()) === targetLocation &&
          useChatStore.getState().activeTopicId === hit.TopicID) {
        // 回滚后先刷新目标话题缓存，避免下次切回时复用切换前的消息。
        try {
          await useChatStore.getState().refresh()
        } catch {
          // 缓存刷新失败不改变持久化回滚结果。
        }
      }
      // 刷新期间也可能发生新选择，不能再断言回滚结果仍是当前分支。
      restored = restored && isCurrent()
      let locationRestored = false
      if (locationWritten && (!switched || restored) && isCurrent() &&
          locationOf(useUiStore.getState()) === targetLocation &&
          [hit.TopicID, originalChatTopicId].includes(useChatStore.getState().activeTopicId)) {
        ownUiWrite = true
        try {
          useUiStore.getState().selectChatLocation(initial.activeAssistantId, initial.activeTopicId)
          useUiStore.getState().setMainView(initial.mainView)
          useChatStore.getState().setTopic(originalChatTopicId)
          locationRestored = isCurrent() && sameLocation() &&
            useChatStore.getState().activeTopicId === originalChatTopicId
        } catch {
          // 不能声称 UI 已恢复；下方错误会说明当前选择需要检查。
        } finally {
          ownUiWrite = false
        }
      }
      const branchStatus = switched
        ? restored ? '目标话题的活动分支已恢复，消息若未更新请重新加载'
          : '目标话题分支可能已切换，无法确认已恢复'
        : '活动分支未切换'
      const locationStatus = !locationWritten ? '请重新选择搜索结果' : locationRestored
        ? '原聊天位置已恢复，请重新选择搜索结果'
        : '原聊天位置未自动恢复，请检查当前选择'
      throw new Error(`${reason}；${branchStatus}；${locationStatus}`)
    }
  } finally {
    unsubscribe()
  }
  const request = { topicId: hit.TopicID, messageId: hit.MessageID, sequence: ++focusSequence }
  publishFocus(request)
  // 组件切换/异常渲染时也不能让待定位状态永久阻断 MessageList 的贴底逻辑。
  window.setTimeout(() => clearChatSearchFocus(request), 5000)
}
