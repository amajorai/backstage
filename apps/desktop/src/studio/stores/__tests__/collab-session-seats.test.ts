import { describe, expect, test } from "bun:test";
import { ManualClock } from "@/collab/clock";
import { RETRY_MS, type SeatAnswer } from "@/collab/gateway";
import {
  HOST_NOTE_TEXT,
  NO_HOSTING_TEXT,
} from "@/studio/lib/collab-session-text";
import {
  type App,
  createApps,
  invited,
  isSolo,
  LICENSE,
  padding,
  settle,
} from "@/studio/stores/__tests__/collab-apps";
import { CONFIRM_SEAT_MS } from "@/studio/stores/collab-guest-seat";

const DAY_MS = 24 * 60 * 60 * 1000;
const PLAN_ENDED: SeatAnswer = { outcome: "refused", reason: "planEnded" };
const NO_ANSWER: SeatAnswer = { outcome: "unreachable" };

const start = async (host: App): Promise<void> => {
  await host.session.getState().start(host.editor, "Ada");
};

const leave = async (...apps: App[]): Promise<void> => {
  for (const { session } of apps) {
    await session.getState().leave();
  }
};

const seatQuestions = ({ iroh }: App): number =>
  iroh.commands.filter((command) => command === "collab_seat").length;

describe("seat of the host", () => {
  test("is asked for before the session opens", async () => {
    const host = createApps()();
    await start(host);
    expect(host.iroh.commands).toEqual(["collab_seat", "collab_host"]);
    expect(host.session.getState()).toMatchObject({
      phase: "live",
      hostNote: null,
    });
    await leave(host);
  });

  test("a refusal or a missing license starts nothing and says why", async () => {
    const host = createApps()();
    host.iroh.gateway = () => PLAN_ENDED;
    await start(host);
    expect(isSolo(host)).toBe(true);
    expect(host.session.getState().error).toBe(NO_HOSTING_TEXT.planEnded);
    host.own.license = null;
    await start(host);
    expect(host.session.getState().error).toBe(NO_HOSTING_TEXT.noLicense);
    expect(host.iroh.commands).not.toContain("collab_host");
    expect(seatQuestions(host)).toBe(1);
  });

  test("without an answer only a license known as Team hosts, directly", async () => {
    const host = createApps()();
    host.iroh.gateway = () => NO_ANSWER;
    await start(host);
    expect(host.session.getState().error).toBe(NO_HOSTING_TEXT.unreachable);

    host.memory.remember(LICENSE.activationId, Date.now() - DAY_MS);
    await start(host);
    expect(host.session.getState()).toMatchObject({
      phase: "live",
      hostNote: "directOnly",
    });
    expect(await host.session.getState().createInvite("viewer")).not.toBeNull();
    await leave(host);
  });

  test("a seat that is not renewed ends inviting, not the session", async () => {
    const clock = new ManualClock(Date.now());
    const host = createApps({ clock })();
    await start(host);
    host.iroh.gateway = () => PLAN_ENDED;
    clock.advance(DAY_MS);
    await settle();
    expect(host.session.getState()).toMatchObject({
      phase: "live",
      hostNote: "planEnded",
    });
    await expect(
      host.session.getState().createInvite("viewer")
    ).rejects.toThrow(HOST_NOTE_TEXT.planEnded);

    host.iroh.gateway = () => ({
      outcome: "granted",
      expiresAt: new Date(clock.now() + DAY_MS).toISOString(),
    });
    await host.session.getState().checkSeat();
    expect(host.session.getState().hostNote).toBeNull();
    await leave(host);
    expect(clock.pending).toBe(0);
  });

  test("leaving while the seat is asked for leaves nothing behind", async () => {
    const clock = new ManualClock(Date.now());
    const host = createApps({ clock })();
    const starting = start(host);
    await Promise.resolve();
    await leave(host);
    await starting;
    expect(isSolo(host)).toBe(true);
    expect(host.iroh.commands).not.toContain("collab_host");
    expect(clock.pending).toBe(0);
  });
});

