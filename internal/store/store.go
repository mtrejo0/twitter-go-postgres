package store

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/mtrejo0/twitter-go-postgres/internal/models"
	"golang.org/x/crypto/bcrypt"
)

var (
	ErrNotFound     = errors.New("not found")
	ErrConflict     = errors.New("conflict")
	ErrUnauthorized = errors.New("unauthorized")
	ErrInvalidAuth  = errors.New("invalid credentials")
	ErrInvalidTweet = errors.New("invalid tweet")
	ErrInvalidComment = errors.New("invalid comment")
)

type Store struct {
	pool *pgxpool.Pool
}

func New(ctx context.Context, databaseURL string) (*Store, error) {
	cfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, fmt.Errorf("parse database url: %w", err)
	}
	cfg.MaxConns = 5
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("connect: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping: %w", err)
	}
	return &Store{pool: pool}, nil
}

func (s *Store) Close() { s.pool.Close() }

func (s *Store) Migrate(ctx context.Context, path string) error {
	info, err := os.Stat(path)
	if err != nil {
		return fmt.Errorf("stat migration path: %w", err)
	}
	var files []string
	if info.IsDir() {
		entries, err := os.ReadDir(path)
		if err != nil {
			return err
		}
		for _, entry := range entries {
			if !entry.IsDir() && strings.HasSuffix(entry.Name(), ".sql") {
				files = append(files, filepath.Join(path, entry.Name()))
			}
		}
		sort.Strings(files)
	} else {
		files = []string{path}
	}

	if _, err := s.pool.Exec(ctx, `
		CREATE TABLE IF NOT EXISTS schema_migrations (
			filename TEXT PRIMARY KEY,
			applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		)`); err != nil {
		return err
	}

	for _, file := range files {
		name := filepath.Base(file)
		var exists bool
		if err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE filename=$1)`, name).Scan(&exists); err != nil {
			return err
		}
		if exists {
			continue
		}
		sqlBytes, err := os.ReadFile(file)
		if err != nil {
			return err
		}
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, string(sqlBytes)); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("run migration %s: %w", name, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO schema_migrations (filename) VALUES ($1)`, name); err != nil {
			_ = tx.Rollback(ctx)
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) CreateUser(ctx context.Context, username, password string) (models.User, error) {
	username = strings.TrimSpace(username)
	if len(username) < 3 || len(username) > 32 {
		return models.User{}, fmt.Errorf("%w: username must be 3-32 characters", ErrInvalidAuth)
	}
	if len(password) < 6 {
		return models.User{}, fmt.Errorf("%w: password must be at least 6 characters", ErrInvalidAuth)
	}
	for _, r := range username {
		ok := (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '_' || r == '-'
		if !ok {
			return models.User{}, fmt.Errorf("%w: username may only use letters, numbers, _ and -", ErrInvalidAuth)
		}
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return models.User{}, err
	}
	var user models.User
	err = s.pool.QueryRow(ctx, `
		INSERT INTO users (username, password_hash)
		VALUES ($1, $2)
		RETURNING id, username, created_at
	`, username, string(hash)).Scan(&user.ID, &user.Username, &user.CreatedAt)
	if err != nil {
		if strings.Contains(err.Error(), "unique") || strings.Contains(err.Error(), "duplicate") {
			return models.User{}, ErrConflict
		}
		return models.User{}, err
	}
	return user, nil
}

func (s *Store) Authenticate(ctx context.Context, username, password string) (models.User, error) {
	var user models.User
	var hash string
	err := s.pool.QueryRow(ctx, `
		SELECT id, username, password_hash, created_at
		FROM users WHERE lower(username)=lower($1)
	`, strings.TrimSpace(username)).Scan(&user.ID, &user.Username, &hash, &user.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return models.User{}, ErrInvalidAuth
	}
	if err != nil {
		return models.User{}, err
	}
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)); err != nil {
		return models.User{}, ErrInvalidAuth
	}
	return user, nil
}

