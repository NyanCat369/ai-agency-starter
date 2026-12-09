"""Send one client's Sellbird numbers and meetings to the JKM client portal.

Usage:
    python scripts/sync_sellbird.py --db C:\\sellbird\\data\\sellbird.db --client test-msp [--dry-run] [--url https://...]

- The token comes from the environment, JKM_SYNC_TOKEN_<SLUG> (test-msp ->
  JKM_SYNC_TOKEN_TEST_MSP). The URL comes from --url or JKM_SYNC_URL and must be
  https://, except for localhost.
- The database is opened read-only. The script refuses to run unless the
  Sellbird settings table says this database belongs to --client (key
  jkm_client_slug), so one client's numbers can't be sent under another's token.
- It recomputes the last 35 UTC days and sends the meetings from the last 90
  days plus every upcoming one. The portal replaces its copy of that window.
- Only counts, dates, company and contact names and meeting status are sent:
  never an email address, an email body, reply text or a note.
- For JKM's own database (--client jkm) it also sends "inbox": how many
  prospect replies are waiting for an answer and since when (a count and one
  timestamp). Other clients' syncs never include it.
- --dry-run prints the payload and sends nothing (no token or URL needed).

Python 3.11+, standard library only.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sqlite3
import sys
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

SLUG = re.compile(r"^[a-z0-9-]{2,40}$")
SLUG_KEY = "jkm_client_slug"
DAYS = 35
MEETING_WINDOW_DAYS = 90
MAX_MEETINGS = 500  # the endpoint's limit
TEXT_MAX = 200
SOURCE_ID = re.compile(r"^[A-Za-z0-9_.:-]{1,100}$")
EMAIL = re.compile(r"[^\s@\"'<>]+@[^\s@\"'<>]+\.[A-Za-z]{2,}")
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}

# Sellbird's own definitions (sellbird/dashboard.py _METRIC_SQL, sellbird/agents/handler.py):
# - a reply is a conversation, dated when it started; inbound form leads
#   (intent 'new_lead') are not replies to the campaign;
# - positive is the conversation's intent 'interested' or 'accepted_offer';
# - a bounce is an address suppression with reason 'bounced' written by the
#   bounce handler; an opt-out is an 'opt_out' action.
POSITIVE_INTENTS = ("interested", "accepted_offer")
PORTAL_STATUSES = {"booked", "held", "no_show", "cancelled", "rescheduled"}
STATUS_ALIASES = {"canceled": "cancelled", "noshow": "no_show", "no-show": "no_show"}

REQUIRED_TABLES = ("settings", "outbox", "conversations", "meetings", "prospects", "suppressions", "actions")

# JKM's own Sellbird (the portal's internal client); only its sync carries "inbox".
INTERNAL_CLIENT = "jkm"

# Replies waiting (sellbird/models/conversation.py, agents/handler.py, agents/sender.py):
# - a conversation's thread_json is a list of messages; sender "prospect" is
#   them, anything else ("sellbird", or "harvey" from before the rename) is us;
# - an answer is appended to the thread only once it is sent, so a reply whose
#   draft is still pending approval in the outbox ends with their message:
#   it is waiting, as it should be;
# - a sent outbox reply (kind 'reply', status 'sent') for the conversation
#   after their last message also counts as answered, in case the thread
#   append failed;
# - closed conversations (opt-outs, "not interested", or closed by hand) need
#   no answer; inbound form leads (intent 'new_lead') aren't replies.
INBOX_SQL = (
    "SELECT id, thread_json, created_at FROM conversations "
    "WHERE COALESCE(status, '') != 'closed' AND COALESCE(intent, '') != 'new_lead'"
)
SENT_REPLIES_SQL = (
    "SELECT conversation_id, MAX(sent_at) FROM outbox "
    "WHERE kind = 'reply' AND status = 'sent' AND COALESCE(conversation_id, '') != '' "
    "GROUP BY conversation_id"
)

DAILY_SQL = {
    "sent": "SELECT date(sent_at) AS d, COUNT(*) FROM outbox "
            "WHERE status = 'sent' AND date(sent_at) BETWEEN ? AND ? GROUP BY d",
    "replies": "SELECT date(created_at) AS d, COUNT(*) FROM conversations "
               "WHERE COALESCE(intent, '') != 'new_lead' AND date(created_at) BETWEEN ? AND ? GROUP BY d",
    "positive_replies": "SELECT date(created_at) AS d, COUNT(*) FROM conversations "
                        "WHERE intent IN (?, ?) AND date(created_at) BETWEEN ? AND ? GROUP BY d",
    "meetings_booked": "SELECT date(created_at) AS d, COUNT(*) FROM meetings "
                       "WHERE status = 'booked' AND date(created_at) BETWEEN ? AND ? GROUP BY d",
    "bounces": "SELECT date(created_at) AS d, COUNT(*) FROM suppressions "
               "WHERE kind = 'address' AND reason = 'bounced' AND source = 'bounce' "
               "AND date(created_at) BETWEEN ? AND ? GROUP BY d",
    "opt_outs": "SELECT date(created_at) AS d, COUNT(*) FROM actions "
                "WHERE action_type = 'opt_out' AND date(created_at) BETWEEN ? AND ? GROUP BY d",
}

MEETINGS_SQL = (
    "SELECT m.id, m.starts_at, m.status, m.created_at, p.first_name, p.last_name, "
    "COALESCE(NULLIF(p.company, ''), c.name, '') AS company "
    "FROM meetings m LEFT JOIN prospects p ON p.id = m.prospect_id "
    "LEFT JOIN companies c ON c.id = p.company_id"
)


class SyncError(Exception):
    """A reason to stop, printed as is."""


def set_slug_sql(slug: str) -> str:
    return (
        "INSERT INTO settings (key, value, updated_at) "
        f"VALUES ('{SLUG_KEY}', '{slug}', CURRENT_TIMESTAMP) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP;"
    )


def open_readonly(path: str) -> sqlite3.Connection:
    p = Path(path)
    if not p.is_file():
        raise SyncError(f"No database at {path}")
    return sqlite3.connect(f"{p.resolve().as_uri()}?mode=ro", uri=True)


def check_database(conn: sqlite3.Connection, client: str) -> None:
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    missing = [t for t in REQUIRED_TABLES if t not in tables]
    if missing:
        raise SyncError(f"This doesn't look like an up-to-date Sellbird database (missing: {', '.join(missing)}).")
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (SLUG_KEY,)).fetchone()
    if row is None:
        raise SyncError(
            f"This database isn't marked as belonging to a client. If it is {client}'s, set it with:\n\n"
            f"    {set_slug_sql(client)}\n"
        )
    if row[0] != client:
        raise SyncError(f"This database belongs to '{row[0]}', not '{client}'. Nothing was sent.")


def _clean_text(value: object) -> str:
    """At most TEXT_MAX characters, and never anything that looks like an email address."""
    text = " ".join(str(value or "").split())
    return "" if "@" in text else text[:TEXT_MAX]


def _parse_utc(value: object) -> datetime | None:
    """A stored timestamp as aware UTC. Sellbird stores naive UTC."""
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).strip())
    except ValueError:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def daily_stats(conn: sqlite3.Connection, today: date) -> list[dict]:
    first = today - timedelta(days=DAYS - 1)
    span = (first.isoformat(), today.isoformat())
    days = {(first + timedelta(days=i)).isoformat(): dict.fromkeys(DAILY_SQL, 0) for i in range(DAYS)}
    for metric, sql in DAILY_SQL.items():
        args = (*POSITIVE_INTENTS, *span) if metric == "positive_replies" else span
        for d, n in conn.execute(sql, args):
            if d in days:
                days[d][metric] = int(n)
    return [{"day": d, **counts} for d, counts in days.items()]


def meetings(conn: sqlite3.Connection, now: datetime) -> list[dict]:
    cutoff = now - timedelta(days=MEETING_WINDOW_DAYS)
    out = []
    for source_id, starts_at, status, created_at, first, last, company in conn.execute(MEETINGS_SQL):
        when = _parse_utc(starts_at)
        if (when or _parse_utc(created_at) or cutoff - timedelta(days=1)) < cutoff:
            continue
        if not SOURCE_ID.match(str(source_id or "")):
            print(f"Skipped a meeting with an unexpected id ({len(str(source_id or ''))} characters).", file=sys.stderr)
            continue
        status = str(status or "booked").strip().lower()
        status = STATUS_ALIASES.get(status, status)
        out.append({
            "source_id": str(source_id),
            "company": _clean_text(company),
            "contact_name": _clean_text(" ".join(x for x in (first, last) if x)),
            "meeting_at": _iso(when) if when else None,
            "status": status if status in PORTAL_STATUSES else "booked",
        })
    if len(out) > MAX_MEETINGS:
        raise SyncError(f"{len(out)} meetings in the window; the portal takes at most {MAX_MEETINGS}. Nothing was sent.")
    return out


def inbox(conn: sqlite3.Connection) -> dict:
    """Prospect replies with nothing sent back yet, and since when the oldest has waited.

    Only the senders and timestamps of thread messages are read; no message
    text or address leaves this function.
    """
    sent_replies = {cid: _parse_utc(at) for cid, at in conn.execute(SENT_REPLIES_SQL)}
    waiting = 0
    oldest: datetime | None = None
    for convo_id, thread_json, created_at in conn.execute(INBOX_SQL):
        try:
            thread = json.loads(thread_json or "[]")
        except (TypeError, ValueError):
            continue
        messages = [m for m in thread if isinstance(m, dict)] if isinstance(thread, list) else []
        if not messages or messages[-1].get("sender") != "prospect":
            continue
        # They may have written several times since our last message: they have
        # been waiting since the first of those.
        first = len(messages) - 1
        while first > 0 and messages[first - 1].get("sender") == "prospect":
            first -= 1
        since = _parse_utc(messages[first].get("timestamp")) or _parse_utc(created_at)
        answered_at = sent_replies.get(convo_id)
        last_theirs = _parse_utc(messages[-1].get("timestamp"))
        if answered_at and last_theirs and answered_at >= last_theirs:
            continue
        waiting += 1
        if since and (oldest is None or since < oldest):
            oldest = since
    return {"waiting": waiting, "oldest_waiting_at": _iso(oldest) if oldest else None}


def build_payload(conn: sqlite3.Connection, now: datetime, include_inbox: bool = False) -> dict:
    payload = {"days": daily_stats(conn, now.date()), "meetings": meetings(conn, now)}
    if include_inbox:
        payload["inbox"] = inbox(conn)
    if EMAIL.search(json.dumps(payload)):
        raise SyncError("The payload contains something that looks like an email address. Nothing was sent.")
    return payload


def token_env_name(client: str) -> str:
    return "JKM_SYNC_TOKEN_" + client.upper().replace("-", "_")


def check_url(url: str) -> str:
    parts = urlsplit(url)
    if parts.scheme == "https" and parts.hostname:
        return url
    if parts.scheme == "http" and parts.hostname in LOCAL_HOSTS:
        return url
    raise SyncError("The URL must start with https:// (http:// is allowed only for localhost).")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    # A redirect would resend the token somewhere else; treat it as an error.
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def send(url: str, token: str, payload: dict) -> dict:
    body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    req = urllib.request.Request(url, data=body, method="POST", headers={
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "User-Agent": "jkm-sellbird-sync/1",
    })
    opener = urllib.request.build_opener(_NoRedirect)
    try:
        with opener.open(req, timeout=30) as res:
            return json.loads(res.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = e.read(2000).decode("utf-8", "replace").strip()
        raise SyncError(f"The portal answered {e.code}{': ' + detail if detail else ''}") from None
    except urllib.error.URLError as e:
        raise SyncError(f"Couldn't reach the portal: {e.reason}") from None


def summary(payload: dict) -> str:
    totals = {k: sum(d[k] for d in payload["days"]) for k in DAILY_SQL}
    upcoming = sum(1 for m in payload["meetings"] if m["meeting_at"] and m["meeting_at"] > _iso(datetime.now(timezone.utc)))
    first, last = payload["days"][0]["day"], payload["days"][-1]["day"]
    return (
        f"{len(payload['days'])} days ({first} to {last}): "
        + ", ".join(f"{k} {v}" for k, v in totals.items())
        + f"\n{len(payload['meetings'])} meetings ({upcoming} upcoming)"
        + (
            f"\nInbox: {payload['inbox']['waiting']} waiting"
            + (f", oldest since {payload['inbox']['oldest_waiting_at']}" if payload["inbox"]["oldest_waiting_at"] else "")
            if "inbox" in payload
            else ""
        )
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Send one client's Sellbird numbers to the JKM portal.")
    parser.add_argument("--db", required=True, help="path to the client's sellbird.db")
    parser.add_argument("--client", required=True, help="the client's portal slug, e.g. test-msp")
    parser.add_argument("--url", help="the sync endpoint (default: $JKM_SYNC_URL)")
    parser.add_argument("--dry-run", action="store_true", help="print the payload and send nothing")
    args = parser.parse_args(argv)

    try:
        if not SLUG.match(args.client):
            raise SyncError("--client must be 2-40 lowercase letters, digits or hyphens.")
        url = token = None
        if not args.dry_run:
            url = check_url(args.url or os.environ.get("JKM_SYNC_URL", ""))
            token = os.environ.get(token_env_name(args.client), "").strip()
            if not token:
                raise SyncError(f"Set {token_env_name(args.client)} to this client's sync token.")
        conn = open_readonly(args.db)
        try:
            check_database(conn, args.client)
            payload = build_payload(conn, datetime.now(timezone.utc), include_inbox=args.client == INTERNAL_CLIENT)
        finally:
            conn.close()
    except (SyncError, sqlite3.Error) as e:
        print(e, file=sys.stderr)
        return 1

    if args.dry_run:
        print(json.dumps(payload, indent=2))
        print("\nDry run, nothing sent.\n" + summary(payload), file=sys.stderr)
        return 0
    try:
        result = send(url, token, payload)
    except SyncError as e:
        print(e, file=sys.stderr)
        return 1
    print(f"Synced {args.client}: {result.get('days')} days, {result.get('meetings')} meetings.\n" + summary(payload))
    return 0


if __name__ == "__main__":
    sys.exit(main())
