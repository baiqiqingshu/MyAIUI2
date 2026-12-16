import { useEffect, useRef, useState, type ReactElement } from 'react'
import { GitBranch, ListChecks, Maximize2, Minimize2, PlugZap } from 'lucide-react'
import clsx from 'clsx'
import { Button, EmptyState, IconButton, Modal } from '../../components/ui'
import { AssistantAvatar } from '../../components/icons/AssistantAvatar'
import { selectUsableModels, useUiStore } from '../../app/uiStore'
import { useLayoutStore } from '../../app/layoutStore'
import { copyToClipboard, EMPTY_SESSION, isCloudTurnMessage, useChatStore } from './chatStore'
import { collectSubtreeIds } from '../../domain/message'
import { MessageList } from './MessageList'
import { MessageDots } from './MessageDots'
import { TextComposer } from './TextComposer'
import { BranchPanel } from '../branches/BranchPanel'
import './chat.css'

/* 单一对话工作台：顶栏（助手/话题）+ 消息列表 + 纯文本输入器。 */
export function ChatWorkspace(): ReactElement {
  const assistants = useUiStore((s) => s.assistants)
  const topics = useUiStore((s) => s.topics)
  const providers = useUiStore((s) => s.providers)
  const models = useUiStore((s) => s.models)
  const activeAssistantId = useUiStore((s) => s.activeAssistantId)
  const activeTopicId = useUiStore((s) => s.activeTopicId)
  const setMainView = useUiStore((s) => s.setMainView)

  // 当前话题的会话：生成中的话题切走再切回时，stream/generating 原样保留。
  const session = useChatStore((s) => s.sessions[s.activeTopicId] ?? EMPTY_SESSION)
  const { messages, tree, loading, generating, stream } = session
  const setTopic = useChatStore((s) => s.setTopic)
  const send = useChatStore((s) => s.send)
  const regenerate = useChatStore((s) => s.regenerate)
  const editAndResend = useChatStore((s) => s.editAndResend)
  const deleteMessages = useChatStore((s) => s.deleteMessages)
  // 布局偏好：消息列铺满宽度开关（layoutStore 持久化，仅 UI 偏好）
  const chatFullWidth = useLayoutStore((s) => s.chatFullWidth)
  const setChatFullWidth = useLayoutStore((s) => s.setChatFullWidth)

  const assistant = assistants.find((a) => a.ID === activeAssistantId)
  const topic = topics.find((t) => t.ID === activeTopicId)
  // 普通对话、重新生成与显式检索归纳都需要当前助手绑定可用模型。
  const hasUsableModel = selectUsableModels(models, providers).length > 0
  const hasEnabledProvider = providers.some((p) => p.Enabled)

  const [draft, setDraft] = useState('')
  const [branchOpen, setBranchOpen] = useState(false)
  const [cloudEnabled, setCloudEnabled] = useState(false)
  const [confirmCloud, setConfirmCloud] = useState(false)
  const [publicQuery, setPublicQuery] = useState('')
  const [confirming, setConfirming] = useState(false)
  /* 批量管理态：勾选集合为「行首勾选 = 连带后代」展开后的 id 并集（含不可见分支节点）。 */
  const [selectMode, setSelectMode] = useState(false)
  const [checkedSet, setCheckedSet] = useState<ReadonlySet<string>>(() => new Set<string>())
  /* 消息滚动容器：同时交给 MessageList（贴底）与 MessageDots（观察/定位）。 */
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setTopic(activeTopicId)
  }, [activeTopicId, setTopic])

  useEffect(() => {
    setDraft('')
    setConfirmCloud(false)
    setPublicQuery('')
    setSelectMode(false)
    setCheckedSet(new Set())
  }, [activeTopicId])

  useEffect(() => {
    setCloudEnabled(false)
  }, [assistant?.ID])

  const queryValid = publicQuery.trim().length > 0 && publicQuery.trim().length <= 500 &&
    !/[\u0000-\u001f\u007f]/.test(publicQuery.trim())
  const closeCloudConfirm = () => {
    if (confirming) return
    setConfirmCloud(false)
    setPublicQuery('')
  }
  const submitCloud = async () => {
    if (confirming || !queryValid) return
    if (generating || !cloudEnabled || window.go || !activeTopicId) {
      closeCloudConfirm()
      return
    }
    setConfirming(true)
    try {
      const started = await send(publicQuery.trim(), true)
      if (started) {
        // A topic switch or new typing during StartCloudTurn must not erase that topic's draft.
        if (useUiStore.getState().activeTopicId === activeTopicId) {
          setDraft((current) => current.trim() === draft.trim() ? '' : current)
        }
        setConfirmCloud(false)
        setPublicQuery('')
      }
    } finally {
      setConfirming(false)
    }
  }

  const openProviders = () => setMainView('models')
  const providerGuide = !hasUsableModel

  /* 勾选某条 = 连带勾选它的全部后代（按 tree.Nodes 的 ParentID 递归；
     tree 缺失时 collectSubtreeIds 退化为只含本行）。 */
  const toggleCheck = (id: string) => {
    const ids = collectSubtreeIds(tree?.Nodes, id)
    setCheckedSet((prev) => {
      const next = new Set(prev)
      if (prev.has(id)) ids.forEach((sub) => next.delete(sub))
      else ids.forEach((sub) => next.add(sub))
      return next
    })
  }

  const exitSelectMode = () => {
    setSelectMode(false)
    setCheckedSet(new Set())
  }

  // 流式行不可勾选：正在生成中的消息与流式占位行不参与「全选」。
  const checkableIds = messages
    .filter((m) => m.ID !== stream?.messageId && m.Status !== 'streaming')
    .map((m) => m.ID)
  const allChecked = checkableIds.length > 0 && checkableIds.every((id) => checkedSet.has(id))

  const toggleCheckAll = () => {
    if (allChecked) {
      setCheckedSet(new Set())
      return
    }
    const next = new Set<string>()
    for (const id of checkableIds) {
      for (const sub of collectSubtreeIds(tree?.Nodes, id)) next.add(sub)
    }
    setCheckedSet(next)
  }

  const deleteChecked = () => {
    const ids = Array.from(checkedSet)
    if (ids.length === 0) return
    exitSelectMode()
    void deleteMessages(ids)
  }

  return (
    <div className={clsx('chat', chatFullWidth && 'chat--full')}>
      <header className="chat-header">
        <AssistantAvatar value={assistant?.Emoji ?? ''} size={26} />
        <div className="chat-header__meta">
          <div className="chat-header__name">{assistant?.Name || '未选择助手'}</div>
          <div className="chat-header__topic" title={topic?.Title}>
            {topic?.Title || '未选择话题'}
          </div>
        </div>
        <div className="chat-header__actions">
          <IconButton
            title={chatFullWidth ? '默认宽度' : '铺满宽度'}
            active={chatFullWidth}
            onClick={() => setChatFullWidth(!chatFullWidth)}
          >
            {chatFullWidth ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </IconButton>
          <IconButton
            title={selectMode ? '退出消息管理' : '管理消息'}
            active={selectMode}
            disabled={!activeTopicId || messages.length === 0}
            onClick={() => {
              if (selectMode) exitSelectMode()
              else setSelectMode(true)
            }}
          >
            <ListChecks size={15} />
          </IconButton>
          <Button
            size="sm"
            disabled={!activeTopicId}
            title="查看并切换话题内的分支"
            onClick={() => setBranchOpen(true)}
          >
            <span className="chat-header__action-icon">
              <GitBranch size={13} />
            </span>
            <span>分支</span>
            <span className="chat-header__badge">{tree?.Nodes.length ?? 0}</span>
          </Button>
        </div>
      </header>

      <MessageList
        scrollRef={scrollRef}
        messages={messages}
        loading={loading}
        stream={stream}
        canRegenerate={!generating && hasUsableModel}
        onCopy={(text) => {
          void copyToClipboard(text)
        }}
        onRegenerate={(messageId) => {
          const source = messages.find((m) => m.ID === messageId)
          if (source && isCloudTurnMessage(source)) {
            useUiStore.getState().showToast('云端检索不能用普通模型重新生成；请重新确认公开查询', 'info')
            return
          }
          void regenerate(messageId)
        }}
        onEdit={(messageId, text) => editAndResend(messageId, text)}
        editDisabled={generating}
        selectMode={selectMode}
        checkedSet={checkedSet}
        onToggleCheck={toggleCheck}
        empty={
          !activeTopicId ? (
            <EmptyState title="还没有话题" description="在左侧话题栏新建一个话题，然后开始对话。" />
          ) : providerGuide ? (
            <EmptyState
              icon={<PlugZap size={22} />}
              title={providers.length === 0 ? '还没有配置模型服务' : '没有可用的模型'}
              description={
                providers.length === 0
                  ? '添加一个 OpenAI 兼容的模型服务，同步模型后即可开始对话。'
                  : hasEnabledProvider
                    ? '请在模型服务中启用或同步模型。'
                    : '模型服务已停用，请在「模型服务」中重新启用。'
              }
              action={
                <Button variant="primary" onClick={openProviders}>
                  打开模型服务
                </Button>
              }
            />
          ) : (
            <EmptyState
              title={cloudEnabled ? '开始云端检索' : '开始新的对话'}
              description={cloudEnabled
                ? '输入公开问题后确认外发；使用当前文本模型归纳，需先在「模型服务」页配置并开启 TinyFish 联网检索。'
                : '输入问题后按 Enter 发送；需要公开网络资料时可开启「云端检索」。'}
            />
          )
        }
      />

      <MessageDots scrollRef={scrollRef} />

      {providerGuide && activeTopicId && messages.length > 0 ? (
        <div className="chat-notice">
          <span>当前没有可用模型，无法继续发送。</span>
          <Button size="sm" onClick={openProviders}>
            打开模型服务
          </Button>
        </div>
      ) : null}

      {selectMode ? (
        <div className="chat-select-bar">
          <span className="chat-select-bar__count">已选 {checkedSet.size} 条</span>
          <div className="chat-select-bar__actions">
            <Button
              size="sm"
              variant="ghost"
              disabled={checkableIds.length === 0}
              onClick={toggleCheckAll}
            >
              {allChecked ? '取消全选' : '全选'}
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={checkedSet.size === 0}
              title="删除勾选的消息及其后续分支"
              onClick={deleteChecked}
            >
              删除
            </Button>
            <Button size="sm" onClick={exitSelectMode}>
              完成
            </Button>
          </div>
        </div>
      ) : null}

      <TextComposer
        value={draft}
        onChange={setDraft}
        disabled={!activeTopicId}
        modelUnavailable={providerGuide}
        cloudEnabled={cloudEnabled}
        onCloudChange={setCloudEnabled}
        onSend={() => {
          const text = draft.trim()
          if (!text) return
          if (cloudEnabled) {
            setPublicQuery(text)
            setConfirmCloud(true)
            return
          }
          void send(text).then((started) => {
            if (started && useUiStore.getState().activeTopicId === activeTopicId) {
              setDraft((current) => current.trim() === text ? '' : current)
            }
          })
        }}
      />

      <BranchPanel open={branchOpen} onClose={() => setBranchOpen(false)} />
      <Modal
        open={confirmCloud}
        title="确认云端检索"
        onClose={closeCloudConfirm}
        footer={
          <div className="chat-cloud__actions">
            <Button onClick={closeCloudConfirm} disabled={confirming}>取消</Button>
            <Button variant="primary" loading={confirming}
              disabled={!queryValid || generating || !cloudEnabled}
              onClick={() => { void submitCloud() }}>
              确认外发并检索
            </Button>
          </div>
        }
      >
        <div className="chat-cloud">
          <p>仅将下面确认的问题发送到 TinyFish 检索服务；当前文本模型还会收到该问题、最多 5 条搜索摘要、聊天历史与系统提示词，与普通聊天的文本上下文一致。不会附上附件或图片。搜索与模型密钥均留在浏览器本地；服务会产生费用，仅可输入获准外发的公开问题。</p>
          <label className="chat-cloud__field">
            <span>公开查询（可编辑，最多 500 字）</span>
            <textarea
              className="ui-textarea chat-cloud__query"
              value={publicQuery}
              onChange={(event) => setPublicQuery(event.target.value)}
              rows={3}
              maxLength={500}
              autoFocus
              disabled={confirming}
              aria-invalid={!queryValid}
            />
          </label>
          {!queryValid && <p className="chat-cloud__error" role="alert">请填写不超过 500 字的单行公开问题。</p>}
          <p>若尚未配置 TinyFish API Key 或未启用联网检索，请先到「模型服务」页完成设置；检索失败不会改用普通聊天。</p>
        </div>
      </Modal>
    </div>
  )
}
