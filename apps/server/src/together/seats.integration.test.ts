// biome-ignore-all lint/suspicious/noMisplacedAssertion: togetherTest runs its callback inside a test
import { expect, spyOn } from "bun:test";
import { randomUUID } from "node:crypto";
import { readPass, seatIdOf, teamIdOf } from "./pass";
import { HOUR, newEndpoint, togetherTest } from "./testing/bench";

const DAY = 24 * HOUR;

togetherTest("a Team license gets a seat for a day", async (bench) => {
  const key = bench.addKey(2);
  const endpoint = newEndpoint();
  expect(await bench.relay(endpoint)).toBe("200 false");

  const { body, status } = await bench.seat(key, endpoint);
  const end = bench.clock.at + DAY;
  expect(status).toBe(200);
  expect(body).toEqual({
    expiresAt: new Date(end).toISOString(),
    plan: "team",
    relays: [
      { region: "eu", url: "https://relay-eu.example" },
      { region: "us", url: "https://relay-us.example" },
    ],
    seat: expect.any(String),
    seats: 5,
  });
  const { publicKey } = bench.together.config;
  expect(readPass(publicKey, String(body.seat))).toEqual({
    endpoint,
    exp: end / 1000,
    seat: seatIdOf(key.activations[0]?.id ?? ""),
    team: teamIdOf(key.id),
  });
  expect(await bench.relay(endpoint)).toBe("200 true");
  bench.clock.at = end;
  expect(await bench.relay(endpoint)).toBe("200 false");
});

togetherTest("a seat never outlives the plan", async (bench) => {
  const end = new Date(bench.clock.at + 2 * HOUR).toISOString();
  const key = bench.addKey(1, { expires_at: end });
  expect((await bench.seat(key)).body.expiresAt).toBe(end);
});

togetherTest("a request of the wrong shape is refused", async (bench) => {
  const key = bench.addKey();
  const good = {
    activationId: key.activations[0]?.id,
    endpointId: newEndpoint(),
    licenseKey: key.key,
  };
  for (const body of [
    null,
    {},
    { ...good, licenseKey: "" },
    { ...good, licenseKey: "x".repeat(201) },
    { ...good, activationId: "one" },
    { ...good, endpointId: good.endpointId.toUpperCase().replace(/\d/g, "A") },
    { ...good, endpointId: good.endpointId.slice(1) },
    // More than the 4 KB a body may have.
    { ...good, more: "x".repeat(5000) },
  ]) {
    expect((await bench.post("/seat", body)).status).toBe(400);
  }
  expect(bench.polar.calls).toEqual([]);
});

togetherTest("a no says why", async (bench) => {
  const reasonOf = async (key: Parameters<typeof bench.seat>[0]) => {
    const { body, status } = await bench.seat(key);
    return `${status} ${body.reason}`;
  };
  const solo = bench.addKey(1, { benefit_id: "solo-benefit" });
  // Nobody has a Team plan yet.
  expect(await reasonOf(solo)).toBe("403 no_team_plan");

  bench.addKey();
  expect(await reasonOf(solo)).toBe("403 no_team_plan");
  expect(await reasonOf({ ...solo, key: "MADE-UP", activations: [] })).toBe(
    "403 no_team_plan"
  );
  const past = new Date(bench.clock.at - HOUR).toISOString();
  expect(await reasonOf(bench.addKey(1, { expires_at: past }))).toBe(
    "403 plan_ended"
  );
  expect(await reasonOf(bench.addKey(1, { status: "revoked" }))).toBe(
    "403 plan_ended"
  );
  expect(await reasonOf(bench.addKey(0))).toBe("403 seat_removed");
});

togetherTest("a computer cannot use the seat of another key", async (bench) => {
  const [one, other] = [bench.addKey(), bench.addKey()];
  const { body } = await bench.seat({ ...one, activations: other.activations });
  expect(body.reason).toBe("seat_removed");
});

togetherTest("a key without a limit gets no seats", async (bench) => {
  const log = spyOn(console, "error").mockImplementation(() => undefined);
  const key = bench.addKey(1, { limit_activations: null });
  expect((await bench.seat(key)).body.reason).toBe("no_team_plan");
  expect(log).toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain(key.key);
  log.mockRestore();
});

togetherTest("a key far down the list is found", async (bench) => {
  for (let at = 0; at < 120; at += 1) {
    bench.addKey();
  }
  expect((await bench.seat(bench.addKey(0))).body.reason).toBe("seat_removed");
});

togetherTest("Polar being down is no reason to refuse", async (bench) => {
  const key = bench.addKey();
  bench.polar.state.down = true;
  const { body, status } = await bench.seat(key);
  expect(status).toBe(502);
  expect(body.reason).toBeUndefined();
  expect(JSON.stringify(body)).not.toContain(key.key);
});