func (s *Store) CreateSession(ctx context.Context, userID int64, token string, ttl time.Duration) error {
	_, err := s.pool.Exec(ctx, `
		INSERT INTO sessions (token, user_id, expires_at)
		VALUES ($1, $2, $3)
	`, token, userID, time.Now().UTC().Add(ttl))
	return err
}

func (s *Store) DeleteSession(ctx context.Context, token string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE token=$1`, token)
	return err
}

func (s *Store) UserBySession(ctx context.Context, token string) (models.User, error) {
	if token == "" {
		return models.User{}, ErrUnauthorized
	}
	var user models.User
	err := s.pool.QueryRow(ctx, `
		SELECT u.id, u.username, u.created_at
		FROM sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.token=$1 AND s.expires_at > NOW()
	`, token).Scan(&user.ID, &user.Username, &user.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return models.User{}, ErrUnauthorized
	}
	return user, err
}

func (s *Store) ListTweets(ctx context.Context, viewerID int64) ([]models.Tweet, error) {
	rows, err := s.pool.Query(ctx, `
		WITH feed AS (
			SELECT
				t.id, t.user_id, u.username, t.body, t.quote_of_id, t.created_at AS original_created_at,
				COALESCE(q.id, 0) AS quoted_id, COALESCE(qu.username, '') AS quoted_user, COALESCE(q.body, '') AS quoted_body,
				(SELECT COUNT(*) FROM likes l WHERE l.tweet_id = t.id) AS like_count,
				(SELECT COUNT(*) FROM comments c WHERE c.tweet_id = t.id) AS comment_count,
				(SELECT COUNT(*) FROM retweets r2 WHERE r2.tweet_id = t.id) AS retweet_count,
				EXISTS(SELECT 1 FROM likes l WHERE l.tweet_id = t.id AND l.user_id = $1) AS liked_by_me,
				EXISTS(SELECT 1 FROM retweets r3 WHERE r3.tweet_id = t.id AND r3.user_id = $1) AS retweeted_by_me,
				''::text AS retweeted_by,
				t.created_at AS sort_at,
				t.id AS sort_id
			FROM tweets t
			JOIN users u ON u.id = t.user_id
			LEFT JOIN tweets q ON q.id = t.quote_of_id
			LEFT JOIN users qu ON qu.id = q.user_id

			UNION ALL

			SELECT
				t.id, t.user_id, u.username, t.body, t.quote_of_id, t.created_at AS original_created_at,
				COALESCE(q.id, 0) AS quoted_id, COALESCE(qu.username, '') AS quoted_user, COALESCE(q.body, '') AS quoted_body,
				(SELECT COUNT(*) FROM likes l WHERE l.tweet_id = t.id) AS like_count,
				(SELECT COUNT(*) FROM comments c WHERE c.tweet_id = t.id) AS comment_count,
				(SELECT COUNT(*) FROM retweets r2 WHERE r2.tweet_id = t.id) AS retweet_count,
				EXISTS(SELECT 1 FROM likes l WHERE l.tweet_id = t.id AND l.user_id = $1) AS liked_by_me,
				EXISTS(SELECT 1 FROM retweets r3 WHERE r3.tweet_id = t.id AND r3.user_id = $1) AS retweeted_by_me,
				ru.username AS retweeted_by,
				r.created_at AS sort_at,
				t.id AS sort_id
			FROM retweets r
			JOIN tweets t ON t.id = r.tweet_id
			JOIN users u ON u.id = t.user_id
			JOIN users ru ON ru.id = r.user_id
			LEFT JOIN tweets q ON q.id = t.quote_of_id
			LEFT JOIN users qu ON qu.id = q.user_id
		)
		SELECT
			id, user_id, username, body, quote_of_id, original_created_at,
			quoted_id, quoted_user, quoted_body,
			like_count, comment_count, retweet_count, liked_by_me, retweeted_by_me, retweeted_by
		FROM feed
		ORDER BY sort_at DESC, sort_id DESC
		LIMIT 100
	`, viewerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	tweets := make([]models.Tweet, 0)
	for rows.Next() {
		tweet, err := scanTweet(rows)
		if err != nil {
			return nil, err
		}
		tweets = append(tweets, tweet)
	}
	return tweets, rows.Err()
}

func (s *Store) GetTweet(ctx context.Context, id, viewerID int64) (models.Tweet, error) {
	row := s.pool.QueryRow(ctx, `
		SELECT
			t.id, t.user_id, u.username, t.body, t.quote_of_id, t.created_at,
			COALESCE(q.id, 0), COALESCE(qu.username, ''), COALESCE(q.body, ''),
			(SELECT COUNT(*) FROM likes l WHERE l.tweet_id = t.id) AS like_count,
			(SELECT COUNT(*) FROM comments c WHERE c.tweet_id = t.id) AS comment_count,
			(SELECT COUNT(*) FROM retweets r WHERE r.tweet_id = t.id) AS retweet_count,
			EXISTS(SELECT 1 FROM likes l WHERE l.tweet_id = t.id AND l.user_id = $2) AS liked_by_me,
			EXISTS(SELECT 1 FROM retweets r WHERE r.tweet_id = t.id AND r.user_id = $2) AS retweeted_by_me,
			''::text AS retweeted_by
		FROM tweets t
		JOIN users u ON u.id = t.user_id
		LEFT JOIN tweets q ON q.id = t.quote_of_id
		LEFT JOIN users qu ON qu.id = q.user_id
		WHERE t.id = $1
	`, id, viewerID)
	tweet, err := scanTweet(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return models.Tweet{}, ErrNotFound
	}
	return tweet, err
}

type scannable interface {
	Scan(dest ...any) error
}

func scanTweet(row scannable) (models.Tweet, error) {
	var (
		tweet       models.Tweet
		quoteOfID   *int64
		quotedID    int64
		quotedUser  string
		quotedBody  string
		retweetedBy string
	)
	err := row.Scan(
		&tweet.ID, &tweet.UserID, &tweet.Username, &tweet.Body, &quoteOfID, &tweet.CreatedAt,
		&quotedID, &quotedUser, &quotedBody,
		&tweet.LikeCount, &tweet.CommentCount, &tweet.RetweetCount, &tweet.LikedByMe, &tweet.RetweetedByMe, &retweetedBy,
	)
	if err != nil {
		return models.Tweet{}, err
	}
	tweet.QuoteOfID = quoteOfID
	tweet.RetweetedBy = retweetedBy
	if quotedID > 0 {
		tweet.Quoted = &models.QuotedTweet{ID: quotedID, Username: quotedUser, Body: quotedBody}
	}
	return tweet, nil
}

func (s *Store) CreateTweet(ctx context.Context, userID int64, req models.CreateTweetRequest) (models.Tweet, error) {
	body := strings.TrimSpace(req.Body)
	if utf8.RuneCountInString(body) > 280 {
		return models.Tweet{}, ErrInvalidTweet
	}
	if body == "" && req.QuoteOfID == nil {
		return models.Tweet{}, ErrInvalidTweet
	}
	if req.QuoteOfID != nil {
		var exists bool
		if err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM tweets WHERE id=$1)`, *req.QuoteOfID).Scan(&exists); err != nil {
			return models.Tweet{}, err
		}
		if !exists {
			return models.Tweet{}, ErrNotFound
		}
	}

	var id int64
	err := s.pool.QueryRow(ctx, `
		INSERT INTO tweets (user_id, body, quote_of_id)
		VALUES ($1, $2, $3)
		RETURNING id
	`, userID, body, req.QuoteOfID).Scan(&id)
	if err != nil {
		return models.Tweet{}, err
	}
	return s.GetTweet(ctx, id, userID)
}

