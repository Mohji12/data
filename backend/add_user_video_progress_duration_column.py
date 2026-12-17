"""Add duration_seconds to user_video_progress for continue-watching completion rules."""

from sqlalchemy import text

from app.db import engine


def add_user_video_progress_duration_column() -> None:
    with engine.connect() as conn:
        result = conn.execute(
            text(
                """
                SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = 'user_video_progress'
                  AND COLUMN_NAME = 'duration_seconds'
                """
            )
        )
        if int(result.scalar() or 0) > 0:
            print("Column user_video_progress.duration_seconds already exists.")
            return
        print("Adding user_video_progress.duration_seconds ...")
        conn.execute(
            text("ALTER TABLE user_video_progress ADD COLUMN duration_seconds DOUBLE NULL")
        )
        conn.commit()
        print("Column added successfully.")


if __name__ == "__main__":
    add_user_video_progress_duration_column()