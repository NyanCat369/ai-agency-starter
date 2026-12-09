"""Tests for scripts/sync_sellbird.py. Run from the repo root: python -m unittest

Builds a tiny Sellbird database with the real column names (sellbird/state.py
migrations) and checks the counts, the meeting window, the client guard and
that no email address, body, reply text or note reaches the payload.
"""

from __future__ import annotations

import contextlib
import io
import json
import os
import sqlite3
import tempfile
import unittest
from unittest import mock
from datetime import datetime, timezone
from pathlib import Path

from scripts import sync_sellbird as sync

NOW = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
SECRET_TEXTS = ("pat@acme.example", "sam@globex.example", "SECRET BODY", "SECRET REPLY", "SECRET NOTE")

SCHEMA = """
CREATE TABLE companies (id TEXT PRIMARY KEY, name TEXT DEFAULT '', domain TEXT DEFAULT '');
CREATE TABLE prospects (id TEXT PRIMARY KEY, company_id TEXT DEFAULT '', first_name TEXT DEFAULT '',
  last_name TEXT DEFAULT '', email TEXT DEFAULT '', company TEXT DEFAULT '', status TEXT DEFAULT 'new');
CREATE TABLE conversations (id TEXT PRIMARY KEY, prospect_id TEXT, campaign_id TEXT DEFAULT '',
  thread_json TEXT DEFAULT '[]', intent TEXT DEFAULT '', status TEXT DEFAULT 'open',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE actions (id TEXT PRIMARY KEY, action_type TEXT, agent TEXT, details_json TEXT DEFAULT '{}',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE outbox (id TEXT PRIMARY KEY, prospect_id TEXT DEFAULT '', conversation_id TEXT DEFAULT '', kind TEXT DEFAULT 'sequence',
  to_email TEXT DEFAULT '', subject TEXT DEFAULT '', body TEXT DEFAULT '', status TEXT DEFAULT 'pending_review',
  sent_at TIMESTAMP, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT DEFAULT '', updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE suppressions (id TEXT PRIMARY KEY, kind TEXT NOT NULL, value TEXT NOT NULL,
  reason TEXT DEFAULT 'manual', source TEXT DEFAULT '', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE meetings (id TEXT PRIMARY KEY, prospect_id TEXT NOT NULL, starts_at TIMESTAMP,
  note TEXT DEFAULT '', recorded_by TEXT DEFAULT 'you', status TEXT DEFAULT 'booked',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
"""


def build_db(path: Path, slug: str | None = "test-msp") -> None:
    db = sqlite3.connect(path)
    db.executescript(SCHEMA)
    q = db.execute
    q("INSERT INTO companies VALUES ('c1', 'Globex Ltd', 'globex.example')")
    q("INSERT INTO prospects VALUES ('p1', '', 'Pat', 'Doe', 'pat@acme.example', 'Acme IT', 'meeting')")
    q("INSERT INTO prospects VALUES ('p2', 'c1', 'Sam', '', 'sam@globex.example', '', 'replied')")
    # Sent: 2 on Dec 6 (one with microseconds, as Sellbird's isoformat writes), 1 on Dec 7,
    # 1 outside the 35 days, and rows that weren't sent.
    for i, (status, sent_at) in enumerate([
        ("sent", "2026-12-06T09:00:00.123456"), ("sent", "2026-12-06 23:59:59"), ("sent", "2026-12-07T08:00:00"),
        ("sent", "2026-10-01T08:00:00"), ("pending_review", None), ("failed", None),
    ]):
        q("INSERT INTO outbox (id, prospect_id, to_email, subject, body, status, sent_at) VALUES (?, 'p1', "
          "'pat@acme.example', 'Hi', 'SECRET BODY', ?, ?)", (f"o{i}", status, sent_at))
    # Replies on Dec 6: interested, accepted_offer, question; an inbound lead (not a reply).
    for i, intent in enumerate(["interested", "accepted_offer", "question", "new_lead"]):
        q("INSERT INTO conversations (id, prospect_id, thread_json, intent, created_at) VALUES (?, 'p2', ?, ?, "
          "'2026-12-06T10:00:00')", (f"cv{i}", json.dumps([{"content": "SECRET REPLY"}]), intent))
    q("INSERT INTO suppressions VALUES ('s1', 'address', 'pat@acme.example', 'bounced', 'bounce', '2026-12-05 10:00:00')")
    q("INSERT INTO suppressions VALUES ('s2', 'address', 'sam@globex.example', 'opted_out', 'reply', '2026-12-05 10:00:00')")
    q("INSERT INTO suppressions VALUES ('s3', 'domain', 'globex.example', 'bounced', 'imported', '2026-12-05 10:00:00')")
    q("INSERT INTO actions VALUES ('a1', 'opt_out', 'handler', ?, '2026-12-05 11:00:00')",
      (json.dumps({"prospect_email": "sam@globex.example", "message": "SECRET REPLY"}),))
    q("INSERT INTO actions VALUES ('a2', 'reply_after_opt_out', 'handler', '{}', '2026-12-05 11:00:00')")
    # Meetings: upcoming, recent past, no time but recent, too old, no time and old.
    for mid, pid, starts, created in [
        ("m-upcoming", "p1", "2026-12-10T14:00:00+01:00", "2026-12-06 10:00:00"),
        ("m-recent", "p2", "2026-11-20T10:00:00", "2026-11-15 10:00:00"),
        ("m-notime", "p2", None, "2026-12-06 10:00:00"),
        ("m-old", "p1", "2026-08-01T10:00:00", "2026-07-25 10:00:00"),
        ("m-notime-old", "p1", None, "2026-07-01 10:00:00"),
    ]:
        q("INSERT INTO meetings (id, prospect_id, starts_at, note, created_at) VALUES (?, ?, ?, 'SECRET NOTE', ?)",
          (mid, pid, starts, created))
    if slug is not None:
        q("INSERT INTO settings (key, value) VALUES ('jkm_client_slug', ?)", (slug,))
    db.commit()
    db.close()


