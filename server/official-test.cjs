// Local test for the /pt-official passthrough: the website cannot read PolyTrack's own board
// (the official API refuses every origin but its own game page), so the Worker forwards the
// board's reads with the official page named. fetch is stubbed, so nothing leaves the machine.
const assert = require("node:assert");

const calls = [];
let upstreamDown = false;
const upstream = (body, status = 200) =>
  new Response(body, { status, headers: { "content-type": "application/json; charset=utf-8" } });

globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), init: init || {} });
  if (upstreamDown) throw new Error("connect timeout");
  return upstream('{"total":0,"entries":[],"userEntry":null}');
};

const env = {}; // This route needs no database, which the checks below rely on.
const base = "https://api.test";

(async () => {
  const worker = (await import("./index.js")).default;
  const call = (path, init) => worker.fetch(new Request(base + path, init), env);
  const checks = [];
  const check = (name, fn) => checks.push([name, fn]);
  const last = () => calls[calls.length - 1];

  check("GET board read is forwarded with the official page named", async () => {
    calls.length = 0;
    const res = await call("/pt-official/v6/leaderboard?version=0.6.3&trackId=t&skip=0&amount=10&onlyVerified=false");
    assert.equal(res.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(
      last().url,
      "https://vps.kodub.com/v6/leaderboard?version=0.6.3&trackId=t&skip=0&amount=10&onlyVerified=false",
    );
    assert.equal(last().init.method, "GET");
    assert.equal(last().init.headers.origin, "https://app-polytrack.kodub.com");
    assert.equal(last().init.headers.referer, "https://app-polytrack.kodub.com/");
    const body = await res.json();
    assert.ok("entries" in body && "userEntry" in body);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    assert.equal(res.headers.get("cache-control"), "no-store");
  });

  check("the user's own row and the recordings are forwarded too", async () => {
    calls.length = 0;
    await call("/pt-official/v6/leaderboardUserEntry?version=0.6.3&trackId=t&userTokenHash=x");
    await call("/pt-official/v6/recordings?version=0.6.3&ids=7");
    assert.deepEqual(calls.map((c) => c.url), [
      "https://vps.kodub.com/v6/leaderboardUserEntry?version=0.6.3&trackId=t&userTokenHash=x",
      "https://vps.kodub.com/v6/recordings?version=0.6.3&ids=7",
    ]);
  });

  check("the upstream status is passed through", async () => {
    const saved = globalThis.fetch;
    globalThis.fetch = async () => upstream('{"error":"nope"}', 400);
    const res = await call("/pt-official/v6/leaderboard?trackId=t");
    globalThis.fetch = saved;
    assert.equal(res.status, 400);
    assert.equal(res.headers.get("cache-control"), "no-store");
  });

  check("a move-editor submission keeps its body and content type", async () => {
    calls.length = 0;
    const form = "version=0.6.3&trackId=t&frames=1234&userToken=tok";
    const res = await call("/pt-official/v6/leaderboard", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form,
    });
    assert.equal(res.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(last().init.method, "POST");
    assert.equal(last().init.body, form);
    assert.equal(last().init.headers["content-type"], "application/x-www-form-urlencoded");
    assert.equal(last().url, "https://vps.kodub.com/v6/leaderboard");
  });

  check("anything else on the official API is refused without a request", async () => {
    calls.length = 0;
    for (const [path, init] of [
      ["/pt-official/v6/user?userToken=tok", undefined],
      ["/pt-official/v6/verifyRecordings", { method: "POST", body: "x" }],
      ["/pt-official/v6/leaderboard", { method: "DELETE" }],
      ["/pt-official/other/v6/leaderboard", undefined],
    ]) {
      const res = await call(path, init);
      assert.equal(res.status, 403, path);
      assert.equal(res.headers.get("access-control-allow-origin"), "*");
    }
    assert.equal(calls.length, 0);
  });

  check("an unreachable official API is a 502, not a hang", async () => {
    upstreamDown = true;
    const res = await call("/pt-official/v6/leaderboard?trackId=t");
    upstreamDown = false;
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error, "official api unreachable");
  });

  check("the preflight answers without touching the API", async () => {
    calls.length = 0;
    const res = await call("/pt-official/v6/leaderboard", { method: "OPTIONS" });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    assert.equal(calls.length, 0);
  });

  let failed = 0;
  for (const [name, fn] of checks) {
    try {
      await fn();
      console.log("PASS " + name);
    } catch (err) {
      failed++;
      console.log("FAIL " + name + ": " + (err && err.message));
    }
  }
  console.log("\n" + (checks.length - failed) + "/" + checks.length + " checks passed");
  if (failed) process.exit(1);
})();
