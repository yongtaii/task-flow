#!/usr/bin/env python3
"""Shared Task Flow API. Caddy serves the frontend and terminates HTTPS."""
import argparse
import json
import os
import re
import socket
import socketserver
import sqlite3
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

DEFAULT_LISTS = (("assigned", "담당 할 일"), ("requested", "요청 할 일"))
ARCHIVE = "list-legacy-archive"
DEFAULT_PIN_EMOJI = "⭐"
# One emoji, including skin tones, joined emoji, flags and keycaps.
EMOJI_BASE = r"[\U0001F000-\U0001FAFF\u2194-\u21FF\u2300-\u23FF\u25A0-\u27BF\u2934\u2935\u2B00-\u2BFF\u3030\u303D\u3297\u3299\u00A9\u00AE\u203C\u2049\u2122\u2139]"
EMOJI_PART = EMOJI_BASE + r"\uFE0F?[\U0001F3FB-\U0001F3FF]?"
PIN_EMOJI_PATTERN = re.compile(r"(?:[0-9#*]\uFE0F?\u20E3|[\U0001F1E6-\U0001F1FF]{2}|\U0001F3F4[\U000E0020-\U000E007E]+\U000E007F|" + EMOJI_PART + r"(?:\u200D" + EMOJI_PART + r")*)")
SCHEMA = """
CREATE TABLE IF NOT EXISTS app_metadata (key TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS lists (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS list_positions (
    list_id TEXT PRIMARY KEY REFERENCES lists(id) ON DELETE CASCADE,
    position INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY, scope TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    name TEXT NOT NULL, UNIQUE(scope, name)
);
CREATE TABLE IF NOT EXISTS category_positions (
    category_id TEXT PRIMARY KEY REFERENCES categories(id) ON DELETE CASCADE,
    position INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY, scope TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    category TEXT REFERENCES categories(id) ON DELETE SET NULL,
    title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS task_positions (
    task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
    position INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS task_pins (
    task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL DEFAULT '⭐'
);
CREATE TABLE IF NOT EXISTS retired (kind TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(kind, id));
"""
LIST_QUERY = """SELECT lists.id, lists.name FROM lists
LEFT JOIN list_positions ON list_positions.list_id = lists.id
ORDER BY list_positions.position IS NULL, list_positions.position, lists.created, lists.rowid"""


def ordered_categories(db, scope=None):
    query = """SELECT categories.id, categories.name, categories.scope FROM categories
    LEFT JOIN category_positions ON category_positions.category_id = categories.id"""
    params = ()
    if scope is not None:
        query += " WHERE categories.scope = ?"
        params = (scope,)
    query += " ORDER BY category_positions.position IS NULL, category_positions.position, categories.rowid"
    return db.execute(query, params)


def store_category_order(db, order):
    db.executemany("""INSERT INTO category_positions (position, category_id) VALUES (?, ?)
                   ON CONFLICT(category_id) DO UPDATE SET position = excluded.position""", enumerate(order))


def ordered_tasks(db, scope=None):
    query = """SELECT tasks.*, task_pins.task_id IS NOT NULL AS pinned, task_pins.emoji AS emoji FROM tasks
    LEFT JOIN task_positions ON task_positions.task_id = tasks.id
    LEFT JOIN task_pins ON task_pins.task_id = tasks.id"""
    params = ()
    if scope is not None:
        query += " WHERE tasks.scope = ?"
        params = (scope,)
    # Unpositioned tasks retain their original newest-first order and new tasks appear first.
    query += " ORDER BY task_positions.position IS NOT NULL, task_positions.position, tasks.rowid DESC"
    return db.execute(query, params)


def store_task_order(db, order):
    db.executemany("""INSERT INTO task_positions (position, task_id) VALUES (?, ?)
                   ON CONFLICT(task_id) DO UPDATE SET position = excluded.position""", enumerate(order))


class RequestError(Exception):
    def __init__(self, status, message):
        self.status = status
        self.message = message


@contextmanager
def database(path, write=False):
    connection = sqlite3.connect(path, timeout=10, isolation_level=None)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA secure_delete = ON")
    try:
        connection.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield connection
        connection.commit()
    except BaseException:
        connection.rollback()
        raise
    finally:
        connection.close()


def state(db):
    return {
        "lists": [dict(row) for row in db.execute(LIST_QUERY)],
        "categories": [dict(row) for row in ordered_categories(db)],
        "tasks": [
            {"id": row["id"], "title": row["title"], "scope": row["scope"],
             "categoryId": row["category"] or "", "done": bool(row["done"]) and not bool(row["pinned"]),
             "pinned": bool(row["pinned"]), "emoji": row["emoji"] or ""}
            for row in ordered_tasks(db)
        ],
    }


