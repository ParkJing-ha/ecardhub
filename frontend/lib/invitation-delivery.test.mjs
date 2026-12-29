import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function loadTypeScript(file, dependencies = {}, fetch = globalThis.fetch) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exportsContainer = { exports: {} };
  const execute = new Function("require", "module", "exports", "fetch", "process", code);
  execute((name) => dependencies[name], exportsContainer, exportsContainer.exports, fetch, { env: {} });
  return exportsContainer.exports;
}

const deliveryHelpers = loadTypeScript("./invitation-delivery.ts");
const { invitationDeliveryChannels, retryableInvitationChannels } = deliveryHelpers;

test("five dispatch modes and the existing all-channels alias select the right transports", () => {
  assert.deepEqual(invitationDeliveryChannels("sms"), ["sms"]);
  assert.deepEqual(invitationDeliveryChannels("whatsapp"), ["whatsapp"]);
  assert.deepEqual(invitationDeliveryChannels("email"), ["email"]);
  assert.deepEqual(invitationDeliveryChannels("sms_whatsapp"), ["sms", "whatsapp"]);
  assert.deepEqual(invitationDeliveryChannels("all"), ["sms", "whatsapp", "email"]);
  assert.deepEqual(invitationDeliveryChannels("sms_whatsapp_email"), invitationDeliveryChannels("all"));
  assert.deepEqual(invitationDeliveryChannels("invalid"), []);
});

test("a sent WhatsApp card remains eligible for missing SMS and failed email", () => {
  const invitation = { channel: "all", status: "sent", delivery_statuses: { whatsapp: "sent", email: "failed" } };
  assert.deepEqual(retryableInvitationChannels(invitation, "all"), ["sms", "email"]);
  assert.deepEqual(retryableInvitationChannels(invitation, "whatsapp"), []);
});

test("sent, queued, sending and unknown deliveries are never retryable", () => {
  for (const status of ["sent", "queued", "sending", "unknown", "delivered", "unexpected"]) {
    const invitation = { channel: "sms", status: "failed", delivery_statuses: { sms: status } };
    assert.deepEqual(retryableInvitationChannels(invitation, "sms"), [], status);
  }
  assert.deepEqual(retryableInvitationChannels({ channel: "all", status: "partial", delivery_statuses: { sms: "unknown", whatsapp: "sending" } }, "all"), ["email"]);
});

test("test sends can be delivered live and definitive channel states override aggregate state", () => {
  assert.deepEqual(retryableInvitationChannels({ channel: "all", status: "sent", delivery_statuses: { sms: "tested", whatsapp: "sent" } }, "all"), ["sms", "email"]);
  assert.deepEqual(retryableInvitationChannels({ channel: "all", status: "unknown", delivery_statuses: {} }, "email"), ["email"]);
});

test("legacy invitations block only transports already sent or unconfirmed", () => {
  assert.deepEqual(retryableInvitationChannels({ channel: "whatsapp", status: "sent" }, "all"), ["sms", "email"]);
  assert.deepEqual(retryableInvitationChannels({ channel: "sms_whatsapp_email", status: "sent" }, "all"), []);
  assert.deepEqual(retryableInvitationChannels({ channel: "sms", status: "queued" }, "sms"), []);
  assert.deepEqual(retryableInvitationChannels({ channel: "whatsapp", status: "draft" }, "all"), ["sms", "whatsapp", "email"]);
});

// Load the real data client with mocked network and dashboard notifications.
function dispatchClient(fetch, onDataChanged = () => {}) {
  const dependencies = {
    "./templates": {}, "./dashboard-updates": { notifyDashboardDataChanged: onDataChanged },
    "./invitation-delivery": deliveryHelpers, "./authenticated-fetch": { authenticatedFetch: fetch },
  };
  return loadTypeScript("./data.ts", dependencies, fetch);
}

const invitations = [{ id: "1" }, { id: "2" }, { id: "3" }, { id: "4" }, { id: "5" }, { id: "6" }];
const apiResponse = (results) => new Response(JSON.stringify({ results }), { status: 200, headers: { "Content-Type": "application/json" } });

