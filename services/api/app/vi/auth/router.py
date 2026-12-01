"""Persona picker (D57). Google sign-in (IAP) is the only real login; the persona travels in the `X-Vi-Persona` header.

The `Authorization` header is left alone because IAP uses it.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel

from app.vi import personas

router = APIRouter(prefix="/api/auth", tags=["vi-auth"])


class LoginRequest(BaseModel):
    email: str
    password: str = ""


def get_current_user(x_vi_persona: str | None = Header(default=None)) -> dict[str, Any]:
    user = personas.get(x_vi_persona or "")
    if not user:
        raise HTTPException(status_code=401, detail="Pick a persona first")
    return user


@router.post("/login")
def login(body: LoginRequest) -> dict[str, Any]:
    user = personas.get(body.email)
    if not user:
        raise HTTPException(status_code=401, detail="Unknown persona")
    return {"access_token": user["user_id"], "token_type": "persona", "auth_provider": "google_iap_persona_picker", "user": user}


@router.get("/me")
def me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"user": user, "auth_provider": "google_iap_persona_picker"}


@router.get("/demo-personas")
def demo_personas() -> dict[str, Any]:
    return {"personas": personas.personas(), "demo_password_hint": ""}