INBOX_SECRETS = ("lee@initech.example", "SECRET INBOX REPLY", "SECRET DRAFT", "SECRET ANSWER")


def msg(sender: str, at: str, content: str = "SECRET INBOX REPLY") -> dict:
    """A thread message as Sellbird stores it (models/conversation.py Message)."""
    return {"sender": sender, "content": content, "timestamp": at}


def add_inbox_rows(path: Path) -> None:
    """Conversations for the inbox count, dated outside the 35-day stats window."""
    db = sqlite3.connect(path)
    q = db.execute
    rows = [
        # Waiting: their reply, nothing back.
        ("w-noanswer", "open", "interested", [msg("sellbird", "2026-09-01T09:00:00", "SECRET ANSWER"), msg("prospect", "2026-12-05T09:30:00.123456")]),
        # Waiting: their reply, our draft still pending approval in the outbox.
        ("w-draft", "open", "question", [msg("prospect", "2026-12-06T08:00:00")]),
        # Waiting: they wrote twice since our last message; waiting since the first.
        ("w-twice", "needs_human", "objection", [msg("sellbird", "2026-09-01T09:00:00", "SECRET ANSWER"), msg("prospect", "2026-12-04T07:00:00"), msg("prospect", "2026-12-06T07:00:00")]),
        # Answered: our reply is in the thread.
        ("a-thread", "open", "interested", [msg("prospect", "2026-12-01T10:00:00"), msg("sellbird", "2026-12-01T11:00:00", "SECRET ANSWER")]),
        # Answered: sent from the outbox after their message, though the thread append failed.
        ("a-outbox", "open", "question", [msg("prospect", "2026-12-02T10:00:00")]),
        # Answered by the old sender name from before the rename.
        ("a-harvey", "open", "question", [msg("prospect", "2026-12-02T10:00:00"), msg("harvey", "2026-12-02T11:00:00", "SECRET ANSWER")]),
        # Not waiting: closed (opt-out / not interested / closed by hand).
        ("c-closed", "closed", "unsubscribe", [msg("prospect", "2026-11-01T10:00:00")]),
        # Not a reply: an inbound form lead.
        ("n-lead", "open", "new_lead", [msg("prospect", "2026-11-01T10:00:00")]),
    ]
    for cid, status, intent, thread in rows:
        q("INSERT INTO conversations (id, prospect_id, thread_json, intent, status, created_at) VALUES (?, 'p2', ?, ?, ?, '2026-08-01 10:00:00')",
          (cid, json.dumps(thread), intent, status))
    q("INSERT INTO conversations (id, prospect_id, thread_json, intent, status, created_at) VALUES ('x-corrupt', 'p2', '{not json', 'question', 'open', '2026-08-01 10:00:00')")
    # The pending draft for w-draft, and a sent reply for a-outbox (after their message).
    q("INSERT INTO outbox (id, prospect_id, conversation_id, kind, to_email, subject, body, status, sent_at) VALUES "
      "('ob-draft', 'p2', 'w-draft', 'reply', 'lee@initech.example', 'Re: hi', 'SECRET DRAFT', 'pending_review', NULL)")
    q("INSERT INTO outbox (id, prospect_id, conversation_id, kind, to_email, subject, body, status, sent_at) VALUES "
      "('ob-sent', 'p2', 'a-outbox', 'reply', 'lee@initech.example', 'Re: hi', 'SECRET ANSWER', 'sent', '2026-12-02T12:00:00')")
    # A sent reply from BEFORE w-noanswer's latest message doesn't answer it.
    q("INSERT INTO outbox (id, prospect_id, conversation_id, kind, to_email, subject, body, status, sent_at) VALUES "
      "('ob-old', 'p2', 'w-noanswer', 'reply', 'lee@initech.example', 'Re: hi', 'SECRET ANSWER', 'sent', '2026-09-01T09:00:00')")
    db.commit()
    db.close()


class SyncSellbirdTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "sellbird.db"

    def tearDown(self):
        self.tmp.cleanup()

    def payload(self, slug="test-msp"):
        build_db(self.path, slug)
        conn = sync.open_readonly(str(self.path))
        try:
            sync.check_database(conn, "test-msp")
            return sync.build_payload(conn, NOW)
        finally:
            conn.close()

    def test_daily_counts(self):
        days = {d["day"]: d for d in self.payload()["days"]}
        self.assertEqual(len(days), 35)
        self.assertEqual(min(days), "2026-11-03")
        self.assertEqual(max(days), "2026-12-07")
        self.assertEqual(days["2026-12-06"]["sent"], 2)
        self.assertEqual(days["2026-12-07"]["sent"], 1)
        self.assertEqual(days["2026-12-06"]["replies"], 3)
        self.assertEqual(days["2026-12-06"]["positive_replies"], 2)
        self.assertEqual(days["2026-12-05"]["bounces"], 1)
        self.assertEqual(days["2026-12-05"]["opt_outs"], 1)
        self.assertEqual(days["2026-12-06"]["meetings_booked"], 2)
        self.assertEqual(days["2026-11-15"]["meetings_booked"], 1)
        self.assertEqual(sum(d["sent"] for d in days.values()), 3)
        for d in days.values():
            self.assertEqual(set(d), {"day", "sent", "replies", "positive_replies", "meetings_booked", "bounces", "opt_outs"})

    def test_meetings_window_and_fields(self):
        meetings = {m["source_id"]: m for m in self.payload()["meetings"]}
        self.assertEqual(set(meetings), {"m-upcoming", "m-recent", "m-notime"})
        self.assertEqual(meetings["m-upcoming"], {
            "source_id": "m-upcoming", "company": "Acme IT", "contact_name": "Pat Doe",
            "meeting_at": "2026-12-10T13:00:00Z", "status": "booked"})
        self.assertEqual(meetings["m-recent"]["meeting_at"], "2026-11-20T10:00:00Z")
        self.assertEqual(meetings["m-recent"]["company"], "Globex Ltd")  # from companies when the prospect has none
        self.assertIsNone(meetings["m-notime"]["meeting_at"])

    def test_no_email_address_or_message_text_in_payload(self):
        text = json.dumps(self.payload())
        self.assertNotIn("@", text)
        for secret in SECRET_TEXTS:
            self.assertNotIn(secret, text)

    def test_a_name_holding_an_address_is_dropped(self):
        self.assertEqual(sync._clean_text("Pat <pat@acme.example>"), "")
        self.assertEqual(sync._clean_text("  Acme   IT "), "Acme IT")
        self.assertEqual(len(sync._clean_text("x" * 500)), 200)

    def test_refuses_without_the_client_slug_and_prints_the_sql(self):
        build_db(self.path, slug=None)
        err = io.StringIO()
        with contextlib.redirect_stderr(err), contextlib.redirect_stdout(io.StringIO()) as out:
            code = sync.main(["--db", str(self.path), "--client", "test-msp", "--dry-run"])
        self.assertEqual(code, 1)
        self.assertEqual(out.getvalue(), "")
        self.assertIn(sync.set_slug_sql("test-msp"), err.getvalue())
        self.assertIn("'jkm_client_slug', 'test-msp'", sync.set_slug_sql("test-msp"))

    def test_refuses_another_clients_database(self):
        build_db(self.path, slug="other-client")
        with contextlib.redirect_stderr(io.StringIO()) as err, contextlib.redirect_stdout(io.StringIO()) as out:
            code = sync.main(["--db", str(self.path), "--client", "test-msp", "--dry-run"])
        self.assertEqual(code, 1)
        self.assertEqual(out.getvalue(), "")
        self.assertIn("belongs to 'other-client'", err.getvalue())

    def test_dry_run_prints_the_payload(self):
        build_db(self.path)
        with contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()) as out:
            code = sync.main(["--db", str(self.path), "--client", "test-msp", "--dry-run"])
        self.assertEqual(code, 0)
        printed = json.loads(out.getvalue())
        self.assertEqual(set(printed), {"days", "meetings"})
        self.assertEqual(len(printed["days"]), 35)

    def test_database_is_opened_read_only(self):
        build_db(self.path)
        conn = sync.open_readonly(str(self.path))
        try:
            with self.assertRaises(sqlite3.OperationalError):
                conn.execute("INSERT INTO settings (key, value) VALUES ('x', 'y')")
        finally:
            conn.close()

    def test_url_rules(self):
        self.assertEqual(sync.check_url("https://jkm.example/api/sync/sellbird"), "https://jkm.example/api/sync/sellbird")
        self.assertEqual(sync.check_url("http://localhost:3000/api/sync/sellbird"), "http://localhost:3000/api/sync/sellbird")
        self.assertEqual(sync.check_url("http://127.0.0.1:3000/x"), "http://127.0.0.1:3000/x")
        for bad in ("http://jkm.example/api/sync/sellbird", "http://localhost.evil.example/x", "ftp://jkm.example", "", "jkm.example"):
            with self.assertRaises(sync.SyncError, msg=bad):
                sync.check_url(bad)

    def test_token_env_name(self):
        self.assertEqual(sync.token_env_name("test-msp"), "JKM_SYNC_TOKEN_TEST_MSP")

    @mock.patch.dict(os.environ, {"JKM_SYNC_TOKEN_TEST_MSP": ""})
    def test_missing_token_stops_before_reading_the_database(self):
        with contextlib.redirect_stderr(io.StringIO()) as err:
            code = sync.main(["--db", "does-not-exist.db", "--client", "test-msp", "--url", "https://jkm.example/x"])
        self.assertEqual(code, 1)
        self.assertIn("JKM_SYNC_TOKEN_TEST_MSP", err.getvalue())


