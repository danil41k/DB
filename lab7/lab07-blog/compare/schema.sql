-- Реляційна схема блогу (еквівалент документної моделі MongoDB) для порівняльного аналізу.
-- Створюється автоматично при першому запуску контейнера postgres.

CREATE TABLE users (
    user_id       INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username      VARCHAR(30)  UNIQUE NOT NULL,
    email         VARCHAR(100) UNIQUE NOT NULL,
    full_name     VARCHAR(80)  NOT NULL,
    password_hash CHAR(64)     NOT NULL,
    role          VARCHAR(20)  NOT NULL CHECK (role IN ('author', 'reader', 'admin')),
    created_at    TIMESTAMP    DEFAULT NOW()
);

CREATE TABLE categories (
    category_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        VARCHAR(50) UNIQUE NOT NULL,
    slug        VARCHAR(50) UNIQUE NOT NULL,
    description TEXT
);

CREATE TABLE posts (
    post_id      INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title        VARCHAR(200) NOT NULL,
    slug         VARCHAR(220) UNIQUE NOT NULL,
    content      TEXT NOT NULL,
    excerpt      TEXT,
    user_id      INT NOT NULL REFERENCES users(user_id),
    category_id  INT NOT NULL REFERENCES categories(category_id),
    status       VARCHAR(20) NOT NULL CHECK (status IN ('draft', 'published', 'archived')),
    views        INT DEFAULT 0,
    likes        INT DEFAULT 0,
    dislikes     INT DEFAULT 0,
    created_at   TIMESTAMP DEFAULT NOW(),
    published_at TIMESTAMP
);

CREATE TABLE tags (
    tag_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name   VARCHAR(50) UNIQUE NOT NULL
);

CREATE TABLE post_tags (
    post_id INT REFERENCES posts(post_id) ON DELETE CASCADE,
    tag_id  INT REFERENCES tags(tag_id),
    PRIMARY KEY (post_id, tag_id)
);

CREATE TABLE comments (
    comment_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    post_id    INT NOT NULL REFERENCES posts(post_id) ON DELETE CASCADE,
    parent_id  INT REFERENCES comments(comment_id),
    user_id    INT NOT NULL REFERENCES users(user_id),
    text       TEXT NOT NULL,
    status     VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    created_at TIMESTAMP DEFAULT NOW()
);

-- Індекси, рівноцінні індексам MongoDB
CREATE INDEX ix_posts_status_date ON posts (status, published_at DESC);
CREATE INDEX ix_posts_user_date   ON posts (user_id, published_at DESC);
CREATE INDEX ix_posts_cat_date    ON posts (category_id, published_at DESC);
CREATE INDEX ix_post_tags_tag     ON post_tags (tag_id, post_id);
CREATE INDEX ix_comments_post     ON comments (post_id);
CREATE INDEX ix_comments_status   ON comments (status) WHERE status = 'pending';
CREATE INDEX ix_posts_fts ON posts USING GIN (to_tsvector('simple', title || ' ' || content));
