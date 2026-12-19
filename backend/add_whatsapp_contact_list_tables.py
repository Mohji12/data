"""Create whatsapp_contact_list and whatsapp_contact_list_entry tables if missing."""

from app.db import engine
from app.models import WhatsAppContactList, WhatsAppContactListEntry


def add_whatsapp_contact_list_tables() -> None:
    print("Ensuring WhatsApp contact list tables exist ...")
    WhatsAppContactList.__table__.create(bind=engine, checkfirst=True)
    WhatsAppContactListEntry.__table__.create(bind=engine, checkfirst=True)
    print("Done.")


if __name__ == "__main__":
    add_whatsapp_contact_list_tables()