def text_field(value, limit):
    return isinstance(value, str) and 0 < len(value.strip()) <= limit and "\x00" not in value


def valid_id(value):
    return isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,100}", value)


def required_id(value):
    if not valid_id(value):
        raise RequestError(400, "항목 정보를 확인해 주세요.")
    return value


def required_text(value, limit):
    if not text_field(value, limit):
        raise RequestError(400, "이름이나 내용의 길이를 확인해 주세요.")
    return value.strip()


def retired(db, kind, item_id):
    return db.execute("SELECT 1 FROM retired WHERE kind = ? AND id = ?", (kind, item_id)).fetchone()


def require_live_id(db, kind, item_id):
    if retired(db, kind, item_id):
        raise RequestError(409, "이미 삭제된 항목이에요.")


def exists(db, table, item_id):
    # Table names come from the call sites, never from requests.
    return db.execute(f"SELECT * FROM {table} WHERE id = ?", (item_id,)).fetchone()


def require_list(db, scope):
    if not exists(db, "lists", required_id(scope)):
        raise RequestError(404, "이 목록은 이미 삭제됐어요.")
    return scope


def resolve_category(db, category_id, scope):
    if category_id == "":
        return None
    target = exists(db, "categories", required_id(category_id))
    if target is None or target["scope"] != scope:
        raise RequestError(409, "이 목록에서 사용할 수 없는 섹션이에요.")
    return category_id


def delete_list(db, item_id):
    db.execute("INSERT OR IGNORE INTO retired VALUES ('list', ?)", (item_id,))
    db.execute("INSERT OR IGNORE INTO retired SELECT 'task', id FROM tasks WHERE scope = ?", (item_id,))
    db.execute("INSERT OR IGNORE INTO retired SELECT 'category', id FROM categories WHERE scope = ?", (item_id,))
    db.execute("DELETE FROM lists WHERE id = ?", (item_id,))


