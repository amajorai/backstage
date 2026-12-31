// Stands in for the account server: true for the computers in ALLOWED, false
// for others, 401 without the token.
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { computer } from "./keys.mjs";

const { ALLOWED, TOKEN } = process.env;
const allowed = new Set(ALLOWED.split(",").map((name) => computer(name).id));

createServer(
  {
    cert: readFileSync("/work/leaf.pem"),
    key: readFileSync("/work/leaf.key"),
  },
  (request, response) => {
    const { authorization } = request.headers;
    const id = request.headers["x-iroh-endpoint-id"] ?? "";
    request.resume();
    if (
      request.method !== "POST" ||
      request.url !== "/api/together/relay-access" ||
      authorization !== `Bearer ${TOKEN}`
    ) {
      response.writeHead(401).end("{}");
      return;
    }
    console.log(`${id} ${allowed.has(id)}`);
    response.end(String(allowed.has(id)));
  }
).listen(443, () => console.log("ready"));
