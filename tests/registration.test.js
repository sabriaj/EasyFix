import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import crypto from "node:crypto";
import { sendError } from "../lib/http.js";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const server = read("server.js");
const body = { name: "Test", surname: "User", email: "test@example.org", password: "password123" };

for (const file of ["login.html", "register.html"]) {
  test(file + " blocks unchecked submission and sends acceptance when checked", async () => {
    const html = read(file);
    const pro = file === "register.html";
    const input = html.match(/<input id="legalAccepted"[^>]*>/)[0];
    assert.match(input, /type="checkbox".*required/);
    assert.doesNotMatch(input, /\bchecked\b/);
    const requests = [];
    const fields = {};
    const document = {
      documentElement: { setAttribute() {} },
      getElementById(id) {
        return fields[id] ??= {
          value: "12345678", files: [], checked: false,
          parentElement: { classList: { toggle() {} } },
          classList: { toggle() {}, add() {}, remove() {} },
          addEventListener(event, fn) { this[event] = fn; }
        };
      }
    };
    const apiAuthFetch = async (url, init) => {
      requests.push([url, JSON.parse(init.body)]);
      return { ok: false, json: async () => ({}) };
    };
    const window = {
      EASYFIX_CONFIG: { API_URL: "", pagePath: String },
      EASYFIX_AUTH: { apiAuthFetch, translateApiError: String },
      EASYFIX_I18N: { t: String, getLang: () => "sq", applyTranslations() {} }
    };
    const ctx = {
      document, window, apiAuthFetch, API_URL: "", translateApiError: String,
      emailVerified: true, REGISTER_CATEGORY_LIMIT: 2, showStatus() {},
      getPhoneConfig: () => ({ maxDigits: 8 }), buildFullPhone: String,
      getSelectedRegisterCategories: () => ["test"]
    };
    if (pro) {
      const code = read("code.js");
      const start = code.indexOf("const legalAccepted");
      const end = code.indexOf("\n}", code.indexOf("submitBtn.disabled = false"));
      runInNewContext(code.slice(start, end + 2), ctx);
    } else {
      runInNewContext(html.split("<script>")[1].split("</script>")[0], ctx);
      assert.equal(fields.legalAccepted.disabled, true);
      fields.toggleBtn.click();
      assert.equal(fields.legalAccepted.disabled, false);
    }
    const submit = pro ? ctx.submitRegister : fields.authForm.submit;
    await submit({ preventDefault() {} });
    assert.equal(requests.length, 0);
    fields.legalAccepted.checked = true;
    await submit({ preventDefault() {} });
    assert.equal(requests[0][0], pro ? "/pro/signup" : "/user/signup");
    assert.equal(requests[0][1].legalAccepted, true);
  });
}

// Exercise actual route handlers without starting Mongo, mail or payment services.
function fixture() {
  const routes = {};
  const db = {};
  const context = {
    app: { post(path, limiter, handler) { routes[path] = handler; } },
    authRateLimiter: null, emailOtpVerifyLimiter: null, EMAIL_OTP_MAX_ATTEMPTS: 5,
    crypto, resend: {}, SALT: 10, sendError, log() {}, errorWithTime(label, error) { throw error; },
    normalizeEmail: String, isValidEmail: Boolean, validatePasswordValue: Boolean,
    validateNameLike: Boolean, validateAddressLike: Boolean, sha256Hex: String,
    bcrypt: { hash: String, compare: (value, hash) => value === hash },
    appendUserSessionCookie() {},
    User: {
      findOne: () => db.user,
      create(data) { db.user = data; return data; }
    },
    PendingSignup: class {
      constructor(data) { Object.assign(this, data); }
      static findOne() { return db.pending; }
      static deleteOne() { delete db.pending; }
    },
    issuePendingSignupVerificationCode(data) {
      db.pending = { ...data, email_otp_hash: "123456", email_otp_expires: Date.now() + 60000 };
    }
  };
  const block = (start, end) => server.slice(server.indexOf(start), server.indexOf(end, server.indexOf(start)));
  runInNewContext(block("const LEGAL_REVISION", 'app.post("/pro/rollback-signup"') +
    block('app.post("/user/login"', "async function handleSendUserVerification"), context);
  return {
    db,
    async post(path, payload, lang = "en") {
      const res = { status(code) { this.code = code; return this; }, json(data) { return { status: this.code, ...data }; } };
      return routes[path]({ body: payload, get: () => lang }, res);
    }
  };
}

for (const path of ["/user/signup", "/pro/signup"]) {
  test(path + " requires explicit boolean acceptance before any writes", async () => {
    const { db, post } = fixture();
    for (const legalAccepted of [undefined, false, "true", 1]) {
      const messages = new Set();
      for (const lang of ["sq", "mk", "en"]) {
        const result = await post(path, { ...body, legalAccepted }, lang);
        assert.equal(result.status, 400);
        assert.equal(result.error_code, "LEGAL_REQUIRED");
        messages.add(result.message);
      }
      assert.equal(messages.size, 3);
    }
    assert.deepEqual(db, {});
    const result = await post(path, { ...body, legalAccepted: true });
    assert.equal(result.success, true);
    if (path === "/user/signup") {
      assert.equal(result.requiresVerification, true);
      const timestamp = db.pending.legal_accepted_at;
      assert.equal((await post("/auth/verify-email", { ...body, code: "123456" })).verified, true);
      assert.equal(db.user.legal_accepted_at, timestamp);
    } else {
      assert.ok(result.sessionToken);
    }
    assert.ok(Number.isFinite(db.user.legal_accepted_at.getTime()));
    assert.ok(db.user.legal_revision);
  });
}

test("old pending signups cannot create accounts, existing accounts still log in", async () => {
  const { db, post } = fixture();
  db.pending = { email_otp_hash: "123456", email_otp_expires: Date.now() + 60000 };
  assert.equal((await post("/auth/verify-email", { ...body, code: "123456" })).error_code, "LEGAL_REQUIRED");
  assert.equal(db.user, undefined);
  db.user = { password_hash: body.password, save() {} };
  assert.equal((await post("/user/login", body)).success, true);
  assert.equal(db.user.legal_accepted_at, undefined);
  assert.equal(db.user.legal_revision, undefined);
});