def apply_action(db, data):
    action = data.get("action")
    if action == "import":
        return import_legacy(db, data.get("legacy"))
    item_id = required_id(data.get("id"))

    if action == "addList":
        require_live_id(db, "list", item_id)
        name = required_text(data.get("name"), 32)
        if name == "전체 할 일" or not item_id.startswith("list-"):
            raise RequestError(400, "다른 목록 이름을 입력해 주세요.")
        db.execute("INSERT INTO lists (id, name, created) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING",
                   (item_id, name, int(time.time())))
    elif action == "renameList":
        require_list(db, item_id)
        name = required_text(data.get("name"), 32)
        if name == "전체 할 일":
            raise RequestError(400, "다른 목록 이름을 입력해 주세요.")
        db.execute("UPDATE lists SET name = ? WHERE id = ?", (name, item_id))
    elif action == "moveList":
        require_list(db, item_id)
        target_id = require_list(db, data.get("targetId"))
        position = data.get("position")
        if position not in ("before", "after"):
            raise RequestError(400, "이동할 위치를 확인해 주세요.")
        if item_id == target_id:
            return
        order = [row["id"] for row in db.execute(LIST_QUERY)]
        order.remove(item_id)
        order.insert(order.index(target_id) + (position == "after"), item_id)
        db.executemany("""INSERT INTO list_positions (position, list_id) VALUES (?, ?)
                       ON CONFLICT(list_id) DO UPDATE SET position = excluded.position""", enumerate(order))
    elif action == "deleteList":
        delete_list(db, item_id)
    elif action == "addCategory":
        require_live_id(db, "category", item_id)
        scope = require_list(db, data.get("scope"))
        name = required_text(data.get("name"), 40)
        db.execute("INSERT INTO categories VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING",
                   (item_id, scope, name))
    elif action == "renameCategory":
        if not exists(db, "categories", item_id):
            raise RequestError(404, "이 섹션은 이미 삭제됐어요.")
        name = required_text(data.get("name"), 40)
        db.execute("UPDATE categories SET name = ? WHERE id = ?", (name, item_id))
    elif action == "moveCategory":
        category = exists(db, "categories", item_id)
        target_id = required_id(data.get("targetId"))
        target = exists(db, "categories", target_id)
        position = data.get("position")
        if category is None or target is None or target["scope"] != category["scope"]:
            raise RequestError(409, "같은 목록의 섹션만 순서를 바꿀 수 있어요.")
        if position not in ("before", "after"):
            raise RequestError(400, "이동할 위치를 확인해 주세요.")
        if item_id == target_id:
            return
        order = [row["id"] for row in ordered_categories(db, category["scope"])]
        order.remove(item_id)
        order.insert(order.index(target_id) + (position == "after"), item_id)
        store_category_order(db, order)
    elif action == "reorderCategories":
        scope = require_list(db, item_id)
        order = data.get("order")
        original = data.get("originalOrder")
        if not all(isinstance(ids, list) and all(valid_id(value) for value in ids) for ids in (order, original)):
            raise RequestError(400, "섹션 순서를 확인해 주세요.")
        if len(order) != len(original) or len(set(order)) != len(order) or set(order) != set(original):
            raise RequestError(400, "섹션 순서를 확인해 주세요.")
        current = [row["id"] for row in ordered_categories(db, scope)]
        if current == order:
            return
        if current != original:
            raise RequestError(409, "섹션 목록이 바뀌었어요. 편집을 닫고 다시 열어 주세요.")
        store_category_order(db, order)
    elif action == "deleteCategory":
        db.execute("INSERT OR IGNORE INTO retired VALUES ('category', ?)", (item_id,))
        db.execute("DELETE FROM categories WHERE id = ?", (item_id,))
    elif action == "addTask":
        require_live_id(db, "task", item_id)
        scope = require_list(db, data.get("scope"))
        title = required_text(data.get("title"), 160)
        category = resolve_category(db, data.get("categoryId", ""), scope)
        db.execute("INSERT INTO tasks (id, scope, title, category) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
                   (item_id, scope, title, category))
    elif action == "deleteTask":
        db.execute("INSERT OR IGNORE INTO retired VALUES ('task', ?)", (item_id,))
        db.execute("DELETE FROM tasks WHERE id = ?", (item_id,))
    elif action == "deleteCompletedTasks":
        scope = require_list(db, item_id)
        task_ids = data.get("taskIds")
        if not isinstance(task_ids, list) or not all(valid_id(task_id) for task_id in task_ids):
            raise RequestError(400, "삭제할 완료 항목을 확인해 주세요.")
        targets = [(task_id, scope) for task_id in task_ids]
        db.executemany("""INSERT OR IGNORE INTO retired SELECT 'task', id FROM tasks
                       WHERE id = ? AND scope = ? AND done != 0
                       AND NOT EXISTS (SELECT 1 FROM task_pins WHERE task_id = tasks.id)""", targets)
        db.executemany("""DELETE FROM tasks WHERE id = ? AND scope = ? AND done != 0
                       AND NOT EXISTS (SELECT 1 FROM task_pins WHERE task_id = tasks.id)""", targets)
    elif action in ("editTask", "setDone", "setPinned", "moveTask"):
        task = exists(db, "tasks", item_id)
        if task is None:
            raise RequestError(404, "이 할 일은 이미 삭제됐어요.")
        if action == "editTask":
            title = required_text(data.get("title"), 160)
            db.execute("UPDATE tasks SET title = ? WHERE id = ?", (title, item_id))
        elif action == "setDone":
            done = data.get("done")
            if not isinstance(done, bool):
                raise RequestError(400, "완료 상태를 확인해 주세요.")
            if done and db.execute("SELECT 1 FROM task_pins WHERE task_id = ?", (item_id,)).fetchone():
                raise RequestError(409, "고정된 항목은 고정 해제 후 완료할 수 있어요.")
            db.execute("UPDATE tasks SET done = ? WHERE id = ?", (done, item_id))
        elif action == "setPinned":
            pinned = data.get("pinned")
            if not isinstance(pinned, bool):
                raise RequestError(400, "고정 상태를 확인해 주세요.")
            if pinned:
                if "emoji" in data:
                    emoji = data["emoji"]
                    if not isinstance(emoji, str) or not 1 <= len(emoji) <= 32 or not PIN_EMOJI_PATTERN.fullmatch(emoji):
                        raise RequestError(400, "이모지 하나를 선택하거나 입력해 주세요.")
                    db.execute("""INSERT INTO task_pins (task_id, emoji) VALUES (?, ?)
                                  ON CONFLICT(task_id) DO UPDATE SET emoji = excluded.emoji""", (item_id, emoji))
                else:
                    db.execute("INSERT OR IGNORE INTO task_pins (task_id, emoji) VALUES (?, ?)", (item_id, DEFAULT_PIN_EMOJI))
                db.execute("UPDATE tasks SET done = 0 WHERE id = ?", (item_id,))
            else:
                db.execute("DELETE FROM task_pins WHERE task_id = ?", (item_id,))
        else:
            category = resolve_category(db, data.get("categoryId"), task["scope"])
            if "targetId" in data or "position" in data:
                target_id = required_id(data.get("targetId"))
                position = data.get("position")
                if position not in ("before", "after") or target_id == item_id:
                    raise RequestError(400, "이동할 위치를 확인해 주세요.")
                target = exists(db, "tasks", target_id)
                if (target is None or target["scope"] != task["scope"] or target["category"] != category
                        or bool(target["done"]) != bool(task["done"])):
                    raise RequestError(409, "이동할 위치가 변경됐어요. 다시 시도해 주세요.")
                order = [row["id"] for row in ordered_tasks(db, task["scope"])]
                order.remove(item_id)
                order.insert(order.index(target_id) + (position == "after"), item_id)
                store_task_order(db, order)
            db.execute("UPDATE tasks SET category = ? WHERE id = ?", (category, item_id))
    else:
        raise RequestError(400, "요청을 확인해 주세요.")


