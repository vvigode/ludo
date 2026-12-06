const test = require("node:test");
const assert = require("node:assert/strict");
const heroes = require("./heroes.js");

test("four distinct heroes with separate clips", () => {
  assert.equal(heroes.list.length, 4);
  const ids = new Set(heroes.list.map((hero) => hero.id));
  assert.equal(ids.size, 4);
  for (const hero of heroes.list) {
    assert.equal(heroes.bySeat(hero.seat).id, hero.id);
    assert.match(hero.idle.src, /\/heroes\/[a-z]+-still\.webp/);
    assert.equal(hero.idle.poster, hero.idle.src);
  }
});