togetherTest("a seat keeps its eight newest computers", async (bench) => {
  const key = bench.addKey();
  const all = Array.from({ length: 10 }, newEndpoint);
  for (const endpoint of all.slice(0, 8)) {
    await bench.seat(key, endpoint);
  }
  // The first one asks again, so the second is the oldest.
  await bench.seat(key, all[0]);
  await Promise.all(all.slice(8).map((endpoint) => bench.seat(key, endpoint)));
  const answers = await Promise.all(all.map((id) => bench.relay(id)));
  expect(answers.map((answer) => answer === "200 true")).toEqual([
    true,
    false,
    false,
    ...new Array(7).fill(true),
  ]);
});

togetherTest("a guest gets in with the pass of a host", async (bench) => {
  const endpoint = newEndpoint();
  const { body: host } = await bench.seat(bench.addKey(), endpoint);
  const guest = newEndpoint();
  const { body, status } = await bench.guest(host.seat, guest);
  expect(status).toBe(200);
  expect(body).toEqual({ expiresAt: host.expiresAt, relays: host.relays });
  expect(await bench.relay(guest)).toBe("200 true");

  bench.clock.at += DAY;
  expect(await bench.relay(guest)).toBe("200 false");
  expect((await bench.guest(host.seat)).body.reason).toBe("pass_ended");
});

togetherTest("a pass nobody signed lets nobody in", async (bench) => {
  const { body } = await bench.seat(bench.addKey());
  const [payload] = String(body.seat).split(".");
  const { body: no, status } = await bench.guest(
    `${payload}.${"A".repeat(86)}`
  );
  expect(status).toBe(403);
  expect(no.reason).toBe("pass_ended");
  expect((await bench.guest(7)).status).toBe(400);
});

togetherTest("a host that makes room takes its guests along", async (bench) => {
  const key = bench.addKey();
  const { body } = await bench.seat(key);
  const guest = newEndpoint();
  await bench.guest(body.seat, guest);
  for (let at = 0; at < 8; at += 1) {
    await bench.seat(key);
  }
  expect(await bench.relay(guest)).toBe("200 false");
  expect((await bench.guest(body.seat)).body.reason).toBe("pass_ended");
});

togetherTest("a session takes 32 guests, all at once too", async (bench) => {
  const key = bench.addKey();
  const endpoint = newEndpoint();
  const { body: host } = await bench.seat(key, endpoint);
  const guests = Array.from({ length: 40 }, newEndpoint);
  const answers = await Promise.all(
    guests.map((guest) => bench.guest(host.seat, guest))
  );
  const inside = guests.filter((_, at) => answers[at]?.status === 200);
  expect(inside.length).toBe(32);
  const full = answers.filter(({ body }) => body.reason === "session_full");
  expect(full.length).toBe(8);
  // Somebody who is in can ask again.
  expect((await bench.guest(host.seat, inside[0])).status).toBe(200);

  // A new pass of the same host keeps who is in and makes no new places.
  bench.clock.at += HOUR;
  const { body: renewed } = await bench.seat(key, endpoint);
  expect(await bench.relay(inside[1] ?? "")).toBe("200 true");
  expect((await bench.guest(renewed.seat)).body.reason).toBe("session_full");
});

togetherTest("the relay needs its token", async (bench) => {
  const endpoint = newEndpoint();
  await bench.seat(bench.addKey(), endpoint);
  expect(await bench.relay(endpoint, "another")).toStartWith("401 ");
  expect(await bench.relay(endpoint, "")).toStartWith("401 ");
  expect(await bench.relay("not-an-id")).toBe("200 false");
  bench.together.config.relayToken = null;
  expect(await bench.relay(endpoint)).toStartWith("503 ");
});

togetherTest("made-up keys do not stop a team at work", async (bench) => {
  const key = bench.addKey(2);
  expect((await bench.seat(key)).status).toBe(200);
  const tries = await Promise.all(
    Array.from({ length: 70 }, () =>
      bench.seat({ ...key, activations: [], key: randomUUID() })
    )
  );
  expect(tries.some(({ status }) => status === 429)).toBe(true);
  const calls = bench.polar.calls.length;
  // A computer nobody saw before waits, and costs no request to Polar.
  expect((await bench.seat(key, newEndpoint(), 1)).status).toBe(429);
  expect(bench.polar.calls.length).toBe(calls);
  expect((await bench.seat(key)).status).toBe(200);
});

togetherTest("one computer cannot ask without end", async (bench) => {
  const key = bench.addKey();
  await bench.seat(key);
  const tries = await Promise.all(
    Array.from({ length: 40 }, () => bench.seat(key))
  );
  expect(tries.filter(({ status }) => status === 429).length).toBeGreaterThan(
    5
  );
});

togetherTest("the database holds no key, pass or Polar id", async (bench) => {
  const key = bench.addKey();
  const { body } = await bench.seat(key);
  await bench.guest(body.seat);
  const { known, rates, seats } = bench.together;
  const stored = JSON.stringify([
    await known.find().toArray(),
    await rates.find().toArray(),
    await seats.find().toArray(),
  ]);
  expect(stored).toContain(teamIdOf(key.id));
  for (const secret of [key.key, key.activations[0]?.id, body.seat]) {
    expect(stored).not.toContain(String(secret));
  }
});
