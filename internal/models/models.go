package models

import "time"

type User struct {
	ID        int64     `json:"id"`
	Username  string    `json:"username"`
	CreatedAt time.Time `json:"created_at"`
}

type Profile struct {
	ID             int64     `json:"id"`
	Username       string    `json:"username"`
	CreatedAt      time.Time `json:"created_at"`
	TweetCount     int64     `json:"tweet_count"`
	RetweetCount   int64     `json:"retweet_count"`
	FollowerCount  int64     `json:"follower_count"`
	FollowingCount int64     `json:"following_count"`
	Following      bool      `json:"following"`
	IsSelf         bool      `json:"is_self"`
	Page           int       `json:"page"`
	Limit          int       `json:"limit"`
	HasMore        bool      `json:"has_more"`
	Tweets         []Tweet   `json:"tweets"`
}

type FollowResponse struct {
	Following      bool  `json:"following"`
	FollowerCount  int64 `json:"follower_count"`
	FollowingCount int64 `json:"following_count"`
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

type FeedResponse struct {
	Page    int     `json:"page"`
	Limit   int     `json:"limit"`
	HasMore bool    `json:"has_more"`
	Tweets  []Tweet `json:"tweets"`
}

type SearchResponse struct {
	Query   string  `json:"query"`
	Kind    string  `json:"kind"` // posts | users
	Page    int     `json:"page"`
	Limit   int     `json:"limit"`
	Total   int64   `json:"total"`
	HasMore bool    `json:"has_more"`
	Tweets  []Tweet `json:"tweets"`
	Users   []User  `json:"users,omitempty"`
}
