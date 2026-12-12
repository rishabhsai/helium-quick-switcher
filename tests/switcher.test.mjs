import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {setImmediate} from "node:timers/promises";
import test from "node:test";
import {runInNewContext} from "node:vm";

const script = readFileSync(new URL("../switcher.js", import.meta.url), "utf8");

function popup(mode = "cycle") {
  const events = {};
  const activated = [];
  const tabs = Promise.withResolvers();
  const listen = (name, listener) => { events[name] = listener; };
  const list = {addEventListener: listen, querySelector: () => null};
  const input = {addEventListener: listen, focus() {}};
  runInNewContext(script, {
    URL, URLSearchParams,
    location: {search: "?mode=" + mode},
    window: {addEventListener: listen, close() {}},
    document: {
      body: {dataset: {}},
      documentElement: {style: {setProperty() {}}},
      querySelector: selector => selector === "#query" ? input : list
    },
    chrome: {runtime: {
      onMessage: {addListener: handler => listen("message", handler)},
      sendMessage(message) {
        if (message.type === "get-tabs") return tabs.promise;
        if (message.type === "activate-tab") activated.push(message.tabId);
        return Promise.resolve({ok: true});
      }
    }}
  });
  return {
    events, activated,
    async load() {
      tabs.resolve({activeTabId: 1, tabs: [{id: 1}, {id: 2}, {id: 3}]});
      await setImmediate();
    }
  };
}

test("quick release while loading activates the previous tab once", async () => {
  const p = popup();
  p.events.keyup({key: "Alt"});
  await p.load();
  assert.deepEqual(p.activated, [2]);
});

test("pointer motion cannot redirect a keyboard switch", async () => {
  const p = popup();
  await p.load();
  p.events.pointermove?.({clientX: 20, clientY: 100,
    target: {closest: () => ({dataset: {index: "0"}})}});
  p.events.keyup({key: "Alt"});
  await setImmediate();
  assert.deepEqual(p.activated, [2]);
});

test("a second shortcut during loading advances before release", async () => {
  const p = popup();
  p.events.message({target: "switcher", type: "cycle-selection"});
  p.events.keyup({key: "Alt"});
  await p.load();
  assert.deepEqual(p.activated, [3]);
});

test("search stays open on release", async () => {
  const p = popup("search");
  await p.load();
  p.events.keyup({key: "Alt"});
  await setImmediate();
  assert.deepEqual(p.activated, []);
});

test("holding Alt through Q release keeps cycling until Alt comes up", async () => {
  const p = popup();
  p.events.keydown({key: "œ", code: "KeyQ", altKey: true, preventDefault() {}});
  p.events.keyup({key: "œ", code: "KeyQ", altKey: true});
  await p.load();
  assert.deepEqual(p.activated, []);
  p.events.keyup({key: "Alt"});
  p.events.keydown({key: "Enter", preventDefault() {}});
  await setImmediate();
  assert.deepEqual(p.activated, [3]);
});

test("clicking a row still activates it", async () => {
  const p = popup();
  await p.load();
  p.events.click({target: {
    closest: selector => selector === "[data-index]" ? {dataset: {index: "2"}} : null
  }});
  await setImmediate();
  assert.deepEqual(p.activated, [3]);
});