describe("seat of a guest", () => {
  test("an invite to edit works with a seat", async () => {
    const app = createApps();
    const [host, guest] = [app(), app()];
    await start(host);
    await invited(host, guest);
    expect(guest.session.getState()).toMatchObject({
      access: "editor",
      watching: null,
    });
    expect(guest.told).toEqual([]);
    expect(host.session.getState().invites).toMatchObject([
      { connected: true, seatNeeded: false },
    ]);
    await leave(guest, host);
  });

  test("an invite to watch asks for no seat", async () => {
    const app = createApps();
    const [host, guest] = [app(), app()];
    await start(host);
    await invited(host, guest, "viewer");
    expect(guest.session.getState()).toMatchObject({
      access: "viewer",
      watching: null,
    });
    expect(seatQuestions(guest)).toBe(0);
    await leave(guest, host);
  });

  test("without a seat they watch, know why, and can check again", async () => {
    const app = createApps();
    const [host, guest] = [app(), app()];
    guest.own.license = null;
    await start(host);
    await invited(host, guest);
    expect(guest.session.getState()).toMatchObject({
      phase: "live",
      access: "viewer",
      watching: "noLicense",
    });
    expect(host.session.getState().invites).toMatchObject([
      { connected: true, seatNeeded: true },
    ]);
    const before = padding(host.editor);
    guest.editor.getState().updateFrame({ padding: 0.33 });
    await settle();
    expect(padding(host.editor)).toBe(before);
    // Watching is live.
    host.editor.getState().updateFrame({ padding: 0.21 });
    await settle();
    expect(padding(guest.editor)).toBe(0.21);

    guest.own.license = LICENSE;
    await guest.session.getState().checkSeat();
    await settle();
    expect(guest.session.getState()).toMatchObject({
      access: "editor",
      watching: null,
    });
    expect(guest.told).toEqual([null]);
    guest.editor.getState().updateFrame({ padding: 0.33 });
    await settle();
    expect(padding(host.editor)).toBe(0.33);
    await leave(guest, host);
  });

  test("an answer that comes later lets them edit by itself", async () => {
    const clock = new ManualClock(Date.now());
    const app = createApps({ clock });
    const [host, guest] = [app(), app()];
    guest.iroh.gateway = () => NO_ANSWER;
    await start(host);
    await invited(host, guest);
    expect(guest.session.getState().watching).toBe("unreachable");
    guest.iroh.gateway = host.iroh.gateway;
    clock.advance(RETRY_MS);
    await settle();
    expect(guest.session.getState()).toMatchObject({
      access: "editor",
      watching: null,
    });
    await leave(guest, host);
    expect(clock.pending).toBe(0);
  });

  test("a seat that ends during the session leaves them watching", async () => {
    const app = createApps();
    const [host, guest] = [app(), app()];
    await start(host);
    await invited(host, guest);
    const versions = guest.kept.length;
    // Offline when the seat ends, with a change the host never got.
    guest.iroh.cut();
    await settle();
    guest.editor.getState().updateFrame({ padding: 0.33 });
    guest.iroh.gateway = () => PLAN_ENDED;
    guest.iroh.endSeat();
    await settle();
    expect(guest.session.getState()).toMatchObject({
      phase: "live",
      access: "viewer",
      watching: "planEnded",
    });
    expect(guest.told).toEqual(["planEnded"]);
    expect(padding(guest.editor)).toBe(padding(host.editor));
    expect(padding(guest.editor)).not.toBe(0.33);
    expect(guest.kept).toHaveLength(versions + 1);
    expect(guest.kept.at(-1)?.edit.frame.padding).toBe(0.33);
    await leave(guest, host);
  });

  test("a seat that ended and is given again changes nothing for long", async () => {
    const app = createApps();
    const [host, guest] = [app(), app()];
    await start(host);
    await invited(host, guest);
    const versions = guest.kept.length;
    guest.iroh.endSeat();
    await settle();
    expect(guest.session.getState()).toMatchObject({
      access: "editor",
      watching: null,
    });
    expect(guest.told).toEqual([]);
    expect(guest.kept).toHaveLength(versions);
    await leave(guest, host);
  });

  test("a seat the host does not accept is said after a while", async () => {
    const clock = new ManualClock(Date.now());
    const app = createApps({ clock });
    const [host, guest] = [app(), app()];
    await start(host);
    // The gateway says yes, but the seat never reaches the host.
    const { iroh } = guest;
    const invoke = iroh.invoke.bind(iroh);
    iroh.invoke = <T>(...call: Parameters<typeof invoke>): Promise<T> =>
      call[0] === "collab_seat"
        ? Promise.resolve(iroh.gateway() as T)
        : invoke<T>(...call);
    await invited(host, guest);
    expect(guest.session.getState().watching).toBe("checking");
    clock.advance(CONFIRM_SEAT_MS);
    expect(guest.session.getState().watching).toBe("notConfirmed");
    await leave(guest, host);
    expect(clock.pending).toBe(0);
  });
});
