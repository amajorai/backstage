// biome-ignore-all lint/suspicious/noMisplacedAssertion: togetherTest runs its callback inside a test
import { expect } from "bun:test";
import { seatIdOf, teamIdOf } from "./pass";
import { HOUR, newEndpoint, OWNER, togetherTest } from "./testing/bench";

togetherTest(
  "the owner sees who sits where, without the key",
  async (bench) => {
    const key = bench.addKey(2);
    bench.addKey(1, { benefit_id: "solo-benefit" });
    bench.addKey(1, { status: "revoked" });
    bench.addKey(1, { customer_id: "somebody-else" });
    expect((await bench.team()).status).toBe(401);

    bench.person.email = OWNER;
    const { body, status } = await bench.team();
    expect(status).toBe(200);
    expect(body).toEqual({
      teams: [
        {
          displayKey: `****-${key.key.slice(-6)}`,
          expiresAt: null,
          id: teamIdOf(key.id),
          members: key.activations.map((activation) => ({
            id: seatIdOf(activation.id),
            label: activation.label,
            since: activation.created_at,
          })),
          seats: 5,
          used: 2,
        },
      ],
    });
    expect(JSON.stringify(body)).not.toContain(key.key);
  }
);

togetherTest("an account without a Team plan has no teams", async (bench) => {
  bench.addKey();
  bench.person.email = "nobody@example.com";
  expect(await bench.team()).toEqual({ body: { teams: [] }, status: 200 });
  bench.polar.state.down = true;
  expect((await bench.team()).status).toBe(502);
});

togetherTest("freeing a seat ends it for its computers", async (bench) => {
  const key = bench.addKey(2);
  const [first, second, guest] = [newEndpoint(), newEndpoint(), newEndpoint()];
  const { body: seat } = await bench.seat(key, first);
  await bench.guest(seat.seat, guest);
  await bench.seat(key, second, 1);
  const [member] = key.activations;
  const release = {
    memberId: seatIdOf(member?.id ?? ""),
    teamId: teamIdOf(key.id),
  };

  expect((await bench.post("/team/release", release)).status).toBe(401);
  bench.person.email = OWNER;
  expect(await bench.post("/team/release", release)).toEqual({
    body: { ok: true },
    status: 200,
  });
  expect(key.activations.length).toBe(1);
  expect(await bench.relay(first)).toBe("200 false");
  expect(await bench.relay(guest)).toBe("200 false");
  expect(await bench.relay(second)).toBe("200 true");
  expect((await bench.guest(seat.seat)).body.reason).toBe("pass_ended");
  const again = await bench.post("/seat", {
    activationId: member?.id,
    endpointId: first,
    licenseKey: key.key,
  });
  expect(again.body.reason).toBe("seat_removed");
  // Pressing twice does no harm.
  expect((await bench.post("/team/release", release)).status).toBe(200);
});

togetherTest("a seat freed during a request stays free", async (bench) => {
  const key = bench.addKey();
  const [member] = key.activations;
  bench.person.email = OWNER;
  bench.polar.state.beforeAnswer = async () => {
    await bench.post("/team/release", {
      memberId: seatIdOf(member?.id ?? ""),
      teamId: teamIdOf(key.id),
    });
  };
  const endpoint = newEndpoint();
  expect((await bench.seat(key, endpoint)).body.reason).toBe("seat_removed");
  expect(await bench.relay(endpoint)).toBe("200 false");
});

togetherTest("nobody frees a seat of another team", async (bench) => {
  const mine = bench.addKey();
  const other = bench.addKey(1, { customer_id: "somebody-else" });
  const endpoint = newEndpoint();
  await bench.seat(other, endpoint);
  bench.person.email = OWNER;
  const memberId = seatIdOf(other.activations[0]?.id ?? "");

  const theirs = { memberId, teamId: teamIdOf(other.id) };
  expect((await bench.post("/team/release", theirs)).status).toBe(404);
  // With my own team and their seat nothing of theirs changes either.
  await bench.post("/team/release", { memberId, teamId: teamIdOf(mine.id) });
  expect(other.activations.length).toBe(1);
  expect(await bench.relay(endpoint)).toBe("200 true");
});

togetherTest("a seat Polar could not free stays as it was", async (bench) => {
  const key = bench.addKey();
  const endpoint = newEndpoint();
  await bench.seat(key, endpoint);
  bench.person.email = OWNER;
  bench.polar.state.failDeactivate = true;
  const release = {
    memberId: seatIdOf(key.activations[0]?.id ?? ""),
    teamId: teamIdOf(key.id),
  };
  expect((await bench.post("/team/release", release)).status).toBe(502);
  expect(await bench.relay(endpoint)).toBe("200 true");
  expect((await bench.post("/team/release", { teamId: "x" })).status).toBe(400);
});

togetherTest("a plan that ended is no team any more", async (bench) => {
  const end = bench.clock.at + HOUR;
  bench.addKey(1, { expires_at: new Date(end).toISOString() });
  bench.person.email = OWNER;
  expect((await bench.team()).body.teams).toHaveLength(1);
  bench.clock.at = end;
  expect((await bench.team()).body.teams).toEqual([]);
});
