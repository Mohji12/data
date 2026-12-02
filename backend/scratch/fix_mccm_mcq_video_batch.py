import pymysql

conn = pymysql.connect(
    host='16.171.69.143',
    port=3306,
    user='appuser',
    password='Newpassword123#',
    database='admin_CriticalCareClasses',
    connect_timeout=10,
)
cur = conn.cursor()

# Get all MCCM MCQ folder IDs (743-768)
cur.execute("""
    SELECT id FROM folder_master
    WHERE batch LIKE %s AND name LIKE %s
""", ('%MCCM%', '%MCQ%'))
mccm_folder_ids = [r[0] for r in cur.fetchall()]

print(f"Found {len(mccm_folder_ids)} MCCM MCQ folders")

# Update all videos in these folders to add MCCM batch
updated_count = 0
for folder_id in mccm_folder_ids:
    # Get videos in this folder
    cur.execute("""
        SELECT id, batch FROM videos
        WHERE FIND_IN_SET(%s, folder) > 0
    """, (folder_id,))
    videos = cur.fetchall()

    for video_id, current_batch in videos:
        # Check if MCCM is already in batch
        if 'MCCM-MASTER CLASSES IN CRITICAL CARE MEDICINE- SUBSCRIPTION MODEL' not in (current_batch or ''):
            # Add MCCM batch
            new_batch = (current_batch or '') + ',MCCM-MASTER CLASSES IN CRITICAL CARE MEDICINE- SUBSCRIPTION MODEL' if current_batch else 'MCCM-MASTER CLASSES IN CRITICAL CARE MEDICINE- SUBSCRIPTION MODEL'
            cur.execute("""
                UPDATE videos SET batch = %s WHERE id = %s
            """, (new_batch, video_id))
            updated_count += 1
            print(f"Updated video {video_id}: added MCCM batch")

conn.commit()
print(f"\nDone! Updated {updated_count} videos with MCCM batch")