def import_rows(data, key):
    rows = data.get(key, [])
    if not isinstance(rows, list) or len(rows) > 10000:
        raise RequestError(400, "가져올 목록의 형식을 확인해 주세요.")
    return [row for row in rows if isinstance(row, dict) and valid_id(row.get("id"))]


def import_legacy(db, raw):
    legacy = {"tasks": raw} if isinstance(raw, list) else raw
    if not isinstance(legacy, dict):
        raise RequestError(400, "가져올 목록의 형식을 확인해 주세요.")

    pending_tasks = [row for row in reversed(import_rows(legacy, "tasks"))
                     if text_field(row.get("title"), 160) and not retired(db, "task", row["id"])
                     and not exists(db, "tasks", row["id"])]
    pending_categories = [row for row in import_rows(legacy, "categories")
                          if text_field(row.get("name"), 40) and not retired(db, "category", row["id"])]
    source_lists = dict(DEFAULT_LISTS)
    source_lists.update({row["id"]: row["name"].strip() for row in import_rows(legacy, "lists")
                         if row["id"].startswith("list-") and text_field(row.get("name"), 32)})
    legacy_deleted = legacy.get("deletedDefaultLists", [])
    legacy_deleted = set(item for item in legacy_deleted if valid_id(item)) if isinstance(legacy_deleted, list) else set()

    def legacy_scope(row):
        scope = row.get("scope", "assigned")
        if not valid_id(scope):
            return ARCHIVE
        if scope == "all" or scope in legacy_deleted:
            return ARCHIVE
        return scope if scope in source_lists else ARCHIVE

    scopes = {legacy_scope(row) for row in pending_tasks + pending_categories}
    scopes.update(scope for scope in source_lists if scope.startswith("list-"))
    for scope in sorted(scopes):
        if exists(db, "lists", scope) or retired(db, "list", scope):
            continue
        name = source_lists.get(scope, "이전 할 일")
        original = name
        number = 1
        while name == "전체 할 일" or db.execute("SELECT 1 FROM lists WHERE name = ?", (name,)).fetchone():
            number += 1
            suffix = f" ({number})"
            name = original[:32 - len(suffix)] + suffix
        db.execute("INSERT INTO lists (id, name, created) VALUES (?, ?, ?)", (scope, name, int(time.time())))

    category_ids = {}
    for row in pending_categories:
        scope = legacy_scope(row)
        if not exists(db, "lists", scope):
            continue
        category = exists(db, "categories", row["id"])
        if category is not None:
            if category["scope"] == scope:
                category_ids[row["id"]] = category["id"]
            continue
        name = row["name"].strip()
        category = db.execute("SELECT id FROM categories WHERE scope = ? AND name = ?", (scope, name)).fetchone()
        category_ids[row["id"]] = category["id"] if category else row["id"]
        if category is None:
            db.execute("INSERT INTO categories VALUES (?, ?, ?)", (row["id"], scope, name))

    for row in pending_tasks:
        scope = legacy_scope(row)
        if not exists(db, "lists", scope):
            continue
        old_category = row.get("categoryId")
        category = category_ids.get(old_category) if valid_id(old_category) else None
        if category and exists(db, "categories", category)["scope"] != scope:
            category = None
        db.execute("INSERT INTO tasks (id, scope, category, title, done) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
                   (row["id"], scope, category, row["title"].strip(), row.get("done") is True))


