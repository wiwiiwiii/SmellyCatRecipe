const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");

test("production compose defaults to localhost bind but documents temporary IP testing", () => {
  const compose = fs.readFileSync("docker-compose.prod.yml", "utf8");
  const deploymentDoc = fs.readFileSync("docs/deployment.md", "utf8");

  assert.match(compose, /\$\{API_HOST_BIND:-127\.0\.0\.1\}:3000:3000/);
  assert.match(deploymentDoc, /API_HOST_BIND=0\.0\.0\.0/);
  assert.match(deploymentDoc, /IP.*正式审核/);
});

test("example environments contain the five configured subscription template IDs and trial state", () => {
  const example = fs.readFileSync(".env.production.example", "utf8");
  assert.match(example, /^WECHAT_MINIPROGRAM_STATE=trial$/m);
  assert.match(example, /^WECHAT_TEMPLATE_OWNER_NEW_ORDER=BfsaK1HpBBX2llEzFWlAN7MXamnQCC92ptv83VApR6s$/m);
  assert.match(example, /^WECHAT_TEMPLATE_CAT_ORDER_ACCEPTED=1KgiK4ffbjMZxwC7e3Z5u9Xbs0qZGvbpEITf0sPQ3FA$/m);
  assert.match(example, /^WECHAT_TEMPLATE_CAT_ORDER_COOKING=GhQKtH5j0as1YIF_mnydhV_MK4C7vpX65UJDpAdkG7c$/m);
  assert.match(example, /^WECHAT_TEMPLATE_CAT_ORDER_COMPLETED=BvVXZHKjHukMpVw7u5m7YvtJWLdV-25jGQJU17A9iSQ$/m);
  assert.match(example, /^WECHAT_TEMPLATE_CAT_REPLACEMENT_REQUESTED=USrrYbs7j9HdU7GyTNil1mbbQlmdg87DIe5KJnp_ft0$/m);
});
