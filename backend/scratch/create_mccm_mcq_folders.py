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

# Get all NEET MCQ folders
cur.execute("""
    SELECT id, name, display_order
    FROM folder_master
    WHERE batch LIKE %s
    AND name LIKE %s
    ORDER BY display_order, id
""", ('%NEET%', '%MCQ%'))
neat_mcq_folders = cur.fetchall()

print(f"Found {len(neat_mcq_folders)} NEET MCQ folders")

# Create corresponding MCCM MCQ folders
mccm_folders_created = []
for idx, (folder_id, folder_name, display_order) in enumerate(neat_mcq_folders):
    # Remove NEET_ prefix and add B16_ prefix for MCCM
    clean_name = folder_name.replace('NEET_MCQ_', '')
    mccm_name = f'B16_MCQ_{clean_name}'

    # Check if folder already exists
    cur.execute("""
        SELECT id FROM folder_master
        WHERE name = %s AND batch LIKE %s
    """, (mccm_name, '%MCCM%'))
    existing = cur.fetchone()

    if existing:
        print(f"Folder already exists: {mccm_name} (ID: {existing[0]})")
        mccm_folders_created.append((existing[0], folder_id, folder_name))
    else:
        # Create new folder
        cur.execute("""
            INSERT INTO folder_master (name, batch, status, display_order)
            VALUES (%s, 'MCCM-MASTER CLASSES IN CRITICAL CARE MEDICINE- SUBSCRIPTION MODEL', '1', %s)
        """, (mccm_name, display_order or idx))
        new_folder_id = cur.lastrowid
        print(f"Created folder: {mccm_name} (ID: {new_folder_id})")
        mccm_folders_created.append((new_folder_id, folder_id, folder_name))

# Copy videos from NEET MCQ folders to MCCM MCQ folders
print("\nCopying videos from NEET MCQ folders to MCCM MCQ folders...")
videos_copied = 0

for mccm_folder_id, neat_folder_id, folder_name in mccm_folders_created:
    # Get videos from NEET folder
    cur.execute("""
        SELECT id, title, description, image, video_link, video_link_2, video_link_3,
               batch, upload_date, display_order
        FROM videos
        WHERE FIND_IN_SET(%s, folder) > 0
    """, (neat_folder_id,))
    videos = cur.fetchall()

    for video in videos:
        video_id, title, description, image, video_link, video_link_2, video_link_3, batch, upload_date, display_order = video

        # Check if video already exists in MCCM folder
        cur.execute("""
            SELECT id FROM videos
            WHERE title = %s AND FIND_IN_SET(%s, folder) > 0
        """, (title, mccm_folder_id))
        existing_video = cur.fetchone()

        if existing_video:
            print(f"  Video already exists in MCCM folder: {title[:50]}...")
            continue

        # Insert new video with MCCM folder added
        cur.execute("""
            INSERT INTO videos (title, description, image, video_link, video_link_2, video_link_3,
                               batch, upload_date, folder, display_order, status)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, '1')
        """, (title, description, image, video_link, video_link_2, video_link_3,
              batch, upload_date, str(mccm_folder_id), display_order or 0))

        videos_copied += 1
        print(f"  Copied video: {title[:50]}...")

conn.commit()
print(f"\n✅ Done! Created {len(mccm_folders_created)} MCCM MCQ folders and copied {videos_copied} videos")
