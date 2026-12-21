const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const clearDataHandler = require("./clear-data.js");

const originalEnv = {
    appsScriptUrl: process.env.APPS_SCRIPT_URL,
    adminToken: process.env.ANALYTICS_ADMIN_TOKEN,
    clearPassword: process.env.ANALYTICS_CLEAR_PASSWORD,
    dashboardOrigin: process.env.ANALYTICS_DASHBOARD_ORIGIN,
    origin: process.env.WEBAUTHN_ORIGIN
};
const originalFetch = global.fetch;
const testAdminToken = "e".repeat(64);
const testPassword = "test-clear-password-0123456789";
const testOrigin = "https://my-portfolio1-weld.vercel.app";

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

function configure() {
    process.env.APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-deployment/exec";
    process.env.ANALYTICS_ADMIN_TOKEN = testAdminToken;
    process.env.ANALYTICS_CLEAR_PASSWORD = testPassword;
    process.env.ANALYTICS_DASHBOARD_ORIGIN = testOrigin;
}

function createRequest(overrides = {}) {
    return {
        method: "POST",
        headers: { origin: testOrigin },
        body: { password: testPassword, categories: ["analytics"] },
        ...overrides
    };
}

afterEach(() => {
    const variables = [
        ["APPS_SCRIPT_URL", originalEnv.appsScriptUrl],
        ["ANALYTICS_ADMIN_TOKEN", originalEnv.adminToken],
        ["ANALYTICS_CLEAR_PASSWORD", originalEnv.clearPassword],
        ["ANALYTICS_DASHBOARD_ORIGIN", originalEnv.dashboardOrigin],
        ["WEBAUTHN_ORIGIN", originalEnv.origin]
    ];
    for (const [name, value] of variables) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
    }
    global.fetch = originalFetch;
});

test("clear endpoint rejects methods other than POST", async () => {
    configure();
    const response = createResponse();

    await clearDataHandler({ method: "GET", headers: {} }, response);

    assert.equal(response.statusCode, 405);
    assert.equal(response.headers.Allow, "POST");
});

test("clear endpoint rejects cross-origin requests", async () => {
    configure();
    global.fetch = async () => {
        throw new Error("Cross-origin requests must not reach Apps Script");
    };
    const response = createResponse();

    await clearDataHandler(createRequest({ headers: { origin: "https://attacker.example" } }), response);

    assert.equal(response.statusCode, 403);
});

test("clear endpoint rejects malformed category selections", async () => {
    configure();
    global.fetch = async () => {
        throw new Error("Malformed requests must not reach Apps Script");
    };
    const response = createResponse();

    await clearDataHandler(createRequest({ body: { password: testPassword, categories: ["messages", "unknown"] } }), response);

    assert.equal(response.statusCode, 400);
});

test("clear endpoint fails closed when the clear password is not configured", async () => {
    configure();
    delete process.env.ANALYTICS_CLEAR_PASSWORD;
    global.fetch = async () => {
        throw new Error("Unconfigured clear requests must not reach Apps Script");
    };
    const response = createResponse();

    await clearDataHandler(createRequest(), response);

    assert.equal(response.statusCode, 500);
});

test("clear endpoint records failed password attempts and denies access", async () => {
    configure();
    const actions = [];
    global.fetch = async (_url, options) => {
        const body = new URLSearchParams(options.body);
        actions.push(Object.fromEntries(body));
        return { ok: true, text: async () => JSON.stringify({ locked: false }) };
    };
    const response = createResponse();

    await clearDataHandler(
        createRequest({ body: { password: "incorrect-password-123456", categories: ["messages"] } }),
        response
    );

    assert.equal(response.statusCode, 401);
    assert.equal(actions.length, 1);
    assert.equal(actions[0].action, "recordDashboardRecoveryAttempt");
    assert.equal(actions[0].success, "false");
    assert.equal(actions[0].password, undefined);
});

test("clear endpoint rejects requests while the password lockout is active", async () => {
    configure();
    global.fetch = async () => ({
        ok: true,
        text: async () => JSON.stringify({ locked: true, retryAfter: 900 })
    });
    const response = createResponse();

    await clearDataHandler(createRequest(), response);

    assert.equal(response.statusCode, 429);
});

test("clear endpoint forwards only selected categories and returns aggregate row counts", async () => {
    configure();
    const actions = [];
    global.fetch = async (_url, options) => {
        const body = new URLSearchParams(options.body);
        const forwarded = Object.fromEntries(body);
        actions.push(forwarded);
        if (forwarded.action === "recordDashboardRecoveryAttempt") {
            return { ok: true, text: async () => JSON.stringify({ locked: false }) };
        }
        return {
            ok: true,
            text: async () => JSON.stringify({
                success: true,
                cleared: { analytics: { Analytics: 2, Daily: 1 }, messages: 3 }
            })
        };
    };
    const response = createResponse();

    await clearDataHandler(
        createRequest({ body: { password: testPassword, categories: ["analytics", "messages"] } }),
        response
    );

    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body), {
        success: true,
        cleared: { analytics: { Analytics: 2, Daily: 1 }, messages: 3 }
    });
    assert.equal(actions.length, 2);
    assert.equal(actions[1].action, "clearSelectedData");
    assert.equal(actions[1].clearAnalytics, "true");
    assert.equal(actions[1].clearMessages, "true");
    assert.equal(actions.some((action) => action.password), false);
    assert.equal(response.body.includes(testAdminToken), false);
});

test("clear endpoint does not report success when row counts are malformed", async () => {
    configure();
    global.fetch = async (_url, options) => {
        const action = new URLSearchParams(options.body).get("action");
        return {
            ok: true,
            text: async () => JSON.stringify(
                action === "recordDashboardRecoveryAttempt"
                    ? { locked: false }
                    : { success: true, cleared: { analytics: { Analytics: "2", Daily: 1 } } }
            )
        };
    };
    const response = createResponse();

    await clearDataHandler(createRequest(), response);

    assert.equal(response.statusCode, 502);
    assert.equal(JSON.parse(response.body).success, undefined);
});
