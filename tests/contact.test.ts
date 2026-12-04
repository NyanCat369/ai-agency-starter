import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { bookingUrl, contactEmail, mailtoHref } from "../lib/contact.ts";

beforeEach(() => {
  for (const key of ["NEXT_PUBLIC_BOOKING_URL", "NEXT_PUBLIC_CONTACT_EMAIL"]) delete process.env[key];
});

test("booking URL is null when missing or blank, so the button is hidden", () => {
  assert.equal(bookingUrl(undefined), null);
  assert.equal(bookingUrl(""), null);
  assert.equal(bookingUrl("   "), null);
  assert.equal(bookingUrl(), null);
});

test("booking URL accepts https links only", () => {
  assert.equal(bookingUrl("https://cal.example.com/jkm/intro"), "https://cal.example.com/jkm/intro");
  assert.equal(bookingUrl("  https://cal.example.com/intro  "), "https://cal.example.com/intro");
  assert.equal(bookingUrl("http://cal.example.com/intro"), null);
  assert.equal(bookingUrl("javascript:alert(1)"), null);
  assert.equal(bookingUrl("data:text/html,hi"), null);
  assert.equal(bookingUrl("#audit"), null);
  assert.equal(bookingUrl("not a url"), null);
});

test("booking URL reads NEXT_PUBLIC_BOOKING_URL", () => {
  process.env.NEXT_PUBLIC_BOOKING_URL = "https://cal.example.com/intro";
  assert.equal(bookingUrl(), "https://cal.example.com/intro");
});

test("contact email is null when missing or malformed, so the link is hidden", () => {
  assert.equal(contactEmail(undefined), null);
  assert.equal(contactEmail(""), null);
  assert.equal(contactEmail(), null);
  assert.equal(contactEmail("hello"), null);
  assert.equal(contactEmail("hello@example"), null);
  assert.equal(contactEmail("a b@example.com"), null);
  assert.equal(contactEmail("hello@example.com?bcc=x@y.com"), null);
});

test("contact email reads NEXT_PUBLIC_CONTACT_EMAIL and builds a mailto link", () => {
  process.env.NEXT_PUBLIC_CONTACT_EMAIL = " hello@example.com ";
  assert.equal(contactEmail(), "hello@example.com");
  assert.equal(mailtoHref("hello@example.com"), "mailto:hello@example.com");
});
