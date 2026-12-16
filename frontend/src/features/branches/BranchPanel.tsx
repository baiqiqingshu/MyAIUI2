import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import clsx from 'clsx'
import { Bot, GitBranch, RefreshCw, User } from 'lucide-react'
import { Button, Modal } from '../../components/ui'
import { useUiStore } from '../../app/uiStore'
import { useChatStore } from '../chat/chatStore'
import type { TreeNodeDTO } from '../../domain/dto'
import './branches.css'

export interface BranchPanelProps {
  open: boolean
  onClose: () => void
}

/* 分支管理：把话题内的消息树拍平成可点击的行（父先于子），点击即精确回退/前进。 */

const EMPTY_NODES: TreeNodeDTO[] = []

export function BranchPanel({ open, onClose }: BranchPanelProps) {
  // 分支数据按当前话题的会话取：chatStore.activeTopicId 与 uiStore 同步，用它保证与会话一致。
  const tree = useChatStore((s) => s.sessions[s.activeTopicId]?.tree ?? null)
  const generating = useChatStore((s) => s.sessions[s.activeTopicId]?.generating ?? false)
  const switchActiveNode = useChatStore((s) => s.switchActiveNode)
  const refresh = useChatStore((s) => s.refresh)
  const activeTopicId = useUiStore((s) => s.activeTopicId)

  const nodes = tree?.Nodes ?? EMPTY_NODES

  // 先按父子关系分组，再迭代 DFS：只有父节点有多个后继时才增加一层缩进。
  const rows = useMemo(() => {
    const byId = new Map<string, TreeNodeDTO>()
    const positions = new Map<string, number>()
    const unique: TreeNodeDTO[] = []
    for (const node of nodes) {
      if (!node.ID || byId.has(node.ID)) continue
      byId.set(node.ID, node)
      positions.set(node.ID, unique.length)
      unique.push(node)
    }

    const children = new Map<string, TreeNodeDTO[]>()
    const roots: TreeNodeDTO[] = []
    for (const node of unique) {
      if (!node.ParentID || !byId.has(node.ParentID)) {
        roots.push(node)
      } else {
        const siblings = children.get(node.ParentID)
        if (siblings) siblings.push(node)
        else children.set(node.ParentID, [node])
      }
    }
    // 兄弟沿用后端的版本顺序，同序号（或异常序号）沿用原始输入顺序。
    for (const siblings of children.values()) {
      siblings.sort((a, b) => {
        const aIndex = Number.isSafeInteger(a.SiblingIndex) && a.SiblingIndex > 0
          ? a.SiblingIndex
          : Number.MAX_SAFE_INTEGER
        const bIndex = Number.isSafeInteger(b.SiblingIndex) && b.SiblingIndex > 0
          ? b.SiblingIndex
          : Number.MAX_SAFE_INTEGER
        return aIndex - bIndex || positions.get(a.ID)! - positions.get(b.ID)!
      })
    }

    const result: { node: TreeNodeDTO; level: number }[] = []
    const visited = new Set<string>()
    const visit = (root: TreeNodeDTO) => {
      const stack = [{ node: root, level: 0 }]
      while (stack.length) {
        const { node, level } = stack.pop()!
        if (visited.has(node.ID)) continue
        visited.add(node.ID)
        result.push({ node, level })
        const siblings = children.get(node.ID) ?? []
        const nextLevel = level + (siblings.length > 1 ? 1 : 0)
        for (let i = siblings.length - 1; i >= 0; i--) {
          if (!visited.has(siblings[i].ID)) stack.push({ node: siblings[i], level: nextLevel })
        }
      }
    }
    for (const root of roots) visit(root)
    // 无根的环或断开的异常数据仍展示一次，不会卡在环上。
    for (const node of unique) {
      if (!visited.has(node.ID)) visit(node)
    }
    return result
  }, [nodes])

  const activeRowRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const row = activeRowRef.current
    const scrollArea = row?.closest<HTMLElement>('.ui-modal__body')
    if (!row || !scrollArea) return

    const area = scrollArea.getBoundingClientRect()
    const bounds = row.getBoundingClientRect()
    if (bounds.top < area.top + 8 || bounds.bottom > area.bottom - 8) {
      scrollArea.scrollTop += bounds.top - area.top - (area.height - bounds.height) / 2
    }
    // 深层分叉时将角色图标放到左侧，给预览留出可见空间。
    const role = row.querySelector<HTMLElement>('.branch-row__role')
    const roleLeft = role?.getBoundingClientRect().left
    if (roleLeft !== undefined && (roleLeft < area.left + 12 || roleLeft > area.right - 120)) {
      scrollArea.scrollLeft += roleLeft - area.left - 22
    }
  }, [open, rows, tree?.ActiveNodeID])

  const pick = (node: TreeNodeDTO) => {
    if (generating) {
      useUiStore.getState().showToast('正在生成回复，请稍后再切换分支', 'info')
      return
    }
    void switchActiveNode(node.ID)
  }

  return (
    <Modal
      open={open}
      title="分支管理"
      width={960}
      onClose={onClose}
      footer={
        <div className="branch-panel__foot">
          <span className="branch-panel__hint">点击任意节点即可把当前分支切换到该位置</span>
          <Button
            size="sm"
            disabled={!activeTopicId}
            title="重新加载消息树"
            onClick={() => {
              void refresh()
            }}
          >
            <RefreshCw size={13} />
            <span>刷新</span>
          </Button>
        </div>
      }
    >
      {rows.length === 0 ? (
        <div className="branch-panel__empty">暂无可切换的消息</div>
      ) : (
        <div className="branch-panel">
          {rows.map(({ node, level }) => {
            const empty = node.Preview.trim() === ''
            return (
              <button
                key={node.ID}
                ref={node.IsActive ? activeRowRef : undefined}
                type="button"
                aria-disabled={generating}
                className={clsx('branch-row', node.OnActivePath && 'is-on-path', node.IsActive && 'is-active')}
                style={{ '--branch-indent': `${10 + level * 18}px` } as CSSProperties}
                title="切换到此节点"
                onClick={() => pick(node)}
              >
                <span className="branch-row__role">
                  {node.Role === 'user' ? <User size={13} /> : <Bot size={13} />}
                </span>
                <span className={clsx('branch-row__preview', empty && 'branch-row__preview--empty')}>
                  {empty ? '（空消息）' : node.Preview}
                </span>
                {node.SiblingCount > 1 ? (
                  <span className="branch-badge" title="同一位置的版本">
                    {node.SiblingIndex}/{node.SiblingCount}
                  </span>
                ) : null}
                {node.ChildCount > 1 ? (
                  <span className="branch-badge" title={`该节点有 ${node.ChildCount} 个后续分支`}>
                    <GitBranch size={11} />
                    {node.ChildCount}
                  </span>
                ) : null}
                {node.IsActive ? <span className="branch-badge branch-badge--current">当前</span> : null}
              </button>
            )
          })}
        </div>
      )}
    </Modal>
  )
}