func (s *Store) ToggleLike(ctx context.Context, userID, tweetID int64) (models.LikeResponse, error) {
	var exists bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM tweets WHERE id=$1)`, tweetID).Scan(&exists); err != nil {
		return models.LikeResponse{}, err
	}
	if !exists {
		return models.LikeResponse{}, ErrNotFound
	}

	tag, err := s.pool.Exec(ctx, `DELETE FROM likes WHERE user_id=$1 AND tweet_id=$2`, userID, tweetID)
	if err != nil {
		return models.LikeResponse{}, err
	}
	liked := false
	if tag.RowsAffected() == 0 {
		if _, err := s.pool.Exec(ctx, `INSERT INTO likes (user_id, tweet_id) VALUES ($1, $2)`, userID, tweetID); err != nil {
			return models.LikeResponse{}, err
		}
		liked = true
	}
	var count int64
	if err := s.pool.QueryRow(ctx, `SELECT COUNT(*) FROM likes WHERE tweet_id=$1`, tweetID).Scan(&count); err != nil {
		return models.LikeResponse{}, err
	}
	return models.LikeResponse{Liked: liked, LikeCount: count}, nil
}

func (s *Store) ToggleRetweet(ctx context.Context, userID, tweetID int64) (models.RetweetResponse, error) {
	var exists bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM tweets WHERE id=$1)`, tweetID).Scan(&exists); err != nil {
		return models.RetweetResponse{}, err
	}
	if !exists {
		return models.RetweetResponse{}, ErrNotFound
	}

	tag, err := s.pool.Exec(ctx, `DELETE FROM retweets WHERE user_id=$1 AND tweet_id=$2`, userID, tweetID)
	if err != nil {
		return models.RetweetResponse{}, err
	}
	retweeted := false
	if tag.RowsAffected() == 0 {
		if _, err := s.pool.Exec(ctx, `INSERT INTO retweets (user_id, tweet_id) VALUES ($1, $2)`, userID, tweetID); err != nil {
			return models.RetweetResponse{}, err
		}
		retweeted = true
	}
	var count int64
	if err := s.pool.QueryRow(ctx, `SELECT COUNT(*) FROM retweets WHERE tweet_id=$1`, tweetID).Scan(&count); err != nil {
		return models.RetweetResponse{}, err
	}
	return models.RetweetResponse{Retweeted: retweeted, RetweetCount: count}, nil
}

