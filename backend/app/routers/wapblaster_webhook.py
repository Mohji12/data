from __future__ import annotations

import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.services.wapblaster_webhook import (
    process_wapblaster_webhook,
    verify_wapblaster_signature,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/webhooks/wapblaster", tags=["wapblaster-webhook"])


@router.post("")
async def wapblaster_webhook_receive(
    request: Request,
    db: Session = Depends(get_db),
) -> dict:
    """Receive inbound messages and status updates from WapBlaster."""
    body = await request.body()
    signature = request.headers.get("X-Webhook-Signature", "")
    if not verify_wapblaster_signature(body, signature):
        logger.warning("WapBlaster webhook rejected: invalid X-Webhook-Signature")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid webhook signature")

    try:
        payload = json.loads(body.decode("utf-8"))
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JSON webhook body") from exc

    if not isinstance(payload, dict):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Webhook body must be a JSON object")

    return process_wapblaster_webhook(db, payload)