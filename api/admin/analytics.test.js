const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const analyticsAdminHandler = require("./analytics.js");

const originalEnv = {
    appsScriptUrl: process.env.APPS_SCRIPT_URL,
    adminToken: process.env.ANALYTICS_ADMIN_TOKEN,
    username: process.env.ANALYTICS_DASHBOARD_USER,
    password: process.env.ANALYTICS_DASHBOARD_PASSWORD
};
const originalFetch = global.fetch;
const testAdminToken = "c".repeat(64);
const testUsername = "portfolio-owner";
const testPassword = "correct horse battery staple";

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
}

function basicAuth(username, password) {
    return `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
}

afterEach(() => {
    const variables = [
        ["APPS_SCRIPT_URL", originalEnv.appsScriptUrl],
        ["ANALYTICS_ADMIN_TOKEN", originalEnv.adminToken],
        ["ANALYTICS_DASHBOARD_USER", originalEnv.username],
        ["ANALYTICS_DASHBOARD_PASSWORD", originalEnv.password]
    ];
    for (const [name, value] of variables) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
    }
    global.fetch = originalFetch;
});

test("denies analytics reads without valid credentials", async () => {
    configure();
    global.fetch = async () => {
        throw new Error("Unauthenticated requests must not reach Apps Script");
    };
    const response = createResponse();

    await analyticsAdminHandler({ method: "POST", headers: {} }, response);

    assert.equal(response.statusCode, 401);
    assert.match(response.headers["WWW-Authenticate"], /^Basic/);
});

test("denies analytics reads with an incorrect password", async () => {
    configure();
    global.fetch = async () => {
        throw new Error("Invalid credentials must not reach Apps Script");
    };
    const response = createResponse();

    await analyticsAdminHandler({
        method: "POST",
        headers: { authorization: basicAuth(testUsername, "wrong password value") }
    }, response);

    assert.equal(response.statusCode, 401);
});

test("returns analytics only after authentication and keeps the admin token server-side", async () => {
    configure();
    let forwardedBody;
    global.fetch = async (_url, options) => {
        forwardedBody = new URLSearchParams(options.body);
        return {
            ok: true,
            text: async () => JSON.stringify({ totalVisitors: 12, totalPageViews: 30 })
        };
    };
    const response = createResponse();

    await analyticsAdminHandler({
        method: "POST",
        headers: { authorization: basicAuth(testUsername, testPassword) }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(forwardedBody.get("action"), "getAnalytics");
    assert.equal(forwardedBody.get("adminToken"), testAdminToken);
    assert.deepEqual(JSON.parse(response.body), { totalVisitors: 12, totalPageViews: 30 });
    assert.equal(response.body.includes(testAdminToken), false);
});

test("rejects methods other than POST", async () => {
    const response = createResponse();

    await analyticsAdminHandler({ method: "GET", headers: {} }, response);

    assert.equal(response.statusCode, 405);
    assert.equal(response.headers.Allow, "POST");
});
