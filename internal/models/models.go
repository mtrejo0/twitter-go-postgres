package models

import "time"

type User struct {
	ID        int64     `json:"id"`
	Username  string    `json:"username"`
	CreatedAt time.Time `json:"created_at"`
}

type AuthRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type QuotedTweet struct {
	ID       int64  `json:"id"`
	Username string `json:"username"`
	Body     string `json:"body"`
}

type Tweet struct {
	ID            int64        `json:"id"`
	UserID        int64        `json:"user_id"`
	Username      string       `json:"username"`
	Body          string       `json:"body"`
	QuoteOfID     *int64       `json:"quote_of_id,omitempty"`
	Quoted        *QuotedTweet `json:"quoted,omitempty"`
	LikeCount     int64        `json:"like_count"`
	CommentCount  int64        `json:"comment_count"`
	RetweetCount  int64        `json:"retweet_count"`
	LikedByMe     bool         `json:"liked_by_me"`
	RetweetedByMe bool         `json:"retweeted_by_me"`
	RetweetedBy   string       `json:"retweeted_by,omitempty"`
	CreatedAt     time.Time    `json:"created_at"`
}

type CreateTweetRequest struct {
	Body      string `json:"body"`
	QuoteOfID *int64 `json:"quote_of_id"`
}

type Comment struct {
	ID        int64     `json:"id"`
	TweetID   int64     `json:"tweet_id"`
	UserID    int64     `json:"user_id"`
	Username  string    `json:"username"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"created_at"`
}

type CreateCommentRequest struct {
	Body string `json:"body"`
}

type LikeResponse struct {
	Liked     bool  `json:"liked"`
	LikeCount int64 `json:"like_count"`
}

type RetweetResponse struct {
	Retweeted    bool  `json:"retweeted"`
	RetweetCount int64 `json:"retweet_count"`
}