if __name__ == "__main__":
    unittest.main()


class InboxTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "sellbird.db"
        build_db(self.path, "jkm")
        add_inbox_rows(self.path)

    def tearDown(self):
        self.tmp.cleanup()

    def payload(self, include_inbox=True):
        conn = sync.open_readonly(str(self.path))
        try:
            sync.check_database(conn, "jkm")
            return sync.build_payload(conn, NOW, include_inbox=include_inbox)
        finally:
            conn.close()

    def test_waiting_counts_unanswered_replies_including_pending_drafts(self):
        # w-noanswer, w-draft (draft pending approval) and w-twice wait; everything else doesn't.
        self.assertEqual(self.payload()["inbox"], {"waiting": 3, "oldest_waiting_at": "2026-12-04T07:00:00Z"})

    def test_answered_closed_and_inbound_leads_do_not_count(self):
        conn = sync.open_readonly(str(self.path))
        try:
            base = sync.inbox(conn)
        finally:
            conn.close()
        # Answer w-twice (the oldest): it stops counting, and the oldest moves on to w-noanswer.
        db = sqlite3.connect(self.path)
        db.execute("UPDATE conversations SET thread_json = ? WHERE id = 'w-twice'",
                   (json.dumps([msg("prospect", "2026-12-04T07:00:00"), msg("sellbird", "2026-12-06T09:00:00", "SECRET ANSWER")]),))
        db.commit()
        db.close()
        conn = sync.open_readonly(str(self.path))
        try:
            after = sync.inbox(conn)
        finally:
            conn.close()
        self.assertEqual(base["waiting"], 3)
        self.assertEqual(after, {"waiting": 2, "oldest_waiting_at": "2026-12-05T09:30:00Z"})

    def test_nothing_waiting_is_zero_and_null(self):
        db = sqlite3.connect(self.path)
        db.execute("UPDATE conversations SET status = 'closed'")
        db.commit()
        db.close()
        self.assertEqual(self.payload()["inbox"], {"waiting": 0, "oldest_waiting_at": None})

    def test_inbox_is_only_counts_and_one_timestamp_no_text_or_addresses(self):
        payload = self.payload()
        self.assertEqual(set(payload["inbox"]), {"waiting", "oldest_waiting_at"})
        text = json.dumps(payload)
        self.assertNotIn("@", text)
        for secret in SECRET_TEXTS + INBOX_SECRETS:
            self.assertNotIn(secret, text)

    def test_inbox_is_sent_only_for_jkm(self):
        self.assertNotIn("inbox", self.payload(include_inbox=False))
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(sync.main(["--db", str(self.path), "--client", "jkm", "--dry-run"]), 0)
        self.assertIn("inbox", json.loads(out.getvalue()))

        other = Path(self.tmp.name) / "client.db"
        build_db(other, "test-msp")
        add_inbox_rows(other)
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(sync.main(["--db", str(other), "--client", "test-msp", "--dry-run"]), 0)
        self.assertNotIn("inbox", json.loads(out.getvalue()))
