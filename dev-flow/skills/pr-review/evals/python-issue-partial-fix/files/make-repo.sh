#!/usr/bin/env bash
# Builds ./repo: a weekly-digest service on main, plus fix/42-duplicate-digest that claims to fix issue #42.
set -eu
rm -rf repo && mkdir repo && cd repo
git init -q -b main
g() { git -c user.name="Bruno Lima" -c user.email="bruno@example.com" "$@"; }

mkdir -p digest tests
cat > pyproject.toml <<'EOF'
[project]
name = "digest-service"
version = "1.4.0"
requires-python = ">=3.11"
dependencies = ["flask==3.0.3"]
EOF
cat > digest/__init__.py <<'EOF'
EOF
cat > digest/models.py <<'EOF'
from dataclasses import dataclass


@dataclass(frozen=True)
class DigestItem:
    id: int
    user_id: int
    title: str
    tag: str
EOF
cat > digest/store.py <<'EOF'
import sqlite3

from digest.models import DigestItem


class Store:
    def __init__(self, conn: sqlite3.Connection):
        self.conn = conn

    def pending_items(self, user_id: int) -> list[DigestItem]:
        # One row per (item, tag): an item with several tags comes back several times.
        rows = self.conn.execute(
            """
            SELECT i.id, i.user_id, i.title, t.name
            FROM items i
            JOIN item_tags it ON it.item_id = i.id
            JOIN tags t ON t.id = it.tag_id
            WHERE i.user_id = ? AND i.sent_at IS NULL
            ORDER BY i.created_at
            """,
            (user_id,),
        ).fetchall()
        return [DigestItem(*row) for row in rows]

    def mark_sent(self, item_ids: list[int]) -> None:
        self.conn.executemany(
            "UPDATE items SET sent_at = CURRENT_TIMESTAMP WHERE id = ?",
            [(item_id,) for item_id in item_ids],
        )
        self.conn.commit()

    def subscribed_users(self) -> list[int]:
        return [row[0] for row in self.conn.execute("SELECT id FROM users WHERE subscribed = 1")]
EOF
cat > digest/sender.py <<'EOF'
from digest.models import DigestItem


def send_digest(mailer, user_id: int, items: list[DigestItem]) -> None:
    if not items:
        return
    lines = [f"- {item.title}" for item in items]
    mailer.send(to_user=user_id, subject="Your weekly digest", body="\n".join(lines))
EOF
cat > digest/api.py <<'EOF'
from flask import Blueprint, current_app, jsonify

from digest.sender import send_digest

bp = Blueprint("digest", __name__)


@bp.post("/admin/users/<int:user_id>/digest/send-now")
def send_now(user_id: int):
    store, mailer = current_app.config["STORE"], current_app.config["MAILER"]
    items = store.pending_items(user_id)
    send_digest(mailer, user_id, items)
    store.mark_sent([item.id for item in items])
    return jsonify(sent=len(items))
EOF
cat > digest/scheduler.py <<'EOF'
from digest.sender import send_digest


def run_weekly(store, mailer) -> int:
    """Called by cron every Monday at 07:00."""
    total = 0
    for user_id in store.subscribed_users():
        items = store.pending_items(user_id)
        send_digest(mailer, user_id, items)
        store.mark_sent([item.id for item in items])
        total += len(items)
    return total
EOF
cat > tests/test_sender.py <<'EOF'
from digest.models import DigestItem
from digest.sender import send_digest


class FakeMailer:
    def __init__(self):
        self.sent = []

    def send(self, **kwargs):
        self.sent.append(kwargs)


def test_empty_digest_is_not_sent():
    mailer = FakeMailer()
    send_digest(mailer, 1, [])
    assert mailer.sent == []


def test_digest_lists_titles():
    mailer = FakeMailer()
    send_digest(mailer, 1, [DigestItem(1, 1, "Audit due", "audits")])
    assert "Audit due" in mailer.sent[0]["body"]
EOF
g add -A && g commit -qm "Weekly digest service"

git checkout -qb fix/42-duplicate-digest
cat > digest/utils.py <<'EOF'
from digest.models import DigestItem


def unique_items(items: list[DigestItem], seen=set()) -> list[DigestItem]:
    """Drop repeated items, keeping the first occurrence."""
    out = []
    for item in items:
        if item.id not in seen:
            seen.add(item.id)
            out.append(item)
    return out
EOF
cat > digest/api.py <<'EOF'
from flask import Blueprint, current_app, jsonify

from digest.sender import send_digest
from digest.utils import unique_items

bp = Blueprint("digest", __name__)


@bp.post("/admin/users/<int:user_id>/digest/send-now")
def send_now(user_id: int):
    store, mailer = current_app.config["STORE"], current_app.config["MAILER"]
    items = unique_items(store.pending_items(user_id))
    send_digest(mailer, user_id, items)
    store.mark_sent([item.id for item in items])
    return jsonify(sent=len(items))
EOF
cat > tests/test_utils.py <<'EOF'
from digest.models import DigestItem
from digest.utils import unique_items


def test_unique_items_drops_repeated_ids():
    items = [DigestItem(1, 1, "Audit due", "audits"), DigestItem(1, 1, "Audit due", "safety")]
    assert unique_items(items) == [items[0]]
EOF
g add -A && g commit -qm "fix: remove duplicated items from the digest (#42)" -m "Fixes #42. Items with more than one tag were listed once per tag."
echo "repo ready: $(pwd) on $(git branch --show-current)"
