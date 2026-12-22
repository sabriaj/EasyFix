import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const moduleSource = read("analytics-consent.js");
const key = "easyfix_analytics_consent";
const disabled = "ga-disable-G-CWDYCJ09D8";
const saved = analytics => JSON.stringify({ version: 1, analytics });

function events() {
  const listeners = new Map();
  return {
    addEventListener(name, listener) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(listener);
    },
    emit(name, event = {}) {
      for (const listener of listeners.get(name) || []) listener(event);
    }
  };
}

function element() {
  return {
    ...events(),
    style: {},
    append() {},
    querySelector() { return null; },
    attributes: {},
    dataset: {},
    hidden: false,
    focused: false,
    setAttribute(name, value) { this.attributes[name] = value; },
    focus() { this.focused = true; },
    remove() { this.removed = true; }
  };
}

function browser({
  url = "https://easyfix.services/",
  referrer = "",
  store = new Map(),
  unavailable = false,
  writeFails = false,
  assetUrl = "https://easyfix.services/analytics-consent.js"
} = {}) {
  const controls = Object.fromEntries(
    ["settings", "title", "description", "accept", "reject", "unavailable"].map(name => [
      name, { ...element(), dataset: { consent: name } }
    ])
  );
  const panel = element();
  const scripts = [];
  const cookieWrites = [];
  const sessionStorage = new Map([["easyfix_selected_public_firm", "listing"]]);
  const document = {
    ...events(),
    readyState: "complete",
    referrer,
    documentElement: { lang: "en", setAttribute() {} },
    currentScript: { src: assetUrl, dataset: { consentOnly: "true" } },
    querySelector() { return null; },
    body: { append() {}, classList: { contains: () => false } },
    head: { append(script) { scripts.push(script); } },
    createElement(name) {
      const node = element();
      if (name === "div") {
        node.querySelector = selector => selector === "section"
          ? panel : controls[selector.split('"')[1]];
        node.querySelectorAll = () => Object.values(controls);
      }
      return node;
    },
    set cookie(value) { cookieWrites.push(value); }
  };
  const localStorage = {
    getItem(name) {
      if (unavailable) throw new Error("Storage blocked");
      return store.get(name) ?? null;
    },
    setItem(name, value) {
      if (unavailable || writeFails) throw new Error("Storage blocked");
      store.set(name, value);
    },
    removeItem(name) {
      if (unavailable || writeFails) throw new Error("Storage blocked");
      store.delete(name);
    }
  };
  const window = { ...events(), localStorage, sessionStorage, location: new URL(url) };
  const context = { window, document, localStorage, URL };
  runInNewContext(read("i18n.js"), context);
  const start = () => runInNewContext(moduleSource, context);
  start();
  return {
    window, store, scripts, cookieWrites, controls, panel, sessionStorage, start,
    choose(choice) { controls[choice].emit("click"); },
    commands() { return JSON.parse(JSON.stringify(Array.from(window.dataLayer || [], args => [...args]))); }
  };
}

test("missing, invalid and inaccessible preferences keep analytics off", () => {
  for (const value of [undefined, "{", saved("maybe"), JSON.stringify({ version: 2, analytics: "accepted" })]) {
    const store = new Map(value === undefined ? [] : [[key, value]]);
    const tab = browser({ store });
    assert.equal(tab.window[disabled], true);
    assert.equal(tab.scripts.length, 0);
    assert.deepEqual(tab.commands(), []);
    assert.deepEqual(tab.cookieWrites, []);
    assert.equal(tab.panel.hidden, false);
  }
  const blocked = browser({ unavailable: true });
  blocked.choose("accept");
  assert.equal(blocked.window[disabled], true);
  assert.equal(blocked.scripts.length, 0);
  assert.equal(blocked.controls.unavailable.hidden, false);
});

test("acceptance loads once, initializes once, and persists across pages", () => {
  const store = new Map();
  const tab = browser({ store });
  tab.choose("accept");
  assert.equal(tab.panel.hidden, true);
  assert.equal(browser({ store }).panel.hidden, true);
  tab.choose("accept");
  tab.start();
  assert.equal(store.get(key), saved("accepted"));
  assert.equal(tab.scripts.length, 1);
  assert.equal(tab.scripts[0].referrerPolicy, "no-referrer");
  assert.match(tab.scripts[0].src, /^https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-CWDYCJ09D8$/);
  assert.deepEqual(tab.commands(), []);
  tab.scripts[0].emit("load");
  tab.window.emit("pageshow");
  assert.equal(tab.window[disabled], false);
  assert.equal(tab.commands().filter(([name]) => name === "config").length, 1);
  assert.equal(tab.commands().filter(([name]) => name === "event").length, 1);
  const next = browser({ url: "https://easyfix.services/contact.html", store });
  assert.equal(next.scripts.length, 1);
  assert.equal(next.panel.hidden, true);
});

test("rejection persists, and cookie settings remain accessible", () => {
  const first = browser();
  first.choose("reject");
  assert.equal(first.store.get(key), saved("rejected"));
  assert.equal(first.scripts.length, 0);
  assert.equal(first.panel.hidden, true);
  assert.equal(first.controls.settings.focused, true);
  const next = browser({ store: first.store });
  assert.equal(next.scripts.length, 0);
  assert.equal(next.panel.hidden, true);
  next.controls.settings.emit("click");
  assert.equal(next.panel.hidden, false);
  assert.equal(next.controls.title.focused, true);
  next.panel.emit("keydown", { key: "Escape" });
  assert.equal(next.panel.hidden, true);
});

