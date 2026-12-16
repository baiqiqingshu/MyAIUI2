package api

import (
	"errors"
	"strings"

	"myaiui2/internal/repository"
)

const (
	defaultChatHistoryLimit = 30
	maxChatHistoryLimit     = 50
	maxChatHistoryOffset    = 1_000_000_000
)

// SearchChatHistory 在全部助手及话题的所有消息分支中查找持久化文本，不改变当前选择。
func (a *AppAPI) SearchChatHistory(input ChatHistorySearchInputDTO) (ChatHistorySearchResponseDTO, error) {
	if err := a.ready(); err != nil {
		return ChatHistorySearchResponseDTO{}, err
	}
	query := strings.TrimSpace(input.Query)
	if query == "" {
		return ChatHistorySearchResponseDTO{}, errors.New("搜索关键词不能为空")
	}
	if err := validateTextLen("搜索关键词", query, maxQueryLen); err != nil {
		return ChatHistorySearchResponseDTO{}, err
	}
	offset := input.Offset
	if offset < 0 {
		offset = 0
	}
	if offset > maxChatHistoryOffset {
		offset = maxChatHistoryOffset
	}
	limit := input.Limit
	if limit <= 0 {
		limit = defaultChatHistoryLimit
	}
	if limit > maxChatHistoryLimit {
		limit = maxChatHistoryLimit
	}

	hits, hasMore, err := a.messages.SearchChatHistory(query, offset, limit)
	if err != nil {
		return ChatHistorySearchResponseDTO{}, wrapRepoErr("检索聊天记录失败", "", err)
	}
	results := make([]ChatHistoryResultDTO, 0, len(hits))
	for _, hit := range hits {
		results = append(results, chatHistoryResultDTO(hit))
	}
	return ChatHistorySearchResponseDTO{Results: results, HasMore: hasMore}, nil
}

func chatHistoryResultDTO(hit repository.ChatHistoryHit) ChatHistoryResultDTO {
	return ChatHistoryResultDTO{
		AssistantID:   hit.AssistantID,
		AssistantName: hit.AssistantName,
		TopicID:       hit.TopicID,
		TopicTitle:    hit.TopicTitle,
		MessageID:     hit.MessageID,
		Role:          hit.Role,
		Snippet:       hit.Snippet,
		CreatedAt:     hit.CreatedAt,
	}
}
