"""Create wapblaster_contact_cache table if missing."""

from app.db import engine
from app.models import WapBlasterContactCache


def add_wapblaster_contact_cache_table() -> None:
    print("Ensuring wapblaster_contact_cache exists ...")
    WapBlasterContactCache.__table__.create(bind=engine, checkfirst=True)
    print("Done.")


if __name__ == "__main__":
    add_wapblaster_contact_cache_table()