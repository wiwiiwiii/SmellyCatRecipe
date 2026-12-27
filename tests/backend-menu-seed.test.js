const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PGlite } = require("@electric-sql/pglite");

const { MENU_ITEMS } = require("../data/menu");
const { seedMenuItems } = require("../backend/db/seed-menu-items");
const { createMenuItemsRepository } = require("../backend/repositories/menu-items-repository");

test("repeated menu seeding preserves owner changes and custom dishes while inserting missing defaults", async (t) => {
  const pool = new PGlite();
  t.after(() => pool.close());
  await pool.exec(fs.readFileSync(
    path.join(__dirname, "../backend/db/migrations/001_initial_schema.sql"),
    "utf8",
  ));
  await seedMenuItems({ pool });
  const initial = await pool.query("select * from menu_items order by id");
  assert.equal(initial.rows.length, MENU_ITEMS.length);

  const repository = createMenuItemsRepository(pool);
  const ownerSettings = {
    name: "主人改过的菜名",
    description: "按自己的做法做",
    catReason: "今天想这样吃",
    category: "snack",
    tags: ["自定义", "少盐"],
    recommendedMealTimes: ["late_night"],
    recommendedMoods: ["hot"],
    estimatedMinutes: 27,
    hidden: true,
  };
  const editedId = MENU_ITEMS[0].id;
  const missingId = MENU_ITEMS[1].id;
  await repository.update(editedId, ownerSettings);
  await repository.create({ ...ownerSettings, name: "主人新增的菜", hidden: false });
  await pool.query("delete from menu_items where id = $1", [missingId]);
  const before = await pool.query("select * from menu_items order by id");

  await seedMenuItems({ pool });
  const after = await pool.query("select * from menu_items order by id");
  assert.deepEqual(after.rows.filter((row) => row.id !== missingId), before.rows);
  const expectedMissing = initial.rows.find((row) => row.id === missingId);
  const insertedMissing = after.rows.find((row) => row.id === missingId);
  assert.ok(insertedMissing, "missing starter dish should be inserted");
  for (const key of Object.keys(expectedMissing)) {
    if (key !== "created_at" && key !== "updated_at") {
      assert.deepEqual(insertedMissing[key], expectedMissing[key], key);
    }
  }

  await seedMenuItems({ pool });
  const repeated = await pool.query("select * from menu_items order by id");
  assert.deepEqual(repeated.rows, after.rows);

  const catMenu = await repository.list();
  assert.equal(catMenu.items.some((item) => item.id === editedId), false);
  assert.equal(catMenu.items.some((item) => item.name === "主人新增的菜"), true);
});

test("menu seed propagates database errors instead of reporting success", async () => {
  const error = new Error("database unavailable");
  await assert.rejects(
    seedMenuItems({
      pool: { async query() { throw error; } },
    }),
    error,
  );
});
