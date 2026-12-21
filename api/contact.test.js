const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const contactHandler = require("./contact.js");

const originalAppsScriptUrl = process.env.APPS_SCRIPT_URL;
const originalAdminToken = process.env.ANALYTICS_ADMIN_TOKEN;
const originalFetch = global.fetch;
const testAdminToken = "a".repeat(64);

function createResponse() {
    return {
        statusCode: 0,
        headers: {},
        body: "",
        setHeader(name, value) {
            this.headers[name] = value;
        },
        end(body) {
            this.body = body;
        }
    };
}

afterEach(() => {
    if (originalAppsScriptUrl === undefined) delete process.env.APPS_SCRIPT_URL;
    else process.env.APPS_SCRIPT_URL = originalAppsScriptUrl;
    if (originalAdminToken === undefined) delete process.env.ANALYTICS_ADMIN_TOKEN;
    else process.env.ANALYTICS_ADMIN_TOKEN = originalAdminToken;
    global.fetch = originalFetch;
});

test("rejects methods other than POST", async () => {
    process.env.ANALYTICS_ADMIN_TOKEN = testAdminToken;
    const response = createResponse();

    await contactHandler({ method: "GET" }, response);

    assert.equal(response.statusCode, 405);
    assert.equal(response.headers.Allow, "POST");
});

test("validates the submission and forwards it to Apps Script", async () => {
    process.env.APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-deployment/exec";
    process.env.ANALYTICS_ADMIN_TOKEN = testAdminToken;
    let forwardedBody;
    global.fetch = async (url, options) => {
        assert.equal(url, process.env.APPS_SCRIPT_URL);
        forwardedBody = new URLSearchParams(options.body);
        return {
            ok: true,
            text: async () => JSON.stringify({
                success: true,
                saved: true,
                notificationAccepted: true,
                confirmationAccepted: true
            })
        };
    };
    const response = createResponse();

    await contactHandler({
        method: "POST",
        body: { name: "  Dave  ", email: "dave@example.com", message: " Hello " }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(forwardedBody.get("action"), "saveMessage");
    assert.equal(forwardedBody.get("adminToken"), testAdminToken);
    assert.equal(forwardedBody.get("name"), "Dave");
    assert.equal(forwardedBody.get("email"), "dave@example.com");
    assert.equal(forwardedBody.get("message"), "Hello");
    assert.deepEqual(JSON.parse(response.body), {
        success: true,
        saved: true,
        notificationAccepted: true,
        confirmationAccepted: true
    });
});

test("reports a saved message when its notification attempt fails", async () => {
    process.env.APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-deployment/exec";
    process.env.ANALYTICS_ADMIN_TOKEN = testAdminToken;
    global.fetch = async () => ({
        ok: true,
        text: async () => JSON.stringify({
            success: true,
            saved: true,
            notificationAccepted: false,
            confirmationAccepted: true
        })
    });
    const response = createResponse();

    await contactHandler({
        method: "POST",
        body: { name: "Dave", email: "dave@example.com", message: "Hello" }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(JSON.parse(response.body).saved, true);
    assert.equal(JSON.parse(response.body).notificationAccepted, false);
});

test("does not report success when Apps Script fails to save the message", async () => {
    process.env.APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-deployment/exec";
    process.env.ANALYTICS_ADMIN_TOKEN = testAdminToken;
    global.fetch = async () => ({
        ok: true,
        text: async () => JSON.stringify({
            success: false,
            saved: false,
            message: "Internal spreadsheet error"
        })
    });
    const response = createResponse();

    await contactHandler({
        method: "POST",
        body: { name: "Dave", email: "dave@example.com", message: "Hello" }
    }, response);

    assert.equal(response.statusCode, 502);
    assert.deepEqual(JSON.parse(response.body), {
        success: false,
        saved: false,
        code: "CONTACT_UPSTREAM_REJECTED",
        message: "Your message could not be saved. Reference: CONTACT_UPSTREAM_REJECTED."
    });
});

test("returns a safe Apps Script save stage for the sender to report", async () => {
    process.env.APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-deployment/exec";
    process.env.ANALYTICS_ADMIN_TOKEN = testAdminToken;
    global.fetch = async () => ({
        ok: true,
        text: async () => JSON.stringify({
            success: false,
            saved: false,
            code: "CONTACT_WRITE_MESSAGE_ROW",
            message: "The message was not saved. Reference: CONTACT_WRITE_MESSAGE_ROW."
        })
    });
    const response = createResponse();

    await contactHandler({
        method: "POST",
        body: { name: "Dave", email: "dave@example.com", message: "Hello" }
    }, response);

    assert.equal(response.statusCode, 502);
    assert.deepEqual(JSON.parse(response.body), {
        success: false,
        saved: false,
        code: "CONTACT_WRITE_MESSAGE_ROW",
        message: "Your message could not be saved. Reference: CONTACT_WRITE_MESSAGE_ROW."
    });
});

test("rejects invalid submissions without calling Apps Script", async () => {
    process.env.APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-deployment/exec";
    process.env.ANALYTICS_ADMIN_TOKEN = testAdminToken;
    global.fetch = async () => {
        throw new Error("Should not send invalid data upstream");
    };
    const response = createResponse();

    await contactHandler({
        method: "POST",
        body: { name: "Dave", email: "not-an-email", message: "Hello" }
    }, response);

    assert.equal(response.statusCode, 400);
});

test("fails closed when the private Apps Script token is missing", async () => {
    process.env.APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-deployment/exec";
    delete process.env.ANALYTICS_ADMIN_TOKEN;
    const response = createResponse();

    await contactHandler({
        method: "POST",
        body: { name: "Dave", email: "dave@example.com", message: "Hello" }
    }, response);

    assert.equal(response.statusCode, 500);
});
