CREATE TABLE IF NOT EXISTS ts_video_refresh_requests (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 video_id VARCHAR(11) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 actor VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 status VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'pending',
 requested_at DATETIME(3) NOT NULL,
 expires_at DATETIME(3) NOT NULL,
 finished_at DATETIME(3) NULL,
 views BIGINT UNSIGNED NULL,
 active_video_id VARCHAR(11) CHARACTER SET ascii COLLATE ascii_bin AS (CASE WHEN status IN ('pending','fetching') THEN video_id ELSE NULL END) PERSISTENT,
 UNIQUE KEY video_refresh_request_id (request_id),
 UNIQUE KEY video_refresh_active_video (active_video_id),
 KEY video_refresh_video (video_id,id),
 KEY video_refresh_queue (status,expires_at,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