class Handler(BaseHTTPRequestHandler):
    def log_message(self, message, *args):
        # Keep task content and client request information out of HTTP logs.
        return

    def setup(self):
        self.request.settimeout(15)
        super().setup()

    def respond(self, status, data):
        payload = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(payload)

    def parse_body(self):
        if self.headers.get("Origin") != self.server.origin:
            raise RequestError(403, "이 주소에서 다시 시도해 주세요.")
        if self.headers.get_content_type() != "application/json" or self.headers.get("Transfer-Encoding"):
            raise RequestError(415, "지원하지 않는 요청 형식이에요.")
        length = self.headers.get("Content-Length", "")
        if not length.isascii() or not length.isdigit() or len(length) > 7:
            raise RequestError(400, "요청 크기를 확인해 주세요.")
        if not 0 < int(length) <= 3 * 1024 * 1024:
            raise RequestError(413, "한 번에 가져올 수 있는 데이터 크기를 넘었어요.")
        try:
            data = json.loads(self.rfile.read(int(length)))
        except (ValueError, RecursionError):
            raise RequestError(400, "요청 형식을 확인해 주세요.") from None
        if not isinstance(data, dict):
            raise RequestError(400, "요청 형식을 확인해 주세요.")
        return data

    def read(self, path):
        if path != "/api/state":
            raise RequestError(404, "이 주소를 찾을 수 없어요.")
        with database(self.server.db_path) as db:
            return 200, state(db)

    def write(self, path, data):
        if path != "/api/actions":
            raise RequestError(404, "이 주소를 찾을 수 없어요.")
        with database(self.server.db_path, write=True) as db:
            try:
                apply_action(db, data)
            except sqlite3.IntegrityError:
                raise RequestError(409, "같은 이름이 이미 있거나 다른 기기에서 항목이 바뀌었어요.") from None
            return 200, state(db)

    def dispatch(self, method):
        try:
            path = urlsplit(self.path).path
            if method == "GET":
                result = self.read(path)
            else:
                result = self.write(path, self.parse_body())
            self.respond(*result)
        except RequestError as error:
            self.respond(error.status, {"error": error.message})
        except (sqlite3.Error, OSError):
            try:
                self.respond(503, {"error": "서버에 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요."})
            except OSError:
                pass

    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")


class ActivatedServer(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True


def seed_default_lists(db):
    if db.execute("SELECT 1 FROM app_metadata WHERE key = 'lists-initialized'").fetchone():
        return
    owner_table = db.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'owner'").fetchone()
    previous_account = owner_table and db.execute("SELECT 1 FROM owner WHERE id = 1").fetchone()
    has_lists = db.execute("SELECT 1 FROM lists LIMIT 1").fetchone()
    deleted_lists = db.execute("SELECT 1 FROM retired WHERE kind = 'list' LIMIT 1").fetchone()
    if not (previous_account or has_lists or deleted_lists):
        db.executemany("INSERT INTO lists (id, name) VALUES (?, ?)", DEFAULT_LISTS)
    db.execute("INSERT INTO app_metadata VALUES ('lists-initialized')")


def initialize_database(db_path):
    connection = sqlite3.connect(db_path)
    with connection:
        connection.execute("PRAGMA journal_mode = WAL")
        connection.executescript(SCHEMA)
    connection.close()
    with database(db_path, write=True) as db:
        if "emoji" not in {row["name"] for row in db.execute("PRAGMA table_info(task_pins)")}:
            db.execute("ALTER TABLE task_pins ADD COLUMN emoji TEXT NOT NULL DEFAULT '⭐'")
        seed_default_lists(db)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    # Accept the obsolete argument in existing service units during a rolling upgrade.
    parser.add_argument("--setup-hash-file", help=argparse.SUPPRESS)
    parser.add_argument("--origin", required=True)
    parser.add_argument("--test-port", type=int, help="Loopback listener for local smoke tests.")
    args = parser.parse_args()
    db_path = args.data / "task-flow.sqlite3"
    os.umask(0o077)
    initialize_database(db_path)

    if args.test_port is None:
        if os.environ.get("LISTEN_PID") != str(os.getpid()) or os.environ.get("LISTEN_FDS") != "1":
            raise SystemExit("Start with task-flow.socket")
        server = ActivatedServer(None, Handler, bind_and_activate=False)
        server.socket.close()
        server.socket = socket.socket(fileno=3)
    else:
        server = ThreadingHTTPServer(("127.0.0.1", args.test_port), Handler)
    server.db_path = db_path
    server.origin = args.origin
    with server:
        server.serve_forever()


if __name__ == "__main__":
    main()
