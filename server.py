#!/usr/bin/env python3
"""Private Task Flow API. Caddy serves the frontend and terminates HTTPS."""
import argparse
import hashlib
import json
import os
import re
import secrets
import socket
import socketserver
import sqlite3
import threading
import time
from contextlib import contextmanager
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

DEFAULT_LISTS = (("assigned", "담당 할 일"), ("requested", "요청 할 일"))
ARCHIVE = "list-legacy-archive"
COOKIE = "__Secure-task-flow-session"
SESSION_AGE = 30 * 24 * 60 * 60
AUTH_WINDOW = 300
AUTH_LOCK = threading.Lock()
SCHEMA = """
CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK(id = 1), salt BLOB NOT NULL, password BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS attempts (address TEXT NOT NULL, time INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS lists (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY, scope TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    name TEXT NOT NULL, UNIQUE(scope, name)
);
CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY, scope TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    category TEXT REFERENCES categories(id) ON DELETE SET NULL,
    title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS retired (kind TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(kind, id));
"""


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
        "lists": [dict(row) for row in db.execute("SELECT id, name FROM lists ORDER BY created, rowid")],
        "categories": [dict(row) for row in db.execute("SELECT id, name, scope FROM categories ORDER BY rowid")],
        "tasks": [
            {"id": row["id"], "title": row["title"], "scope": row["scope"],
             "categoryId": row["category"] or "", "done": bool(row["done"])}
            for row in db.execute("SELECT * FROM tasks ORDER BY rowid DESC")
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
        db.execute("INSERT INTO lists VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING",
                   (item_id, name, int(time.time())))
    elif action == "deleteList":
        delete_list(db, item_id)
    elif action == "addCategory":
        require_live_id(db, "category", item_id)
        scope = require_list(db, data.get("scope"))
        name = required_text(data.get("name"), 40)
        db.execute("INSERT INTO categories VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING",
                   (item_id, scope, name))
    elif action == "addTask":
        require_live_id(db, "task", item_id)
        scope = require_list(db, data.get("scope"))
        title = required_text(data.get("title"), 160)
        db.execute("INSERT INTO tasks (id, scope, title) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING",
                   (item_id, scope, title))
    elif action == "deleteTask":
        db.execute("INSERT OR IGNORE INTO retired VALUES ('task', ?)", (item_id,))
        db.execute("DELETE FROM tasks WHERE id = ?", (item_id,))
    elif action in ("setDone", "moveTask"):
        task = exists(db, "tasks", item_id)
        if task is None:
            raise RequestError(404, "이 할 일은 이미 삭제됐어요.")
        if action == "setDone":
            done = data.get("done")
            if not isinstance(done, bool):
                raise RequestError(400, "완료 상태를 확인해 주세요.")
            db.execute("UPDATE tasks SET done = ? WHERE id = ?", (done, item_id))
        else:
            category = data.get("categoryId")
            if category != "":
                target = exists(db, "categories", required_id(category))
                if target is None or target["scope"] != task["scope"]:
                    raise RequestError(409, "이 목록에서 사용할 수 없는 카테고리예요.")
            db.execute("UPDATE tasks SET category = ? WHERE id = ?", (category or None, item_id))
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
        db.execute("INSERT INTO lists VALUES (?, ?, ?)", (scope, name, int(time.time())))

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


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def password_hash(value, salt):
    return hashlib.scrypt(value.encode(), salt=salt, n=2**15, r=8, p=3, maxmem=64 * 1024 * 1024)


def create_session(db):
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    db.execute("DELETE FROM sessions WHERE expires <= ?", (now,))
    db.execute("INSERT INTO sessions VALUES (?, ?)", (digest(token), now + SESSION_AGE))
    return token


class Handler(BaseHTTPRequestHandler):
    def log_message(self, message, *args):
        # Endpoints need no request logging, particularly for account setup.
        return

    def setup(self):
        self.request.settimeout(15)
        super().setup()

    def respond(self, status, data, cookie=None):
        payload = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if cookie is not None:
            age = SESSION_AGE if cookie else 0
            self.send_header("Set-Cookie", f"{COOKIE}={cookie}; Max-Age={age}; Path=/task-flow/; Secure; HttpOnly; SameSite=Strict")
        self.end_headers()
        self.wfile.write(payload)

    def session_digest(self):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", ""))
            token = cookie[COOKIE].value
            return digest(token) if len(token) == 43 else ""
        except (CookieError, KeyError):
            return ""

    def authenticated(self, db):
        return db.execute("SELECT 1 FROM sessions WHERE digest = ? AND expires > ?",
                          (self.session_digest(), int(time.time()))).fetchone() is not None

    def require_auth(self, db):
        if not self.authenticated(db):
            raise RequestError(401, "다시 로그인해 주세요.")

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
        with database(self.server.db_path) as db:
            if path == "/api/session":
                return 200, {"configured": exists(db, "owner", 1) is not None,
                             "authenticated": self.authenticated(db)}, None
            if path == "/api/state":
                self.require_auth(db)
                return 200, state(db), None
        raise RequestError(404, "이 주소를 찾을 수 없어요.")

    def write(self, path, data):
        if path == "/api/session":
            return self.login(data)
        with database(self.server.db_path, write=True) as db:
            self.require_auth(db)
            if path == "/api/actions":
                try:
                    apply_action(db, data)
                except sqlite3.IntegrityError:
                    raise RequestError(409, "같은 이름이 이미 있거나 다른 기기에서 항목이 바뀌었어요.") from None
                return 200, state(db), None
            if path == "/api/logout":
                db.execute("DELETE FROM sessions WHERE digest = ?", (self.session_digest(),))
                return 200, {}, ""
        raise RequestError(404, "이 주소를 찾을 수 없어요.")

    def login(self, data):
        password = data.get("password")
        if not isinstance(password, str) or not 12 <= len(password) <= 256 or not password.strip():
            raise RequestError(400, "비밀번호는 12자 이상으로 입력해 주세요.")
        setup = data.get("setupCode")
        address = self.headers.get("X-Forwarded-For", "local")[:100]
        now = int(time.time())
        with AUTH_LOCK:
            with database(self.server.db_path, write=True) as db:
                db.execute("DELETE FROM attempts WHERE time <= ?", (now - AUTH_WINDOW,))
                total, per_address = db.execute(
                    "SELECT count(*), count(CASE WHEN address = ? THEN 1 END) FROM attempts", (address,)
                ).fetchone()
                if total >= 30 or per_address >= 6:
                    raise RequestError(429, "로그인을 여러 번 시도했어요. 잠시 뒤 다시 시도해 주세요.")
                db.execute("INSERT INTO attempts VALUES (?, ?)", (address, now))
                owner = exists(db, "owner", 1)

            if owner is None:
                if not isinstance(setup, str) or len(setup) > 128 or not secrets.compare_digest(digest(setup), self.server.setup_hash):
                    raise RequestError(401, "초기 설정 코드가 올바르지 않아요.")
                salt = secrets.token_bytes(16)
                hashed = password_hash(password, salt)
            elif not secrets.compare_digest(password_hash(password, owner["salt"]), owner["password"]):
                raise RequestError(401, "비밀번호를 확인해 주세요.")

            with database(self.server.db_path, write=True) as db:
                if owner is None:
                    db.execute("INSERT INTO owner VALUES (1, ?, ?)", (salt, hashed))
                    db.executemany("INSERT INTO lists (id, name) VALUES (?, ?)", DEFAULT_LISTS)
                token = create_session(db)
                db.execute("DELETE FROM attempts WHERE address = ?", (address,))
        return 200, {"configured": True, "authenticated": True}, token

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


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--setup-hash-file", type=Path, required=True)
    parser.add_argument("--origin", required=True)
    parser.add_argument("--test-port", type=int, help="Loopback listener for local smoke tests.")
    args = parser.parse_args()
    db_path = args.data / "task-flow.sqlite3"
    setup_hash = args.setup_hash_file.read_text().strip()
    if not re.fullmatch(r"[0-9a-f]{64}", setup_hash):
        raise SystemExit("Invalid initial setup hash")
    os.umask(0o077)
    connection = sqlite3.connect(db_path)
    with connection:
        connection.execute("PRAGMA journal_mode = WAL")
        connection.executescript(SCHEMA)
    connection.close()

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
    server.setup_hash = setup_hash
    with server:
        server.serve_forever()


if __name__ == "__main__":
    main()
