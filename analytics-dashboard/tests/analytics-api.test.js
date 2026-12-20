const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const analyticsHandler = require("../api/analytics.js");
const { SESSION_COOKIE, createSessionToken, getAuthConfiguration } = require("../lib/session.js");

const originalEnv = {
    appsScriptUrl: process.env.APPS_SCRIPT_URL,
    adminToken: process.env.ANALYTICS_ADMIN_TOKEN,
    username: process.env.ANALYTICS_DASHBOARD_USER,
    password: process.env.ANALYTICS_DASHBOARD_PASSWORD,
    sessionSecret: process.env.ANALYTICS_SESSION_SECRET,
    rpId: process.env.WEBAUTHN_RP_ID,
    origin: process.env.WEBAUTHN_ORIGIN
};
const originalFetch = global.fetch;
const testAdminToken = "d".repeat(64);
const testUsername = "portfolio-owner";
const testPassword = "correct horse battery staple";
const testSessionSecret = "session-secret-".repeat(4);
const testOrigin = "https://my-portfolio1-analytics-dashboard.vercel.app";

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
    process.env.ANALYTICS_DASHBOARD_USER = testUsername;
    process.env.ANALYTICS_DASHBOARD_PASSWORD = testPassword;
    process.env.ANALYTICS_SESSION_SECRET = testSessionSecret;
    process.env.WEBAUTHN_RP_ID = "my-portfolio1-analytics-dashboard.vercel.app";
    process.env.WEBAUTHN_ORIGIN = testOrigin;
}

function authenticatedHeaders() {
    return {
        origin: testOrigin,
        cookie: `${SESSION_COOKIE}=${createSessionToken("passkey", getAuthConfiguration())}`
    };
}

afterEach(() => {
    const variables = [
        ["APPS_SCRIPT_URL", originalEnv.appsScriptUrl],
        ["ANALYTICS_ADMIN_TOKEN", originalEnv.adminToken],
        ["ANALYTICS_DASHBOARD_USER", originalEnv.username],
        ["ANALYTICS_DASHBOARD_PASSWORD", originalEnv.password],
        ["ANALYTICS_SESSION_SECRET", originalEnv.sessionSecret],
        ["WEBAUTHN_RP_ID", originalEnv.rpId],
        ["WEBAUTHN_ORIGIN", originalEnv.origin]
    ];
    for (const [name, value] of variables) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
    }
    global.fetch = originalFetch;
});

test("requires a signed session even if a Basic credential header is provided", async () => {
    configure();
    global.fetch = async () => {
        throw new Error("Unauthenticated requests must not reach Apps Script");
    };
    const response = createResponse();

    await analyticsHandler({
        method: "POST",
        headers: { origin: testOrigin, authorization: "Basic dXNlcjpwYXNzd29yZA==" },
        body: {}
    }, response);

    assert.equal(response.statusCode, 401);
});

test("rejects cross-origin analytics requests", async () => {
    configure();
    global.fetch = async () => {
        throw new Error("Cross-origin requests must not reach Apps Script");
    };
    const response = createResponse();

    await analyticsHandler({ method: "POST", headers: { origin: "https://attacker.example" }, body: {} }, response);

    assert.equal(response.statusCode, 403);
});

test("forwards the authenticated date range to Apps Script", async () => {
    configure();
    let forwardedBody;
    global.fetch = async (_url, options) => {
        forwardedBody = new URLSearchParams(options.body);
        return {
            ok: true,
            text: async () => JSON.stringify({
                from: "2026-12-01",
                to: "2026-12-30",
                summary: { sessions: 1, pageViews: 2, uniqueVisitors: 1 },
                dailyVisits: [],
                devices: [],
                browsers: [],
                referrers: [],
                topPages: [],
                cvLinks: [],
                outboundLinks: [],
                sections: []
            })
        };
    };
    const response = createResponse();

    await analyticsHandler({
        method: "POST",
        headers: authenticatedHeaders(),
        body: JSON.stringify({ from: "2026-12-01", to: "2026-12-30" })
    }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(forwardedBody.get("action"), "getAnalytics");
    assert.equal(forwardedBody.get("from"), "2026-12-01");
    assert.equal(forwardedBody.get("to"), "2026-12-30");
    assert.equal(forwardedBody.get("adminToken"), testAdminToken);
    assert.equal(response.body.includes(testAdminToken), false);
});

test("rejects invalid date ranges without contacting Apps Script", async () => {
    configure();
    global.fetch = async () => {
        throw new Error("Invalid date ranges must not reach Apps Script");
    };
    const response = createResponse();

    await analyticsHandler({
        method: "POST",
        headers: authenticatedHeaders(),
        body: JSON.stringify({ from: "2026-02-31", to: "2026-03-01" })
    }, response);

    assert.equal(response.statusCode, 400);
});

test("rejects date ranges longer than one year", async () => {
    configure();
    global.fetch = async () => {
        throw new Error("Overlong date ranges must not reach Apps Script");
    };
    const response = createResponse();

    await analyticsHandler({
        method: "POST",
        headers: authenticatedHeaders(),
        body: JSON.stringify({ from: "2025-01-01", to: "2026-01-02" })
    }, response);

    assert.equal(response.statusCode, 400);
});