test("SMS keeps batches of five and every other mode sends one invitation per request", async () => {
  for (const mode of ["sms", "whatsapp", "email", "sms_whatsapp", "all"]) {
    const batches = [];
    const client = dispatchClient(async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.equal(body.channel, mode);
      batches.push(body.invitation_ids);
      return apiResponse(body.invitation_ids.map((id) => ({ id, status: "sent" })));
    });
    await client.sendInvitations("event", invitations, mode);
    assert.deepEqual(batches.map((batch) => batch.length), mode === "sms" ? [5, 1] : [1, 1, 1, 1, 1, 1]);
  }
});

test("partial, failed, unknown and test outcomes retain their own counts and never claim full success", async () => {
  const statuses = ["sent", "partial", "failed", "unknown", "tested", "skipped"];
  const client = dispatchClient(async (_url, options) => {
    const id = JSON.parse(options.body).invitation_ids[0];
    return apiResponse([{ id, status: statuses[id - 1], channels: [{ channel: "email", status: statuses[id - 1], delivery_status: statuses[id - 1] === "skipped" ? "sent" : statuses[id - 1] }] }]);
  });
  await assert.rejects(client.sendInvitations("event", invitations, "all"), (error) => {
    assert.equal(error.name, "InvitationDispatchError");
    for (const status of statuses) assert.equal(error.progress[status], 1, status);
    assert.equal(error.progress.remaining, 0);
    assert.equal(error.progress.results.length, 6);
    assert.deepEqual(error.progress.failedIds, ["2", "3", "4", "5"]);
    return true;
  });
});

test("already-sent results complete without creating a retry or claiming a new send", async () => {
  const client = dispatchClient(async () => apiResponse([{ id: 1, status: "skipped", channels: [{ channel: "sms", status: "skipped", delivery_status: "sent" }] }]));
  let progress;
  const summary = await client.sendInvitations("event", invitations.slice(0, 1), "sms", (next) => { progress = next; });
  assert.equal(progress.sent, 0);
  assert.equal(progress.skipped, 1);
  assert.deepEqual(progress.failedIds, []);
  assert.match(summary, /0 invitations sent; 1 already sent/);
});

test("skipped concurrent sends remain uncertain and visible in the review results", async () => {
  for (const deliveryStatus of ["unknown", "sending", "queued", undefined]) {
    const client = dispatchClient(async () => apiResponse([{ id: 1, status: "skipped", channels: [{ channel: "sms", status: "skipped", delivery_status: deliveryStatus }] }]));
    await assert.rejects(client.sendInvitations("event", invitations.slice(0, 1), "sms"), (error) => {
      assert.equal(error.progress.skipped, 0, deliveryStatus);
      assert.equal(error.progress.unknown, 1, deliveryStatus);
      assert.equal(error.progress.results[0].status, "unknown", deliveryStatus);
      return true;
    });
  }
});

test("skipped results use the actual child delivery states, including legacy missing details", async () => {
  for (const [deliveryStatuses, expected] of [[[], "unknown"], [["sent", "unknown"], "partial"], [["tested"], "tested"], [["failed"], "failed"], [["tested", "failed"], "failed"]]) {
    const client = dispatchClient(async () => apiResponse([{ id: 1, status: "skipped", channels: deliveryStatuses.map((status) => ({ channel: "sms", status: "skipped", delivery_status: status })) }]));
    await assert.rejects(client.sendInvitations("event", invitations.slice(0, 1), "sms"), (error) => {
      assert.equal(error.progress.skipped, 0);
      assert.equal(error.progress[expected], 1);
      assert.equal(error.progress.results[0].status, expected);
      return true;
    });
  }
});

test("a lost response marks the active request uncertain while future invitations remain unattempted", async () => {
  let requests = 0;
  const client = dispatchClient(async (_url, options) => {
    if (++requests === 2) throw new Error("Connection interrupted");
    return apiResponse([{ id: JSON.parse(options.body).invitation_ids[0], status: "sent" }]);
  });
  await assert.rejects(client.sendInvitations("event", invitations.slice(0, 3), "all"), (error) => {
    assert.equal(error.progress.sent, 1);
    assert.equal(error.progress.unknown, 1);
    assert.equal(error.progress.failed, 0);
    assert.equal(error.progress.remaining, 1);
    assert.deepEqual(error.progress.failedIds, ["2", "3"]);
    assert.deepEqual(error.unattemptedIds, []);
    return true;
  });
  assert.equal(requests, 2);
});

