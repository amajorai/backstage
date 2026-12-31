// One command for each thing the test needs from inside the network.
//   get <address>     prints the page
//   address           prints the addresses of this container
//   join <name>       connects as that computer: "in" or "denied"
//   send <from> <to>  sends a message through the relay: "arrived"
import { networkInterfaces } from "node:os";
import { computer, deriveKey } from "./keys.mjs";

const RELAY = "relay.test";
const PATIENCE = 20_000;
const FRAME = { challenge: 0, denied: 3, in: 2, received: 6 };
const AUTH = 1;
const SEND = 4;
const SIGNATURE_LENGTH = 64;

/** Connects as the relay's own client does, and says how it went. */
function join(name) {
  const me = computer(name);
  const socket = new WebSocket(`wss://${RELAY}/relay`, ["iroh-relay-v3"]);
  socket.binaryType = "arraybuffer";
  const waiting = [];
  const arrived = new Promise((resolve) => waiting.push(resolve));
  const answer = new Promise((resolve, reject) => {
    socket.onerror = (event) => reject(event.error ?? new Error("No way in."));
    socket.onclose = () => reject(new Error("Closed without an answer."));
    socket.onmessage = ({ data }) => {
      const frame = Buffer.from(data);
      switch (frame[0]) {
        case FRAME.challenge: {
          const message = deriveKey(
            "iroh-relay handshake v3 challenge signature",
            Buffer.concat([frame.subarray(1), Buffer.from(`https://${RELAY}/`)])
          );
          socket.send(
            Buffer.concat([
              Buffer.from([AUTH]),
              me.publicKey,
              Buffer.from([SIGNATURE_LENGTH]),
              me.sign(message),
            ])
          );
          break;
        }
        case FRAME.in:
          resolve("in");
          break;
        case FRAME.denied:
          resolve("denied");
          break;
        case FRAME.received:
          // Who sent it (32), a mark of the network (1), then the message.
          waiting[0]({
            from: frame.subarray(1, 33).toString("hex"),
            text: frame.subarray(34).toString(),
          });
          break;
        default:
      }
    };
  });
  return { answer, arrived, me, socket };
}

async function send(from, to) {
  const [one, other] = [join(from), join(to)];
  if ((await one.answer) !== "in" || (await other.answer) !== "in") {
    return "denied";
  }
  one.socket.send(
    Buffer.concat([
      Buffer.from([SEND]),
      other.me.publicKey,
      Buffer.from([0]),
      Buffer.from("hello"),
    ])
  );
  const got = await other.arrived;
  return got.from === one.me.id && got.text === "hello" ? "arrived" : "wrong";
}

async function get(address) {
  const response = await fetch(address);
  return `${response.status} ${await response.text()}`;
}

const [command, ...rest] = process.argv.slice(2);
const commands = {
  address: () =>
    Object.values(networkInterfaces())
      .flat()
      .filter((item) => !item.internal)
      .map((item) => item.address)
      .join("\n"),
  get,
  join: (name) => join(name).answer,
  send,
};
setTimeout(() => {
  console.log("no answer in time");
  process.exit(1);
}, PATIENCE).unref();
try {
  console.log(await commands[command](...rest));
  process.exit(0);
} catch (error) {
  console.log(`failed: ${error?.message} ${error?.cause?.message ?? ""}`);
  process.exit(1);
}
