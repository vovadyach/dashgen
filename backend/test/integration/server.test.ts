import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { seedMetrics } from "../../src/metrics/seed.ts";
import { VALID_ENV } from "../fixtures/config.ts";
import { NOW } from "../fixtures/metrics.ts";
import { createTestDb, type TestDb } from "../helpers/db.ts";
import { TEST_DYNAMODB_ENDPOINT } from "../helpers/dynamo.ts";

const BACKEND = fileURLToPath(new URL("../..", import.meta.url));

let testDb: TestDb | undefined;

before(async () => {
  testDb = await createTestDb();
  await seedMetrics(testDb.db, NOW);
});

after(() => testDb?.drop());

/** A port nothing listens on, from the system. */
async function freePort(): Promise<number> {
  const server = createServer().listen(0, "localhost");
  await once(server, "listening");
  const address = server.address();
  server.close();
  await once(server, "close");
  assert.ok(address !== null && typeof address === "object");
  return address.port;
}

/**
 * Asks `url` until it answers, unless the server stops first. One deadline of
 * 10 seconds covers the answer's body too, since aborting a fetch's signal
 * ends its body, so a slow answer can't hold the test up.
 */
async function firstAnswer(url: string, server: ChildProcess) {
  const deadline = AbortSignal.timeout(10_000);
  while (
    !deadline.aborted &&
    server.exitCode === null &&
    server.signalCode === null
  ) {
    try {
      return await fetch(url, { signal: deadline });
    } catch {
      // Not listening yet.
      await sleep(100);
    }
  }
  throw new Error(`The server didn't answer ${url} in time.`);
}

describe("src/server.ts", () => {
  it("starts on the test database and DynamoDB Local, reads the database, and ends cleanly on SIGTERM", async () => {
    assert.ok(testDb);
    const port = await freePort();
    // Only these settings: the developer's own, like a model's key, stay out,
    // and nothing reads a .env file. No question is asked, so no model is
    // called. As in `make dev`, it makes the daily cap's table in DynamoDB
    // Local if it's missing: dashgen-daily-cap, which no other test uses.
    const server = spawn(process.execPath, ["src/server.ts"], {
      cwd: BACKEND,
      env: {
        PATH: process.env.PATH,
        ...VALID_ENV,
        DATABASE_URL: testDb.url,
        DYNAMODB_ENDPOINT: TEST_DYNAMODB_ENDPOINT,
        PORT: String(port),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    server.stdout.on("data", (data: Buffer) => (output += data.toString()));
    server.stderr.on("data", (data: Buffer) => (output += data.toString()));
    const ended = once(server, "exit");

    try {
      const health = await firstAnswer(
        `http://localhost:${String(port)}/api/health`,
        server,
      );
      assert.equal(health.status, 200, output);
      assert.deepEqual(await health.json(), { status: "ok" });

      // A read of the database, through the MCP server's list_services, which
      // calls no model. The pool keeps its connection, for SIGTERM to close.
      const client = new Client({ name: "server-test", version: "1.0.0" });
      const within = { timeout: 5_000 };
      await client.connect(
        new StreamableHTTPClientTransport(
          new URL(`http://localhost:${String(port)}/api/mcp`),
        ),
        within,
      );
      const listed = await client.callTool(
        { name: "list_services", arguments: {} },
        undefined,
        within,
      );
      await client.close();
      assert.notEqual(listed.isError, true, output);
      assert.match(JSON.stringify(listed.content), /payments-service/);

      server.kill("SIGTERM");
      // It closes the app, the database's pool and DynamoDB's client, and then
      // nothing keeps Node running, as ECS expects when it stops a task.
      const result = await Promise.race([
        ended,
        sleep(5_000, "still running", { ref: false }),
      ]);
      assert.notEqual(result, "still running", `It didn't end:\n${output}`);
      const [code, signal] = result as [number | null, NodeJS.Signals | null];
      assert.equal(signal, null, output);
      assert.equal(code, 0, output);
      assert.match(output, /"msg":"closing the server"/);
    } finally {
      if (server.exitCode === null && server.signalCode === null) {
        server.kill("SIGKILL");
      }
    }
  });
});