test("authentication rejection leaves the invitation unattempted and ready after sign-in", async () => {
  let authenticated = false;
  let requests = 0;
  let dataChanges = 0;
  const client = dispatchClient(async (_url, options) => {
    requests++;
    if (!authenticated) return new Response(JSON.stringify({ error: "Authentication required." }), { status: 401 });
    return apiResponse([{ id: JSON.parse(options.body).invitation_ids[0], status: "sent" }]);
  }, () => { dataChanges++; });
  const target = invitations.slice(0, 1);
  let retryIds;
  await assert.rejects(client.sendInvitations("event", target, "whatsapp"), (error) => {
    assert.equal(error.status, 401);
    assert.equal(error.progress.sent, 0);
    assert.equal(error.progress.failed, 0);
    assert.equal(error.progress.unknown, 0);
    assert.equal(error.progress.remaining, 1);
    assert.deepEqual(error.progress.results, []);
    assert.deepEqual(error.unattemptedIds, ["1"]);
    retryIds = error.unattemptedIds;
    return true;
  });
  assert.equal(requests, 1);
  assert.equal(dataChanges, 0);
  authenticated = true;
  const summary = await client.sendInvitations("event", target.filter((invitation) => retryIds.includes(invitation.id)), "whatsapp");
  assert.match(summary, /1 invitations sent/);
  assert.equal(requests, 2);
  assert.equal(dataChanges, 1);
});

test("authentication rejection preserves earlier outcomes and only retries the untouched tail", async () => {
  for (const firstStatus of ["sent", "unknown"]) {
    let requests = 0;
    const client = dispatchClient(async () => {
      if (++requests === 1) return apiResponse([{ id: 1, status: firstStatus }]);
      return new Response(JSON.stringify({ error: "Authentication required." }), { status: 401 });
    });
    await assert.rejects(client.sendInvitations("event", invitations.slice(0, 3), "all"), (error) => {
      assert.equal(error.status, 401);
      assert.equal(error.progress[firstStatus], 1);
      assert.equal(error.progress.failed, 0);
      assert.equal(error.progress.unknown, firstStatus === "unknown" ? 1 : 0);
      assert.equal(error.progress.remaining, 2);
      assert.deepEqual(error.unattemptedIds, ["2", "3"]);
      assert.equal(error.progress.results.length, 1);
      return true;
    });
    assert.equal(requests, 2);
  }
});

test("permission rejection preserves the actual error without inventing a delivery attempt", async () => {
  const client = dispatchClient(async () => new Response(JSON.stringify({ detail: "Only the event owner can send invitations." }), { status: 403 }));
  await assert.rejects(client.sendInvitations("event", invitations.slice(0, 1), "email"), (error) => {
    assert.equal(error.status, 403);
    assert.equal(error.message, "Only the event owner can send invitations.");
    assert.equal(error.progress.unknown, 0);
    assert.equal(error.progress.remaining, 1);
    assert.deepEqual(error.unattemptedIds, ["1"]);
    return true;
  });
});

test("refresh unavailability is unattempted, while an ordinary503 remains uncertain", async () => {
  for (const authRefreshFailed of [true, false]) {
    const client = dispatchClient(async () => new Response(JSON.stringify({ detail: "Service unavailable.", auth_refresh_failed: authRefreshFailed }), { status: 503 }));
    await assert.rejects(client.sendInvitations("event", invitations.slice(0, 1), "whatsapp"), (error) => {
      assert.equal(error.status, 503);
      assert.equal(error.authRefreshFailed, authRefreshFailed);
      assert.equal(error.progress.unknown, authRefreshFailed ? 0 : 1);
      assert.equal(error.progress.remaining, authRefreshFailed ? 1 : 0);
      assert.deepEqual(error.unattemptedIds, authRefreshFailed ? ["1"] : []);
      return true;
    });
  }
});