func (s *Store) ListComments(ctx context.Context, tweetID int64) ([]models.Comment, error) {
	var exists bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM tweets WHERE id=$1)`, tweetID).Scan(&exists); err != nil {
		return nil, err
	}
	if !exists {
		return nil, ErrNotFound
	}
	rows, err := s.pool.Query(ctx, `
		SELECT c.id, c.tweet_id, c.user_id, u.username, c.body, c.created_at
		FROM comments c
		JOIN users u ON u.id = c.user_id
		WHERE c.tweet_id = $1
		ORDER BY c.created_at ASC, c.id ASC
	`, tweetID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	comments := make([]models.Comment, 0)
	for rows.Next() {
		var c models.Comment
		if err := rows.Scan(&c.ID, &c.TweetID, &c.UserID, &c.Username, &c.Body, &c.CreatedAt); err != nil {
			return nil, err
		}
		comments = append(comments, c)
	}
	return comments, rows.Err()
}

func (s *Store) CreateComment(ctx context.Context, userID, tweetID int64, body string) (models.Comment, error) {
	body = strings.TrimSpace(body)
	if body == "" || utf8.RuneCountInString(body) > 280 {
		return models.Comment{}, ErrInvalidComment
	}
	var exists bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM tweets WHERE id=$1)`, tweetID).Scan(&exists); err != nil {
		return models.Comment{}, err
	}
	if !exists {
		return models.Comment{}, ErrNotFound
	}
	var c models.Comment
	err := s.pool.QueryRow(ctx, `
		INSERT INTO comments (tweet_id, user_id, body)
		VALUES ($1, $2, $3)
		RETURNING id, tweet_id, user_id, body, created_at
	`, tweetID, userID, body).Scan(&c.ID, &c.TweetID, &c.UserID, &c.Body, &c.CreatedAt)
	if err != nil {
		return models.Comment{}, err
	}
	if err := s.pool.QueryRow(ctx, `SELECT username FROM users WHERE id=$1`, userID).Scan(&c.Username); err != nil {
		return models.Comment{}, err
	}
	return c, nil
}