test("withdrawal after initialization clears only the two GA cookies and preserves app data", () => {
  const store = new Map([[key, saved("accepted")], ["easyfix_user", "account"], ["easyfix_lang", "sq"], ["easyfix_country", "MK"], ["easyfix_unlocked_firms_map_customer", "contact"]]);
  const tab = browser({ store });
  tab.scripts[0].emit("load");
  tab.choose("reject");
  assert.equal(tab.window[disabled], true);
  assert.equal(store.get(key), saved("rejected"));
  assert.deepEqual(new Set(tab.cookieWrites.map(write => write.split("=")[0])), new Set(["_ga", "_ga_CWDYCJ09D8"]));
  assert.ok(tab.cookieWrites.every(write => write.includes("Max-Age=0")));
  assert.equal(store.get("easyfix_user"), "account");
  assert.equal(store.get("easyfix_lang"), "sq");
  assert.equal(store.get("easyfix_country"), "MK");
  assert.equal(store.get("easyfix_unlocked_firms_map_customer"), "contact");
  assert.equal(tab.sessionStorage.get("easyfix_selected_public_firm"), "listing");
  const reloaded = browser({ store });
  assert.equal(reloaded.scripts.length, 0);
  tab.choose("accept");
  assert.equal(tab.window[disabled], false);
  assert.equal(tab.scripts.length, 1);
  assert.equal(tab.commands().filter(([name]) => name === "config").length, 1);
});

test("withdrawal while the Google script is pending prevents configuration when it finishes", () => {
  const tab = browser();
  tab.choose("accept");
  tab.choose("reject");
  tab.scripts[0].emit("load");
  assert.equal(tab.window[disabled], true);
  assert.deepEqual(tab.commands(), []);
  tab.choose("accept");
  assert.equal(tab.window[disabled], false);
  assert.equal(tab.scripts.length, 1);
  assert.equal(tab.commands().filter(([name]) => name === "config").length, 1);
});

test("a storage write failure disables analytics even when a prior acceptance is readable", () => {
  const store = new Map([[key, saved("accepted")]]);
  const tab = browser({ store, writeFails: true });
  tab.scripts[0].emit("load");
  assert.equal(tab.window[disabled], false);
  tab.choose("reject");
  tab.window.emit("pageshow");
  assert.equal(tab.window[disabled], true);
  assert.equal(tab.controls.unavailable.hidden, false);
});

test("same-origin tabs apply the latest choice and a cleared preference", () => {
  const store = new Map();
  const first = browser({ store });
  const second = browser({ store });
  first.choose("accept");
  second.window.emit("storage", { key });
  assert.equal(second.scripts.length, 1);
  first.choose("reject");
  second.window.emit("storage", { key });
  second.scripts[0].emit("load");
  assert.equal(second.window[disabled], true);
  assert.deepEqual(second.commands(), []);
  first.choose("accept");
  second.window.emit("storage", { key });
  assert.equal(second.window[disabled], false);
  store.delete(key);
  second.window.emit("storage", { key: null });
  assert.equal(second.window[disabled], true);
});

test("only canonical page and referrer URLs are queued for Google", () => {
  const base = "https://easyfix.services/easyfix/";
  const store = new Map([[key, saved("accepted")]]);
  const tab = browser({
    url: base + "contact.html?email=private&token=secret&checkout=private#delete-token",
    referrer: base + "index.html?email=private&account=secret#token",
    assetUrl: base + "analytics-consent.js",
    store
  });
  tab.scripts[0].emit("load");
  const terms = tab.commands();
  const config = terms.find(([name]) => name === "config")[2];
  assert.equal(config.page_location, base + "contact.html");
  assert.equal(config.page_referrer, base + "index.html");
  assert.equal(config.send_page_view, false);
  assert.doesNotMatch(JSON.stringify(terms), /private|secret|delete-token/);
  for (const referrer of [base + "success.html?email=private", "https://elsewhere.test/?token=secret"]) {
    const isolated = browser({ referrer, store });
    isolated.scripts[0].emit("load");
    assert.equal(isolated.commands().find(([name]) => name === "config")[2].page_referrer, "");
  }
});

test("accepted consent cannot start GA on excluded or previously untracked pages", () => {
  for (const page of ["success.html", "delete.html", "profile.html", "login.html", "pay.html", "success", "delete-confirm.html"]) {
    const tab = browser({ url: `https://easyfix.services/${page}?token=secret`, store: new Map([[key, saved("accepted")]]) });
    tab.choose("accept");
    tab.window.emit("storage", { key });
    assert.equal(tab.scripts.length, 0);
    assert.equal(tab.window[disabled], true);
    assert.deepEqual(tab.commands(), []);
  }
  for (const page of ["index.html", "contact.html", "privacy.html", "success.html", "delete.html"]) {
    assert.doesNotMatch(read(page), /googletagmanager\.com\/gtag|gtag\(['"]config/);
    assert.match(read(page), /src="easyfix-config\.js"/);
  }
});

test("all three existing languages translate both equally styled actions", () => {
  const tab = browser();
  assert.equal(tab.controls.accept.textContent, "Accept analytics");
  for (const [lang, accept, reject] of [
    ["sq", "Prano analitikat", "Refuzo analitikat"],
    ["mk", "Прифати аналитика", "Одбиј аналитика"]
  ]) {
    tab.store.set("easyfix_lang", lang);
    tab.window.emit("easyfix:languagechange");
    assert.equal(tab.controls.accept.textContent, accept);
    assert.equal(tab.controls.reject.textContent, reject);
  }
  const classes = [...moduleSource.matchAll(/class="([^"]+)" data-consent="(?:accept|reject)"/g)];
  assert.equal(classes.length, 2);
  assert.equal(classes[0][1], classes[1][1]);
});
