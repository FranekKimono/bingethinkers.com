import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalOAuthBase,
  renderAuthRedirect,
  renderCallbackPage,
  timingSafeEqualStrings,
} from "../server/utils/oauth-html.ts";

test("canonicalOAuthBase normalizes www and bare pages.dev to primary production origin", () => {
  assert.equal(
    canonicalOAuthBase(new URL("https://www.bingethinkers.com/api/auth")),
    "https://bingethinkers.com",
  );
  assert.equal(
    canonicalOAuthBase(new URL("https://bingethinkers-com.pages.dev/api/auth")),
    "https://bingethinkers.com",
  );
  assert.equal(
    canonicalOAuthBase(new URL("https://dev.bingethinkers-com.pages.dev/api/auth")),
    "https://dev.bingethinkers-com.pages.dev",
  );
  assert.equal(
    canonicalOAuthBase(
      new URL("https://www.bingethinkers.com/api/auth"),
      "https://custom.example.com/",
    ),
    "https://custom.example.com",
  );
});

test("timingSafeEqualStrings matches identical values and rejects mismatches", () => {
  assert.equal(timingSafeEqualStrings("abc-123", "abc-123"), true);
  assert.equal(timingSafeEqualStrings("abc-123", "abc-124"), false);
  assert.equal(timingSafeEqualStrings("abc", "abcd"), false);
});

test("OAuth HTML pages include matching CSP nonces and deny framing", () => {
  const redirect = renderAuthRedirect("https://github.com/login/oauth/authorize?client_id=test");
  const csp = redirect.headers["Content-Security-Policy"];
  const nonceMatch = csp.match(/'nonce-([^']+)'/);
  assert.ok(nonceMatch, "Expected CSP nonce");
  assert.ok(redirect.html.includes(`<script nonce="${nonceMatch[1]}">`));
  assert.equal(redirect.headers["x-frame-options"], "DENY");

  const cb = renderCallbackPage("error", { error: "redirect_uri_mismatch" });
  const cbNonce = cb.headers["Content-Security-Policy"].match(/'nonce-([^']+)'/);
  assert.ok(cbNonce, "Expected callback CSP nonce");
  assert.ok(cb.html.includes(`<script nonce="${cbNonce[1]}">`));
});
