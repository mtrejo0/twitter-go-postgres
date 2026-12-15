CREATE TABLE IF NOT EXISTS retweets (
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tweet_id   BIGINT NOT NULL REFERENCES tweets(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, tweet_id)
);

CREATE INDEX IF NOT EXISTS retweets_tweet_id_idx ON retweets(tweet_id);
CREATE INDEX IF NOT EXISTS retweets_created_at_idx ON retweets(created_at DESC);
