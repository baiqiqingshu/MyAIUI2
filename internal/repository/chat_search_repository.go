package repository

import (
	"context"
	"encoding/json"
	"strings"
	"unicode/utf8"
)

// ChatHistoryHit 只包含用于展示和定位的字段，不返回消息正文或其它敏感数据。
type ChatHistoryHit struct {
	AssistantID, AssistantName, TopicID, TopicTitle, MessageID, Role, Snippet string
	CreatedAt                                                                 int64
}

// SearchChatHistory 按消息时间/id 稳定排序后逐行提取正文，不依赖活动分支及话题树上限。
// offset/limit 只计算命中的消息；多读一个命中以判断 HasMore。
func (r *MessageRepo) SearchChatHistory(query string, offset, limit int) ([]ChatHistoryHit, bool, error) {
	rows, err := r.db.SQL().QueryContext(context.Background(), `
		SELECT a.id, a.name, t.id, t.title, m.id, m.role, m.parts_json, m.created_at
		FROM messages AS m
		JOIN topics AS t ON t.id = m.topic_id
		JOIN assistants AS a ON a.id = t.assistant_id
		ORDER BY m.created_at DESC, m.id DESC`)
	if err != nil {
		return nil, false, err
	}
	defer rows.Close()

	lowerQuery := strings.ToLower(query)
	hits := make([]ChatHistoryHit, 0, limit)
	for rows.Next() {
		var hit ChatHistoryHit
		var partsJSON string
		if err := rows.Scan(&hit.AssistantID, &hit.AssistantName, &hit.TopicID, &hit.TopicTitle,
			&hit.MessageID, &hit.Role, &partsJSON, &hit.CreatedAt); err != nil {
			return nil, false, err
		}
		body := chatHistoryText(partsJSON)
		folded := strings.ToLower(body)
		match := strings.Index(folded, lowerQuery)
		if match < 0 {
			continue
		}
		if offset > 0 {
			offset--
			continue
		}
		if len(hits) == limit {
			return hits, true, nil
		}
		hit.Snippet = chatHistorySnippet(body, utf8.RuneCountInString(folded[:match]))
		hits = append(hits, hit)
	}
	if err := rows.Err(); err != nil {
		return nil, false, err
	}
	return hits, false, nil
}

// 仅接受 type=text 的 text 字段；绝不对原始 JSON（含图片、链接、错误和密钥）做匹配。
func chatHistoryText(partsJSON string) string {
	var parts []json.RawMessage
	if err := json.Unmarshal([]byte(partsJSON), &parts); err != nil {
		return ""
	}
	var text strings.Builder
	for _, raw := range parts {
		var part map[string]json.RawMessage
		if err := json.Unmarshal(raw, &part); err != nil {
			continue
		}
		var kind string
		if err := json.Unmarshal(part["type"], &kind); err != nil || kind != "text" {
			continue
		}
		var value string
		if err := json.Unmarshal(part["text"], &value); err == nil {
			text.WriteString(value)
		}
	}
	return text.String()
}

// 最多 160 个 Unicode 字符；在命中前保留少量上下文，避免长消息只显示开头。
func chatHistorySnippet(body string, matchRune int) string {
	const maxRunes = 160
	runes := []rune(body)
	start := max(0, matchRune-40)
	end := min(len(runes), start+maxRunes-2) // 为两侧省略号预留位置
	snippet := strings.Join(strings.Fields(string(runes[start:end])), " ")
	if start > 0 {
		snippet = "…" + snippet
	}
	if end < len(runes) {
		snippet += "…"
	}
	return snippet
}
